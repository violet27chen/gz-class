import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { campusTime, weekNumber } from "../clock.mjs";
import { answerSchoolChangeQuestion } from "../utils/schoolChanges.mjs";
import { AI_CHAT_API_URL, copyText, formatBytes } from "../utils/platform.mjs";
import { base64ToUint8 } from "../utils/docxBuilder.mjs";
import { Icon, Spinner } from "./Primitives.jsx";
import { AiConfigDialog } from "./AiConfigDialog.jsx";
import { CLIENT_TOOL_STATUS, executeClientTool, readSavedAiConfig, streamDirectOpenAi, TOOL_LABEL } from "../utils/aiConfig.mjs";
import { readDocumentFile } from "../utils/docReader.mjs";

const AI_SESSIONS_PREFIX = "gz_ai_sessions_v1";
const LEGACY_HISTORY_KEY = "gz_ai_chat_history_v1";
const MAX_SESSIONS = 50;
const MAX_MESSAGES_PER_SESSION = 60;

const QUICK_PROMPTS = [
  { label: "今天还有什么课？", text: "今天还有什么课？" },
  { label: "教务课表有变动吗？", text: "本周教务课表有调课吗？" },
  { label: "查学习通作业与资料", text: "帮我查一下学习通的课程任务、章节进度和课程资料" },
  { label: "找我和 TA 共同空课", text: "帮我查一下我和室友/对象本周有哪些共同空课？" },
  { label: "广职实时天气", text: "查一下广职南宁校园今天的实时天气，需要带伞吗？" },
  { label: "导航去下节课", text: "帮我导航去下节课的教室" },
  { label: "添加考试日程", text: "帮我添加一条本周五晚上 10-11节 的期末考试，地点产教融合楼813" }
];

function makeSessionTitle(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim().replace(/[？?。！!，,、；;]+$/, "");
  if (!clean) return "新对话";
  return clean.length > 18 ? clean.slice(0, 18) + "…" : clean;
}

function createEmptySession() {
  const now = Date.now();
  return {
    id: "s-" + now + "-" + Math.random().toString(36).slice(2, 6),
    title: "新对话",
    autoTitled: true,
    createdAt: now,
    updatedAt: now,
    messages: []
  };
}

function formatSessionTime(ts) {
  const d = new Date(Number(ts || 0));
  if (!Number.isFinite(d.getTime())) return "";
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.toDateString() === now.toDateString()) return `${hh}:${mm}`;
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${mo}-${da} ${hh}:${mm}`;
}

function loadSessions(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) {
        return parsed
          .filter((s) => s && typeof s === "object" && s.id)
          .slice(0, MAX_SESSIONS)
          .map((s) => ({
            id: String(s.id),
            title: String(s.title || "新对话"),
            autoTitled: s.autoTitled !== false,
            createdAt: Number(s.createdAt || Date.now()),
            updatedAt: Number(s.updatedAt || Date.now()),
            messages: Array.isArray(s.messages)
              ? s.messages.filter((m) => m && !m.streaming).slice(-MAX_MESSAGES_PER_SESSION)
              : []
          }));
      }
    }
  } catch {}

  try {
    const legacy = sessionStorage.getItem(LEGACY_HISTORY_KEY);
    if (legacy) {
      const arr = JSON.parse(legacy);
      if (Array.isArray(arr) && arr.length) {
        const firstUser = arr.find((m) => m && m.role === "user" && m.content);
        const now = Date.now();
        sessionStorage.removeItem(LEGACY_HISTORY_KEY);
        return [{
          id: "s-" + now,
          title: makeSessionTitle(firstUser?.content || ""),
          autoTitled: true,
          createdAt: now,
          updatedAt: now,
          messages: arr.filter((m) => m && !m.streaming).slice(-MAX_MESSAGES_PER_SESSION)
        }];
      }
    }
  } catch {}

  return [createEmptySession()];
}

function saveSessions(storageKey, sessions) {
  try {
    const clean = sessions
      .slice(0, MAX_SESSIONS)
      .map((s) => ({
        id: s.id,
        title: s.title,
        autoTitled: s.autoTitled !== false,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        messages: (s.messages || [])
          .filter((m) => !m.streaming && !m.localOnly)
          .slice(-MAX_MESSAGES_PER_SESSION)
          .map((m) => {
            let next = m;
            if (next.docText) {
              const { docText, ...rest } = next;
              next = { ...rest, docText: docText.slice(0, 4000) };
            }
            if (Array.isArray(next.actions) && next.actions.some((a) => a?.base64)) {
              next = {
                ...next,
                actions: next.actions.map((a) => (a?.base64 ? { ...a, base64: "" } : a))
              };
            }
            return next;
          })
      }));
    localStorage.setItem(storageKey, JSON.stringify(clean));
  } catch {}
}

function renderRichInline(text, onOpenUrl) {
  const src = String(text || "");
  const tokenRe = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\n]+)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)]+)/g;
  const out = [];
  let last = 0, idx = 0, m;
  while ((m = tokenRe.exec(src)) !== null) {
    if (m.index > last) out.push(src.slice(last, m.index));
    const key = "t" + (idx++);
    if (m[1] !== undefined) {
      out.push(<code key={key} className="ai-inline-code">{m[1]}</code>);
    } else if (m[2] !== undefined) {
      out.push(<strong key={key}>{m[2]}</strong>);
    } else if (m[3] !== undefined) {
      out.push(<em key={key}>{m[3]}</em>);
    } else if (m[4] !== undefined && m[5] !== undefined) {
      const url = m[5];
      out.push(onOpenUrl
        ? <button key={key} type="button" className="ai-link" onClick={() => onOpenUrl(url)}>{m[4]}</button>
        : <span key={key} className="ai-link">{m[4]}</span>);
    } else if (m[6] !== undefined) {
      const url = m[6];
      const label = url.replace(/^https?:\/\//, "").slice(0, 48) + (url.length > 56 ? "…" : "");
      out.push(onOpenUrl
        ? <button key={key} type="button" className="ai-link" onClick={() => onOpenUrl(url)}>{label}</button>
        : <span key={key} className="ai-link">{label}</span>);
    }
    last = tokenRe.lastIndex;
  }
  if (last < src.length) out.push(src.slice(last));
  return out;
}

function CodeBlock({ lang, code, onCopy }) {
  const [copied, setCopied] = useState(false);
  const doCopy = async () => {
    const ok = await onCopy(code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  return <div className="ai-code-wrap">
    <div className="ai-code-head">
      <span>{lang || "code"}</span>
      <button type="button" className="ai-code-copy" onClick={doCopy}>
        <Icon name={copied ? "check" : "copy"} size={11}/>
        <span>{copied ? "已复制" : "复制"}</span>
      </button>
    </div>
    <pre className="ai-pre"><code>{code}</code></pre>
  </div>;
}

function parseTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

function isTableSeparator(line) {
  const t = line.trim();
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(t);
}

const AiMarkdown = memo(function AiMarkdown({ text, onOpenUrl, onCopyCode, streaming = false }) {
  const raw = String(text || "");
  const lines = raw.split(/\r?\n/);
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) { i++; continue; }

    const fence = trimmed.match(/^```([\w-]*)/);
    if (fence) {
      const lang = fence[1] || "";
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(<CodeBlock key={"cb-" + blocks.length} lang={lang} code={codeLines.join("\n")} onCopy={onCopyCode}/>);
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={"hr-" + blocks.length} className="ai-hr"/>);
      i++;
      continue;
    }

    const hMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
    if (hMatch) {
      blocks.push(<h4 key={"h-" + blocks.length} className="ai-h">{renderRichInline(hMatch[1], onOpenUrl)}</h4>);
      i++;
      continue;
    }

    if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(lines[i]);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        bodyRows.push(parseTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div key={"tbl-" + blocks.length} className="ai-table-wrap">
          <table className="ai-table">
            <thead>
              <tr>{headers.map((h, hi) => <th key={hi}>{renderRichInline(h, onOpenUrl)}</th>)}</tr>
            </thead>
            <tbody>
              {bodyRows.map((row, ri) => (
                <tr key={ri}>
                  {headers.map((_, ci) => <td key={ci}>{renderRichInline(row[ci] || "", onOpenUrl)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const qLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(<blockquote key={"bq-" + blocks.length} className="ai-quote">{renderRichInline(qLines.join(" "), onOpenUrl)}</blockquote>);
      continue;
    }

    if (/^(\s*)[-*•]\s+/.test(line)) {
      const items = [];
      while (i < lines.length) {
        const lm = lines[i].match(/^(\s*)[-*•]\s+(.*)$/);
        if (!lm) break;
        items.push(<li key={"ul-" + i} className={lm[1].length >= 2 ? "ai-li sub" : "ai-li"}>{renderRichInline(lm[2], onOpenUrl)}</li>);
        i++;
      }
      if (items.length) blocks.push(<ul key={"u-" + blocks.length} className="ai-list">{items}</ul>);
      else i++;
      continue;
    }

    if (/^(\s*)\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length) {
        const om = lines[i].match(/^(\s*)\d+\.\s+(.*)$/);
        if (!om) break;
        items.push(<li key={"ol-" + i} className="ai-li">{renderRichInline(om[2], onOpenUrl)}</li>);
        i++;
      }
      if (items.length) blocks.push(<ol key={"o-" + blocks.length} className="ai-olist">{items}</ol>);
      else i++;
      continue;
    }

    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^(\s*)[-*•]\s+/.test(lines[i]) &&
      !/^(\s*)\d+\.\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    if (!pLines.length) {
      pLines.push(trimmed);
      i++;
    }
    blocks.push(
      <p key={"p-" + blocks.length} className="ai-p">
        {pLines.map((pl, pi) => (
          <React.Fragment key={pi}>
            {pi > 0 && <br/>}
            {renderRichInline(pl, onOpenUrl)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className={"ai-md" + (streaming ? " is-streaming" : "")}>
    {blocks}
    {streaming && <span className="ai-cursor" aria-hidden="true"/>}
  </div>;
});

// 独立记忆化历史消息节点：流式输出期间零重渲染历史气泡，保障 60fps 丝滑
const MessageBubble = memo(function MessageBubble({
  m,
  isEditing,
  editDraft,
  copied,
  sending,
  onEditDraftChange,
  onCancelEdit,
  onSaveEditOnly,
  onSaveEditAndResend,
  onCopy,
  onStartEdit,
  onRegenerate,
  onDelete,
  onNavigate,
  onOpenCompare,
  onOpenCx,
  onDownloadDocx,
  onOpenUrl,
  onCopyCode
}) {
  return <div className={"ai-msg " + m.role + (m.isError ? " is-err" : "")}>
    {m.role === "assistant" && m.toolsUsed?.length > 0 && (
      <div className="ai-tool-row">
        {m.toolsUsed.map((t, idx) => <span key={idx} className="ai-tool-pill">{t}</span>)}
      </div>
    )}

    {isEditing ? (
      <div className="ai-edit-box">
        <textarea
          rows={3}
          value={editDraft}
          autoFocus
          onChange={(e) => onEditDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onCancelEdit();
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              if (m.role === "user") onSaveEditAndResend(m);
              else onSaveEditOnly(m);
            }
          }}
        />
        <div className="ai-edit-acts">
          <button type="button" className="ai-mini-btn" onClick={onCancelEdit}>取消</button>
          {m.role === "user" ? (
            <>
              <button type="button" className="ai-mini-btn" disabled={!editDraft.trim()} onClick={() => onSaveEditOnly(m)}>仅保存</button>
              <button type="button" className="ai-mini-btn primary" disabled={!editDraft.trim()} onClick={() => onSaveEditAndResend(m)}>保存并重发</button>
            </>
          ) : (
            <button type="button" className="ai-mini-btn primary" disabled={!editDraft.trim()} onClick={() => onSaveEditOnly(m)}>保存修改</button>
          )}
        </div>
      </div>
    ) : (
      <div className="ai-bubble">
        {m.role === "user" ? (
          <>
            {m.attachment && (
              <div className="ai-msg-att">
                <Icon name="note" size={12}/>
                <span>{m.attachment.name}</span>
                <em>{m.attachment.charCount} 字</em>
              </div>
            )}
            <span className="ai-user-text">{m.content}</span>
          </>
        ) : (
          <AiMarkdown text={m.content} onOpenUrl={onOpenUrl} onCopyCode={onCopyCode}/>
        )}
      </div>
    )}

    {m.role === "assistant" && m.actions?.length > 0 && (
      <div className="ai-action-list">
        {m.actions.map((act, idx) => {
          if (act.type === "navigate") {
            return <button key={idx} type="button" className="ai-action-btn nav" onClick={() => onNavigate?.(act.room)}>
              <Icon name="nav" size={14}/>
              <span>{act.label || `导航去 ${act.room}`}</span>
              <Icon name="right" size={13}/>
            </button>;
          }
          if (act.type === "open_compare") {
            return <button key={idx} type="button" className="ai-action-btn nav" onClick={() => onOpenCompare?.()}>
              <Icon name="users" size={14}/>
              <span>{act.label || "打开双人课表对比"}</span>
              <Icon name="right" size={13}/>
            </button>;
          }
          if (act.type === "open_chaoxing") {
            return <button key={idx} type="button" className="ai-action-btn nav" onClick={() => onOpenCx?.()}>
              <Icon name="book" size={14}/>
              <span>{act.label || "登录学习通账号"}</span>
              <Icon name="right" size={13}/>
            </button>;
          }
          if (act.type === "download_docx") {
            const hasData = Boolean(act.base64);
            return <button
              key={idx}
              type="button"
              className={"ai-action-btn docx" + (hasData ? "" : " is-expired")}
              disabled={!hasData}
              onClick={() => onDownloadDocx?.(act)}
            >
              <Icon name="download" size={14}/>
              <span>{act.filename || "Word 文档.docx"}{act.sizeBytes ? ` (${formatBytes(act.sizeBytes)})` : ""}</span>
              <em className="ai-docx-tag">{hasData ? "保存" : "已过期"}</em>
            </button>;
          }
          if (act.type === "add_custom") {
            return <div key={idx} className="ai-action-card done">
              <Icon name="check" size={14}/>
              <span>已添加到课表：{act.item?.Name}（{act.item?.Day} {act.item?.Period}）</span>
            </div>;
          }
          if (act.type === "save_note") {
            return <div key={idx} className="ai-action-card done">
              <Icon name={act.done ? "check" : "alert"} size={14}/>
              <span>{act.done ? `已为「${act.courseName}」保存备注` : `未在课表中找到「${act.courseName}」`}</span>
            </div>;
          }
          return null;
        })}
      </div>
    )}

    {!isEditing && (
      <div className="ai-msg-bar">
        <button type="button" className="ai-msg-act" title="复制内容" onClick={() => onCopy(m)}>
          <Icon name={copied ? "check" : "copy"} size={12}/>
          <span>{copied ? "已复制" : "复制"}</span>
        </button>
        <button type="button" className="ai-msg-act" title="编辑对话" disabled={sending} onClick={() => onStartEdit(m)}>
          <Icon name="edit" size={12}/>
          <span>编辑</span>
        </button>
        {m.role === "assistant" && (
          <button type="button" className="ai-msg-act" title="重新生成" disabled={sending} onClick={() => onRegenerate(m)}>
            <Icon name="sync" size={12}/>
            <span>重试</span>
          </button>
        )}
        <button type="button" className="ai-msg-act danger" title="删除此条" disabled={sending} onClick={() => onDelete(m.id)}>
          <Icon name="trash" size={12}/>
          <span>删除</span>
        </button>
      </div>
    )}
  </div>;
});

export function AiAssistantPanel({
  inline = false,
  api,
  cxState,
  accountScope = "local",
  contextPayload,
  schoolChanges,
  schoolChangesSupported = false,
  sharedTimetable,
  sharedPayload = null,
  onConsumeShared,
  onNavigate,
  onOpenCompare,
  onOpenCx,
  onAddCustom,
  onSaveNote,
  onOpenUrl,
  onNotify,
  onClose
}) {
  const storageKey = `${AI_SESSIONS_PREFIX}:${accountScope || "local"}`;
  const [sessions, setSessions] = useState(() => loadSessions(storageKey));
  const [activeId, setActiveId] = useState(() => loadSessions(storageKey)[0]?.id || "");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [aiConfig, setAiConfig] = useState(readSavedAiConfig);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");

  const [input, setInput] = useState("");
  const [attachedDoc, setAttachedDoc] = useState(null);
  const [attachedImage, setAttachedImage] = useState("");
  const [docLoading, setDocLoading] = useState(false);

  useEffect(() => {
    if (!sharedPayload) return;
    if (sharedPayload.kind === "text" && sharedPayload.text) {
      setInput(`请帮我总结下面这条通知，如有课程/考试/截止时间请提取出来：\n${sharedPayload.text}`);
      onNotify?.("ok", "已接收分享文本，点发送即可让 AI 总结！");
    } else if (sharedPayload.kind === "image" && sharedPayload.dataUrl) {
      setAttachedImage(sharedPayload.dataUrl);
      setInput((prev) => prev || "请识别这张图片里的通知或课表信息，提取关键时间和事项。");
      onNotify?.("ok", "已接收分享图片，点发送即可让 AI 识图（需使用支持视觉的模型）！");
    }
    onConsumeShared?.();
  }, [sharedPayload?._ts]);
  // 独立的流式输出态（RAF 节流渲染 + 期间零 localStorage 写入，彻底杜绝卡顿）
  const [liveStream, setLiveStream] = useState(null);
  const sending = Boolean(liveStream);

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [copiedAll, setCopiedAll] = useState(false);

  const listRef = useRef(null);
  const composerRef = useRef(null);
  const docInputRef = useRef(null);
  const abortRef = useRef(null);
  const rafRef = useRef(0);
  const stickToBottomRef = useRef(true);
  const prevStorageKeyRef = useRef(storageKey);

  useEffect(() => {
    if (prevStorageKeyRef.current === storageKey) return;
    prevStorageKeyRef.current = storageKey;
    try { abortRef.current?.abort(); } catch {}
    const loaded = loadSessions(storageKey);
    setSessions(loaded);
    setActiveId(loaded[0]?.id || "");
    setLiveStream(null);
    setHistoryOpen(false);
    setEditingId(null);
    setRenamingId(null);
  }, [storageKey]);

  const activeSession = useMemo(() => {
    return sessions.find((s) => s.id === activeId) || sessions[0] || createEmptySession();
  }, [sessions, activeId]);

  const messages = activeSession.messages || [];

  useEffect(() => {
    if (!sessions.some((s) => s.id === activeId) && sessions[0]) {
      setActiveId(sessions[0].id);
    }
  }, [sessions, activeId]);

  // 仅在非流式状态下持久化到 localStorage，避免流式输出逐字写磁盘造成主线程卡顿
  useEffect(() => {
    if (sending) return;
    saveSessions(storageKey, sessions);
  }, [storageKey, sessions, sending]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxH = 160;
    const nextH = Math.min(el.scrollHeight, maxH);
    el.style.height = nextH + "px";
    el.style.overflowY = el.scrollHeight > maxH ? "auto" : "hidden";
  }, [input]);

  useEffect(() => {
    const el = listRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, liveStream, activeSession.id]);

  useEffect(() => () => {
    try { abortRef.current?.abort(); } catch {}
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const onListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = dist <= 72;
  };

  const updateSessionMessages = useCallback((sessionId, updater, opts = {}) => {
    setSessions((prev) => {
      const next = prev.map((s) => {
        if (s.id !== sessionId) return s;
        const nextMsgs = typeof updater === "function" ? updater(s.messages || []) : updater;
        let nextTitle = s.title;
        if (s.autoTitled !== false) {
          const firstUser = nextMsgs.find((m) => m && !m.localOnly && m.role === "user" && m.content);
          nextTitle = firstUser ? makeSessionTitle(firstUser.content) : "新对话";
        }
        return {
          ...s,
          title: nextTitle,
          updatedAt: opts.touch ? Date.now() : s.updatedAt,
          messages: nextMsgs
        };
      });
      return opts.touch ? [...next].sort((a, b) => b.updatedAt - a.updatedAt) : next;
    });
  }, []);

  const applyActions = useCallback((actions) => {
    if (!Array.isArray(actions) || !actions.length) return [];
    const applied = [];
    for (const act of actions) {
      if (!act || typeof act !== "object") continue;
      if (act.type === "add_custom" && act.item && onAddCustom) {
        onAddCustom({
          ...act.item,
          id: "ai-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          IsCustom: true
        });
        applied.push({ ...act, done: true });
      } else if (act.type === "save_note" && act.courseName && onSaveNote) {
        const ok = onSaveNote(act.courseName, act.note || "");
        applied.push({ ...act, done: Boolean(ok) });
      } else if (act.type === "navigate" && act.room) {
        applied.push(act);
      } else if (act.type === "open_compare") {
        applied.push(act);
      } else if (act.type === "open_chaoxing") {
        applied.push(act);
      } else if (act.type === "download_docx" && act.filename) {
        applied.push(act);
      }
    }
    return applied;
  }, [onAddCustom, onSaveNote]);

  const runAgentStream = async (sessionId, baseHistory) => {
    if (sending) return;
    const assistantId = "a-" + Date.now() + "-" + Math.random().toString(36).slice(2, 5);
    stickToBottomRef.current = true;
    const lastMessage = baseHistory.at(-1);
    const liveWeek = contextPayload?.monday ? weekNumber(contextPayload.monday, campusTime().date) : null;
    const localReply = schoolChangesSupported && lastMessage?.role === "user" && !lastMessage.imageUrl && !lastMessage.docText
      ? answerSchoolChangeQuestion(lastMessage.content, { schoolChanges, shared: sharedTimetable, currentWeek: liveWeek || contextPayload?.now?.week })
      : null;
    if (localReply) {
      updateSessionMessages(sessionId, [...baseHistory.slice(0,-1), {...lastMessage, localOnly:true},
        { id:assistantId, role:"assistant", content:localReply, localOnly:true, mode:"builtin" }], { touch:true });
      return;
    }
    // 先把用户消息写入会话，流式回复只在 liveStream 中用 RAF 批量渲染，结束时一次性落库
    updateSessionMessages(sessionId, baseHistory, { touch: true });

    let accText = "";
    let accTools = [];
    let curStatus = "正在连接 AI 课表助手…";
    let finalActions = [];
    let finalMode = "llm";

    setLiveStream({ sessionId, id: assistantId, content: "", toolsUsed: [], status: curStatus });

    const scheduleFlush = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        setLiveStream({
          sessionId,
          id: assistantId,
          content: accText,
          toolsUsed: accTools,
          status: curStatus
        });
      });
    };

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const commitFinal = (finalMsg) => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      setLiveStream(null);
      updateSessionMessages(sessionId, [...baseHistory, finalMsg], { touch: true });
    };

    try {
      const liveNow = campusTime(Date.now());
      const liveWeek = contextPayload?.monday
        ? (weekNumber(contextPayload.monday, liveNow.date) || contextPayload?.now?.week || 0)
        : (contextPayload?.now?.week || 0);
      const liveContextPayload = {
        ...(contextPayload || {}),
        now: {
          date: liveNow.date,
          time: liveNow.time,
          day: liveNow.day,
          week: liveWeek
        }
      };

      const apiMsgs = baseHistory
        .filter((m) => !m.localOnly && (m.role === "user" || m.role === "assistant"))
        .slice(-12)
        .map((m) => {
          if (m.role === "user" && m.imageUrl) {
            return {
              role: "user",
              content: [
                { type: "text", text: m.content || "请识别并总结这张图片的内容" },
                { type: "image_url", image_url: { url: m.imageUrl } }
              ]
            };
          }
          if (m.role === "user" && m.docText) {
            const name = m.attachment?.name || "附件文档";
            const cnt = m.attachment?.charCount || m.docText.length;
            return {
              role: "user",
              content: `${m.content}\n\n【用户上传的文档：${name}（共 ${cnt} 字）】\n${m.docText}`
            };
          }
          return { role: m.role, content: m.content };
        });

      if (aiConfig.mode === "custom") {
        curStatus = `直连 ${aiConfig.model || "自定义模型"}…`;
        scheduleFlush();
        const directRes = await streamDirectOpenAi({
          cfg: aiConfig,
          messages: apiMsgs,
          contextPayload: liveContextPayload,
          api,
          cxState,
          signal: ctrl.signal,
          onStatus: (text) => {
            curStatus = text || "";
            scheduleFlush();
          },
          onTool: (label) => {
            if (label && !accTools.includes(label)) {
              accTools = [...accTools, label];
              scheduleFlush();
            }
          },
          onDelta: (delta) => {
            accText += delta;
            curStatus = "";
            scheduleFlush();
          }
        });
        const processed = applyActions(directRes?.actions || []);
        commitFinal({
          id: assistantId,
          role: "assistant",
          content: accText.trim() || "处理完成。",
          actions: processed,
          toolsUsed: [...new Set([...accTools, ...(directRes?.toolsUsed || [])])],
          mode: "custom"
        });
        return;
      }

      // 官网托管模式：由大模型自主判断是否调用服务端或本地客户端工具（学习通/Word文档）
      let loopMsgs = apiMsgs.slice();
      const localActions = [];
      const mergedServerActions = [];
      const MAX_CLIENT_HANDOFF_ROUNDS = 6;
      let needParagraphSep = false;

      const readChunkWithIdle = (reader, idleMs = 40000) => {
        let t;
        return Promise.race([
          reader.read().finally(() => clearTimeout(t)),
          new Promise((_, reject) => {
            t = setTimeout(() => reject(new Error("AI 流式响应超时，请重试。")), idleMs);
          })
        ]);
      };
      const runClientWithTimeout = (promise, ms = 25000) => {
        let t;
        return Promise.race([
          Promise.resolve(promise).finally(() => clearTimeout(t)),
          new Promise((resolve) => {
            t = setTimeout(() => resolve({ ok: false, error: "本地工具执行超时，请稍后重试。" }), ms);
          })
        ]);
      };

      for (let round = 0; round < MAX_CLIENT_HANDOFF_ROUNDS; round++) {
        const res = await fetch(AI_CHAT_API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream, application/json" },
          body: JSON.stringify({
            messages: loopMsgs,
            context: liveContextPayload,
            stream: true,
            clientTools: true
          }),
          signal: ctrl.signal
        });

        const ct = (res.headers.get("content-type") || "").toLowerCase();
        let clientToolsReq = null;

        if (!ct.includes("text/event-stream") || !res.body) {
          const data = await res.json().catch(() => null);
          if (!res.ok || !data || !data.ok) {
            throw new Error(data?.error || `AI 服务响应异常（HTTP ${res.status}）`);
          }
          if (Array.isArray(data.toolsUsed) && data.toolsUsed.length) {
            accTools = [...new Set([...accTools, ...data.toolsUsed])];
          }
          if (Array.isArray(data.actions) && data.actions.length) {
            mergedServerActions.push(...data.actions);
          }
          if (data.needClientTools && Array.isArray(data.clientCalls) && data.clientCalls.length) {
            clientToolsReq = data;
          } else {
            const processed = applyActions([...mergedServerActions, ...localActions]);
            commitFinal({
              id: assistantId,
              role: "assistant",
              content: String(data.reply || "已处理完成。"),
              toolsUsed: accTools,
              actions: processed,
              mode: data.mode || "llm"
            });
            return;
          }
        } else {
          if (!res.ok) {
            throw new Error(`AI 服务响应异常（HTTP ${res.status}）`);
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder("utf-8");
          let buf = "";
          let roundEnded = false;

          const handleEventLine = (rawLine) => {
            const line = rawLine.trim();
            if (!line || !line.startsWith("data:")) return;
            const rawPayload = line.slice(5).trim();
            if (!rawPayload) return;
            if (rawPayload === "[DONE]") {
              roundEnded = true;
              return;
            }
            let ev;
            try { ev = JSON.parse(rawPayload); } catch { return; }

            if (ev.type === "status" && ev.text) {
              curStatus = String(ev.text);
              scheduleFlush();
            } else if (ev.type === "tool" && ev.label) {
              if (!accTools.includes(ev.label)) {
                accTools = [...accTools, ev.label];
                scheduleFlush();
              }
            } else if (ev.type === "delta" && typeof ev.text === "string") {
              if (needParagraphSep && ev.text.trim()) {
                accText += "\n\n";
                needParagraphSep = false;
              }
              accText += ev.text;
              curStatus = "";
              scheduleFlush();
            } else if (ev.type === "client_tools") {
              if (Array.isArray(ev.toolsUsed) && ev.toolsUsed.length) {
                accTools = [...new Set([...accTools, ...ev.toolsUsed])];
              }
              if (Array.isArray(ev.actions) && ev.actions.length) {
                mergedServerActions.push(...ev.actions);
              }
              clientToolsReq = ev;
              roundEnded = true;
            } else if (ev.type === "done") {
              if (Array.isArray(ev.toolsUsed) && ev.toolsUsed.length) {
                accTools = [...new Set([...accTools, ...ev.toolsUsed])];
              }
              if (Array.isArray(ev.actions) && ev.actions.length) {
                mergedServerActions.push(...ev.actions);
              }
              finalMode = ev.mode || "llm";
              roundEnded = true;
            } else if (ev.type === "error") {
              throw new Error(ev.error || "AI 助手返回异常");
            }
          };

          try {
            while (!roundEnded) {
              const { done, value } = await readChunkWithIdle(reader, 40000);
              if (done) break;
              buf += decoder.decode(value, { stream: true });
              let nl;
              while ((nl = buf.indexOf("\n")) !== -1) {
                handleEventLine(buf.slice(0, nl));
                buf = buf.slice(nl + 1);
                if (roundEnded) break;
              }
            }
            if (!roundEnded) {
              buf += decoder.decode();
              if (buf.trim()) handleEventLine(buf);
            }
          } finally {
            try { await reader.cancel(); } catch {}
          }
        }

        if (!clientToolsReq) {
          finalActions = applyActions([...mergedServerActions, ...localActions]);
          commitFinal({
            id: assistantId,
            role: "assistant",
            content: accText.trim() || "已处理完成。",
            toolsUsed: accTools,
            actions: finalActions,
            mode: finalMode
          });
          return;
        }

        if (accText.trim()) needParagraphSep = true;

        // 执行大模型自主决策调用的本地客户端工具，再把结果回传给大模型继续推理
        const calls = Array.isArray(clientToolsReq.clientCalls) ? clientToolsReq.clientCalls : [];
        const localResults = await Promise.all(
          calls.map(async (tc) => {
            const fnName = tc?.name || "";
            const label = TOOL_LABEL[fnName] || fnName;
            curStatus = CLIENT_TOOL_STATUS[fnName] || `正在执行：${label}…`;
            if (label && !accTools.includes(label)) {
              accTools = [...accTools, label];
            }
            scheduleFlush();
            let fnArgs = {};
            try {
              fnArgs = tc?.arguments ? JSON.parse(tc.arguments) : {};
            } catch {}
            const result = await runClientWithTimeout(
              executeClientTool(fnName, fnArgs, localActions, accTools, { api, cxState }),
              25000
            );
            return {
              role: "tool",
              tool_call_id: tc.id,
              content: JSON.stringify(result)
            };
          })
        );

        curStatus = "正在整理工具查询结果…";
        scheduleFlush();

        loopMsgs = [
          ...loopMsgs,
          clientToolsReq.assistantMessage,
          ...(Array.isArray(clientToolsReq.serverResults) ? clientToolsReq.serverResults : []),
          ...localResults
        ];
      }

      finalActions = applyActions([...mergedServerActions, ...localActions]);
      commitFinal({
        id: assistantId,
        role: "assistant",
        content: accText.trim() || "已完成相关工具查询，如需更详细信息请换个问法再试。",
        toolsUsed: accTools,
        actions: finalActions,
        mode: finalMode
      });
    } catch (err) {
      if (err?.name === "AbortError") {
        commitFinal({
          id: assistantId,
          role: "assistant",
          content: accText.trim() ? accText + "\n\n*（已停止生成）*" : "已停止本次生成。",
          toolsUsed: accTools,
          actions: []
        });
      } else {
        commitFinal({
          id: assistantId,
          role: "assistant",
          content: accText.trim()
            ? accText + `\n\n*（流式输出中断：${err?.message || "网络异常"}）*`
            : (err?.message || "连接 AI 助手失败，请检查网络连接后重试。"),
          toolsUsed: accTools,
          actions: [],
          isError: !accText.trim()
        });
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handlePickDoc = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setDocLoading(true);
    try {
      const parsed = await readDocumentFile(file);
      setAttachedDoc(parsed);
      onNotify?.("ok", `已读取「${parsed.name}」（${parsed.charCount} 字）`);
    } catch (err) {
      onNotify?.("warn", err?.message || "读取文档失败");
    } finally {
      setDocLoading(false);
    }
  };

  const sendMessage = async (rawText) => {
    const typed = String(rawText !== undefined ? rawText : input).trim();
    const doc = rawText !== undefined ? null : attachedDoc;
    const img = rawText !== undefined ? "" : attachedImage;
    if ((!typed && !doc && !img) || sending) return;
    const text = typed || (img ? "请识别并总结这张图片里的关键通知或时间安排" : "请阅读并总结这份文档的核心内容");
    setEditingId(null);
    setHistoryOpen(false);
    const userMsg = img
      ? { id: "u-" + Date.now(), role: "user", content: text, imageUrl: img }
      : doc
        ? {
            id: "u-" + Date.now(),
            role: "user",
            content: text,
            attachment: { name: doc.name, ext: doc.ext, charCount: doc.charCount, truncated: doc.truncated },
            docText: doc.text
          }
        : { id: "u-" + Date.now(), role: "user", content: text };
    setInput("");
    if (doc) setAttachedDoc(null);
    if (img) setAttachedImage("");
    await runAgentStream(activeSession.id, [...messages, userMsg]);
  };

  const stopGenerating = () => {
    try { abortRef.current?.abort(); } catch {}
  };

  const startNewSession = () => {
    if (sending) stopGenerating();
    setEditingId(null);
    setRenamingId(null);
    if (!messages.length) {
      setHistoryOpen(false);
      return;
    }
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev].slice(0, MAX_SESSIONS));
    setActiveId(fresh.id);
    setHistoryOpen(false);
  };

  const switchSession = (id) => {
    if (sending) stopGenerating();
    setEditingId(null);
    setRenamingId(null);
    setActiveId(id);
    setHistoryOpen(false);
  };

  const startRenameSession = (s, e) => {
    if (e) e.stopPropagation();
    setRenamingId(s.id);
    setRenameDraft(s.title || "");
  };

  const commitRenameSession = (id) => {
    const val = renameDraft.trim();
    if (val) {
      setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: val.slice(0, 36), autoTitled: false } : s)));
    }
    setRenamingId(null);
    setRenameDraft("");
  };

  const deleteSession = (id, e) => {
    if (e) e.stopPropagation();
    if (sending && id === activeSession.id) stopGenerating();
    if (renamingId === id) { setRenamingId(null); setRenameDraft(""); }
    setSessions((prev) => {
      const rest = prev.filter((s) => s.id !== id);
      if (!rest.length) {
        const fresh = createEmptySession();
        setActiveId(fresh.id);
        return [fresh];
      }
      if (id === activeSession.id) {
        setActiveId(rest[0].id);
      }
      return rest;
    });
  };

  const handleDownloadDocx = useCallback(async (act) => {
    if (!act?.base64) return;
    const filename = act.filename || "文档.docx";
    if (api?.saveBinaryFile) {
      try {
        const res = await api.saveBinaryFile({ filename, base64: act.base64 });
        if (res?.ok) onNotify?.("ok", `已保存「${filename}」`);
        else if (!res?.canceled) onNotify?.("warn", res?.error || "保存文档失败");
        return;
      } catch {}
    }
    try {
      const bytes = base64ToUint8(act.base64);
      const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      onNotify?.("ok", `已开始下载「${filename}」`);
    } catch {
      onNotify?.("warn", "下载文档失败，请重试");
    }
  }, [api, onNotify]);

  const handleCopyCode = useCallback((code) => copyText(code, api), [api]);

  const handleCopyMessage = useCallback(async (m) => {
    const ok = await copyText(m.content || "", api);
    if (ok) {
      setCopiedId(m.id);
      setTimeout(() => setCopiedId((cur) => (cur === m.id ? "" : cur)), 1600);
    } else {
      onNotify?.("warn", "复制失败，请手动选中复制。");
    }
  }, [api, onNotify]);

  const handleCopyConversation = async () => {
    if (!messages.length) return;
    const md = `# ${activeSession.title}\n\n` + messages
      .map((m) => `### ${m.role === "user" ? "我" : "AI 课表助手"}\n${m.content}`)
      .join("\n\n---\n\n");
    const ok = await copyText(md, api);
    if (ok) {
      setCopiedAll(true);
      onNotify?.("ok", "已复制整段对话记录。");
      setTimeout(() => setCopiedAll(false), 1800);
    }
  };

  const startEdit = useCallback((m) => {
    if (sending) return;
    setEditingId(m.id);
    setEditDraft(m.content || "");
  }, [sending]);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditDraft("");
  }, []);

  const saveEditOnly = useCallback((m) => {
    const val = editDraft.trim();
    if (!val) return;
    updateSessionMessages(activeSession.id, (prev) => prev.map((x) => (x.id === m.id ? { ...x, content: val } : x)));
    setEditingId(null);
    setEditDraft("");
  }, [activeSession.id, editDraft, updateSessionMessages]);

  const saveEditAndResend = async (m) => {
    const val = editDraft.trim();
    if (!val || sending) return;
    const idx = messages.findIndex((x) => x.id === m.id);
    if (idx < 0) return;
    const truncated = [...messages.slice(0, idx), { ...m, content: val }];
    setEditingId(null);
    setEditDraft("");
    await runAgentStream(activeSession.id, truncated);
  };

  const regenerateFromAssistant = async (m) => {
    if (sending) return;
    const idx = messages.findIndex((x) => x.id === m.id);
    if (idx <= 0) return;
    let userIdx = idx - 1;
    while (userIdx >= 0 && messages[userIdx].role !== "user") userIdx--;
    if (userIdx < 0) return;
    const truncated = messages.slice(0, userIdx + 1);
    await runAgentStream(activeSession.id, truncated);
  };

  const deleteMessage = useCallback((id) => {
    if (sending) return;
    setEditingId((cur) => (cur === id ? null : cur));
    updateSessionMessages(activeSession.id, (prev) => prev.filter((x) => x.id !== id));
  }, [activeSession.id, sending, updateSessionMessages]);

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const nonEmptyCount = sessions.filter((s) => s.messages?.length > 0).length;
  const showLiveHere = Boolean(liveStream && liveStream.sessionId === activeSession.id);

  return <div className={"ai-panel" + (inline ? " is-inline" : " is-drawer")}>
    <div className="ai-head">
      <div className="ai-head-title">
        <div className="ai-head-copy">
          <div className="ai-title-row">
            <strong>{activeSession.title || "AI 课表助手"}</strong>
            {messages.length > 0 && (
              <button
                type="button"
                className="ai-title-edit"
                title="重命名当前对话"
                onClick={() => { setHistoryOpen(true); startRenameSession(activeSession); }}
              >
                <Icon name="edit" size={12}/>
              </button>
            )}
          </div>
          <span>{aiConfig.mode === "custom" ? `直连 · ${aiConfig.model}` : "官网托管"}</span>
        </div>
      </div>
      <div className="ai-head-acts">
        <button
          type="button"
          className={"ai-cfg-trigger" + (aiConfig.mode === "custom" ? " is-custom" : "")}
          title="配置 AI 模型与接口"
          onClick={() => setConfigOpen(true)}
        >
          <Icon name="sparkle" size={13}/>
          <span>{aiConfig.mode === "custom" ? "直连" : "配置"}</span>
        </button>
        <button
          type="button"
          className={"ai-icon-btn" + (historyOpen ? " active" : "")}
          title={`对话历史${nonEmptyCount ? `（${nonEmptyCount}）` : ""}`}
          onClick={() => setHistoryOpen((v) => !v)}
        >
          <Icon name="clock" size={15}/>
        </button>
        <button type="button" className="ai-icon-btn" title="新建对话" onClick={startNewSession}>
          <Icon name="plus" size={16}/>
        </button>
        {messages.length > 0 && (
          <button type="button" className="ai-icon-btn" title={copiedAll ? "已复制整段对话" : "复制整段对话"} onClick={handleCopyConversation}>
            <Icon name={copiedAll ? "check" : "copy"} size={15}/>
          </button>
        )}
        {!inline && onClose && (
          <button type="button" className="ai-icon-btn" title="关闭" onClick={onClose}>
            <Icon name="close" size={16}/>
          </button>
        )}
      </div>
    </div>

    {historyOpen ? (
      <div className="ai-history-panel">
        <div className="ai-history-bar">
          <strong>对话历史（{sessions.length}）</strong>
          <div className="ai-history-bar-acts">
            <button type="button" className="ai-mini-btn primary" onClick={startNewSession}>
              <Icon name="plus" size={12}/><span>新对话</span>
            </button>
            <button type="button" className="ai-mini-btn" onClick={() => setHistoryOpen(false)}>返回</button>
          </div>
        </div>
        <div className="ai-history-list">
          {sessions.map((s) => {
            const isCur = s.id === activeSession.id;
            const isRenaming = renamingId === s.id;
            const msgCount = s.messages?.length || 0;
            return <div
              key={s.id}
              className={"ai-hist-item" + (isCur ? " active" : "")}
              onClick={() => { if (!isRenaming) switchSession(s.id); }}
            >
              {isRenaming ? (
                <div className="ai-hist-rename" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="text"
                    value={renameDraft}
                    maxLength={36}
                    autoFocus
                    placeholder="对话名称"
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); commitRenameSession(s.id); }
                      if (e.key === "Escape") { setRenamingId(null); setRenameDraft(""); }
                    }}
                  />
                  <button type="button" className="ai-mini-btn primary" onClick={() => commitRenameSession(s.id)}>保存</button>
                  <button type="button" className="ai-mini-btn" onClick={() => { setRenamingId(null); setRenameDraft(""); }}>取消</button>
                </div>
              ) : (
                <>
                  <div className="ai-hist-meta">
                    <strong>{s.title || "新对话"}</strong>
                    <span>{msgCount ? `${msgCount} 条消息 · ${formatSessionTime(s.updatedAt)}` : "空白对话"}</span>
                  </div>
                  <div className="ai-hist-acts" onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="ai-icon-btn" title="重命名对话" onClick={(e) => startRenameSession(s, e)}>
                      <Icon name="edit" size={13}/>
                    </button>
                    <button type="button" className="ai-icon-btn danger" title="删除对话" onClick={(e) => deleteSession(s.id, e)}>
                      <Icon name="trash" size={13}/>
                    </button>
                  </div>
                </>
              )}
            </div>;
          })}
        </div>
      </div>
    ) : (
      <>
        <div className="ai-messages" ref={listRef} onScroll={onListScroll}>
          {messages.length === 0 && !showLiveHere ? (
            <div className="ai-welcome">
              <h3>有什么可以帮你查？</h3>
              <div className="ai-chips">
                {QUICK_PROMPTS.map((q) => (
                  <button key={q.label} type="button" className="ai-chip" onClick={() => sendMessage(q.text)}>
                    <span>{q.label}</span>
                    <Icon name="right" size={12}/>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((m) => (
                <MessageBubble
                  key={m.id}
                  m={m}
                  isEditing={editingId === m.id}
                  editDraft={editingId === m.id ? editDraft : ""}
                  copied={copiedId === m.id}
                  sending={sending}
                  onEditDraftChange={setEditDraft}
                  onCancelEdit={cancelEdit}
                  onSaveEditOnly={saveEditOnly}
                  onSaveEditAndResend={saveEditAndResend}
                  onCopy={handleCopyMessage}
                  onStartEdit={startEdit}
                  onRegenerate={regenerateFromAssistant}
                  onDelete={deleteMessage}
                  onNavigate={onNavigate}
                  onOpenCompare={onOpenCompare}
                  onOpenCx={onOpenCx}
                  onDownloadDocx={handleDownloadDocx}
                  onOpenUrl={onOpenUrl}
                  onCopyCode={handleCopyCode}
                />
              ))}

              {showLiveHere && (
                <div className="ai-msg assistant">
                  {liveStream.toolsUsed?.length > 0 && (
                    <div className="ai-tool-row">
                      {liveStream.toolsUsed.map((t, idx) => <span key={idx} className="ai-tool-pill">{t}</span>)}
                    </div>
                  )}
                  <div className={"ai-bubble" + (!liveStream.content ? " thinking" : "")}>
                    {!liveStream.content ? (
                      <>
                        <Spinner size={14}/>
                        <span>{liveStream.status || "正在调用 Agent 工具查询…"}</span>
                      </>
                    ) : (
                      <AiMarkdown
                        text={liveStream.content}
                        streaming={true}
                        onOpenUrl={onOpenUrl}
                        onCopyCode={handleCopyCode}
                      />
                    )}
                  </div>
                  {liveStream.content && liveStream.status && (
                    <div className="ai-stream-note">
                      <Spinner size={11}/><span>{liveStream.status}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {(attachedDoc || attachedImage) && (
          <div className="ai-doc-bar">
            {attachedImage && (
              <div className="ai-doc-chip">
                <img src={attachedImage} alt="待识别图片" style={{ width: 28, height: 28, borderRadius: 6, objectFit: "cover" }}/>
                <strong>已附带图片</strong>
                <button
                  type="button"
                  className="ai-doc-remove"
                  aria-label="移除图片"
                  onClick={() => setAttachedImage("")}
                >
                  <Icon name="close" size={12}/>
                </button>
              </div>
            )}
            {attachedDoc && (
              <div className="ai-doc-chip">
                <Icon name="note" size={13}/>
                <strong>{attachedDoc.name}</strong>
                <span>{attachedDoc.charCount} 字{attachedDoc.truncated ? "（已截取）" : ""}</span>
                <button
                  type="button"
                  className="ai-doc-remove"
                  aria-label="移除文档"
                  onClick={() => setAttachedDoc(null)}
                >
                  <Icon name="close" size={12}/>
                </button>
              </div>
            )}
          </div>
        )}

        <form className="ai-composer" onSubmit={(e) => { e.preventDefault(); sendMessage(); }}>
          <input
            ref={docInputRef}
            type="file"
            accept=".docx,.txt,.md,.csv,.json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            style={{ display: "none" }}
            onChange={handlePickDoc}
          />
          <button
            type="button"
            className={"ai-attach-btn" + (attachedDoc ? " has-doc" : "")}
            disabled={sending || docLoading}
            title="上传 Word (.docx) 或文本文档"
            aria-label="上传文档"
            onClick={() => docInputRef.current?.click()}
          >
            {docLoading ? <Spinner size={14}/> : <Icon name="paperclip" size={16}/>}
          </button>
          <textarea
            ref={composerRef}
            rows={1}
            value={input}
            disabled={sending}
            placeholder="提问…"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {sending ? (
            <button type="button" className="ai-send-btn stop" onClick={stopGenerating} title="停止生成" aria-label="停止生成">
              <Icon name="stop" size={14}/>
            </button>
          ) : (
            <button type="submit" className="ai-send-btn" disabled={!input.trim() && !attachedDoc} title="发送" aria-label="发送">
              <Icon name="send" size={15}/>
            </button>
          )}
        </form>
      </>
    )}
    {configOpen && (
      <AiConfigDialog
        config={aiConfig}
        onSave={setAiConfig}
        onNotify={onNotify}
        close={() => setConfigOpen(false)}
      />
    )}
  </div>;
}
