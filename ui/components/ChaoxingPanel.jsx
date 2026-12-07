import React, { useEffect, useMemo, useState } from "react";
import { Dialog, Icon, Spinner } from "./Primitives.jsx";
import {
  clearCxCache, getCachedCxDetail, getCachedCxFile, getCachedCxFolder, getCachedCxTask,
  setCachedCxDetail, setCachedCxFile, setCachedCxFolder, setCachedCxTask
} from "../utils/cxCache.mjs";

export const CX_BINDINGS_KEY = "gz_cx_bindings_v1";

export function readCxBindings(accountKey = "local") {
  const k = `${CX_BINDINGS_KEY}_${accountKey || "local"}`;
  try {
    const raw = localStorage.getItem(k) || localStorage.getItem(CX_BINDINGS_KEY);
    const o = raw ? JSON.parse(raw) : null;
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

export function saveCxBinding(lessonName, courseKey, accountKey = "local") {
  const k = String(lessonName || "").trim();
  if (!k) return;
  const storeKey = `${CX_BINDINGS_KEY}_${accountKey || "local"}`;
  const map = readCxBindings(accountKey);
  if (courseKey) map[k] = courseKey;
  else delete map[k];
  try { localStorage.setItem(storeKey, JSON.stringify(map)); } catch {}
}

const CN_SEQ_MAP = {
  "一": "1", "二": "2", "三": "3", "四": "4", "五": "5", "六": "6", "七": "7", "八": "8",
  "Ⅰ": "1", "Ⅱ": "2", "Ⅲ": "3", "Ⅳ": "4", "Ⅴ": "5", "Ⅵ": "6",
  "i": "1", "ii": "2", "iii": "3", "iv": "4", "v": "5",
  "上": "上", "下": "下"
};

function extractCourseSeq(s) {
  const raw = String(s || "").trim();
  if (!raw) return "";
  // 1. 先检查括号内的短序号，如 大学英语(2)、体育（一）、高数(上)
  const parenMatches = [...raw.matchAll(/[（(]\s*([0-9]{1,2}|[一二三四五六七八上下]|[ⅠⅡⅢⅣⅤⅥ]|I{1,3}|IV|V|[A-Da-d])\s*[）)]/g)];
  if (parenMatches.length) {
    const tok = parenMatches[parenMatches.length - 1][1];
    const low = tok.toLowerCase();
    return CN_SEQ_MAP[tok] || CN_SEQ_MAP[low] || low;
  }
  // 2. 去掉说明性括号（如（专科）（2026秋））后，检查末尾序号，如 思政课1 / 思政课4 / 大学英语II / 高等数学A
  const stripped = raw.replace(/[（(][^）)]*[）)]/g, "").trim();
  const tail = stripped.match(/(?:^|[^\d])([0-9]{1,2}|[一二三四五六七八上下]|[ⅠⅡⅢⅣⅤⅥ]|(?:IV|III|II|I))$/);
  if (tail) {
    const tok = tail[1];
    const low = tok.toLowerCase();
    return CN_SEQ_MAP[tok] || CN_SEQ_MAP[low] || low;
  }
  return "";
}

function normCourseName(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[\s\-_·.,，。:：/\\]+/g, "");
}

export function matchChaoxingCourse(lesson, courses, bindings) {
  if (!lesson || !Array.isArray(courses) || !courses.length) return null;
  const rawName = String(lesson.Name || "").trim();
  const manualKey = bindings?.[rawName];
  if (manualKey) {
    const found = courses.find((c) => `${c.courseId}:${c.classId}` === manualKey);
    if (found) return found;
  }

  const target = normCourseName(rawName);
  const targetSeq = extractCourseSeq(rawName);
  const teacher = String(lesson.Teacher || "").trim();
  if (!target) return null;

  let best = null;
  let bestScore = 0;

  for (const c of courses) {
    const cn = normCourseName(c.name);
    if (!cn) continue;
    const candSeq = extractCourseSeq(c.name);
    // 严格防止同类分期课程串课（如「思政课1」绝不能自动匹配到「思政课4」，「大学英语1」不能匹配「大学英语2」）
    if (targetSeq && candSeq && targetSeq !== candSeq) continue;

    let score = 0;
    if (cn === target) score += 100;
    else if (cn.includes(target) || target.includes(cn)) {
      const ratio = Math.min(cn.length, target.length) / Math.max(cn.length, target.length);
      score += 55 + ratio * 35;
    } else {
      // Character overlap score
      let hit = 0;
      for (const ch of new Set(target)) {
        if (cn.includes(ch)) hit++;
      }
      const overlap = hit / Math.max(1, Math.min(target.length, cn.length));
      if (overlap >= 0.65) score += overlap * 50;
    }
    if (targetSeq && candSeq && targetSeq === candSeq) score += 15;
    if (teacher && c.teacher && c.teacher.includes(teacher)) score += 22;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return bestScore >= 42 ? best : null;
}

export function ChaoxingDialog({ cxState, api, onStateChange, onNotify, close }) {
  const [phone, setPhone] = useState(cxState?.phone || "");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const loggedIn = Boolean(cxState?.loggedIn);
  const courses = Array.isArray(cxState?.courses) ? cxState.courses : [];

  async function handleLogin(e) {
    e.preventDefault();
    if (!phone.trim() || !password) {
      setErr("请输入手机号和密码");
      return;
    }
    setErr("");
    setBusy(true);
    try {
      const res = await api.cxLogin?.({ phone: phone.trim(), password });
      if (!res?.ok) {
        setErr(res?.error || "登录失败");
        return;
      }
      clearCxCache(cxState?.accountKey || "local");
      onStateChange?.(res.state);
      onNotify?.("ok", `学习通已登录，同步到 ${res.state?.courses?.length || 0} 门课程。`);
      setPassword("");
    } catch (ex) {
      setErr(ex?.message || "登录异常");
    } finally {
      setBusy(false);
    }
  }

  async function handleSync() {
    setErr("");
    setBusy(true);
    try {
      const res = await api.cxSyncCourses?.();
      if (!res?.ok) {
        setErr(res?.error || "同步失败");
        return;
      }
      clearCxCache(cxState?.accountKey || "local");
      onStateChange?.(res.state);
      onNotify?.("ok", `已刷新 ${res.state?.courses?.length || 0} 门学习通课程。`);
    } catch (ex) {
      setErr(ex?.message || "同步异常");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      const res = await api.cxLogout?.();
      clearCxCache(cxState?.accountKey || "local");
      onStateChange?.(res?.state || { loggedIn: false, phone: "", uid: "", courses: [], updatedAt: 0 });
      onNotify?.("info", "已退出学习通账号。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="学习通账号" close={close} className="cx-dialog">
      {loggedIn ? (
        <div className="cx-account-box">
          <div className="cx-acc-card">
            <div className="cx-acc-meta">
              <strong>{cxState.phone || "已登录学习通"}</strong>
              <span>{courses.length} 门课程</span>
            </div>
            <button type="button" className="btn-ghost sm" disabled={busy} onClick={handleSync}>
              {busy ? <Spinner size={13} /> : <Icon name="sync" size={13} />}
              <span>刷新课程</span>
            </button>
          </div>

          {courses.length > 0 && (
            <div className="cx-course-list">
              {courses.map((c) => (
                <div key={`${c.courseId}:${c.classId}`} className="cx-course-row">
                  <strong title={c.name}>{c.name}</strong>
                  {c.teacher && <span title={c.teacher}>{c.teacher}</span>}
                </div>
              ))}
            </div>
          )}

          {err && <p className="err-msg">{err}</p>}
          <footer>
            <button type="button" className="btn-danger" disabled={busy} onClick={handleLogout}>退出学习通</button>
            <button type="button" className="btn-primary" onClick={close}>完成</button>
          </footer>
        </div>
      ) : (
        <form className="cx-login-form" onSubmit={handleLogin}>
          <label className="field">
            <span>手机号</span>
            <input
              type="text"
              value={phone}
              autoFocus
              disabled={busy}
              onChange={(e) => { setPhone(e.target.value); setErr(""); }}
            />
          </label>
          <label className="field">
            <span>密码</span>
            <div className="pw-wrap">
              <input
                type={showPwd ? "text" : "password"}
                value={password}
                disabled={busy}
                onChange={(e) => { setPassword(e.target.value); setErr(""); }}
              />
              <button type="button" className="pw-eye" onClick={() => setShowPwd((v) => !v)} aria-label="切换密码可见">
                <Icon name={showPwd ? "eyeOff" : "eye"} size={15} />
              </button>
            </div>
          </label>
          {err && <p className="err-msg">{err}</p>}
          <footer>
            <button type="button" className="btn-ghost" onClick={close}>取消</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <><Spinner size={13} />登录中…</> : "登录并同步"}
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

export function ChaoxingCourseCard({ lesson, cxState, api, onOpenLogin }) {
  const acctKey = cxState?.accountKey || "local";
  const [bindings, setBindings] = useState(() => readCxBindings(acctKey));
  useEffect(() => { setBindings(readCxBindings(acctKey)); }, [acctKey]);
  const [tab, setTab] = useState("tasks"); // "tasks" | "chapters" | "materials"
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [bindOpen, setBindOpen] = useState(false);
  const [folderStack, setFolderStack] = useState([]); // [{ id, name, items, url }]
  const [folderLoading, setFolderLoading] = useState(false);
  const [folderErr, setFolderErr] = useState("");
  const [expandedTaskId, setExpandedTaskId] = useState("");
  const [taskDetails, setTaskDetails] = useState({});
  const [previewDoc, setPreviewDoc] = useState(null); // { name, ext, url, loading, error, text, charCount, truncated }

  const loggedIn = Boolean(cxState?.loggedIn);
  const courses = Array.isArray(cxState?.courses) ? cxState.courses : [];
  const matched = useMemo(() => matchChaoxingCourse(lesson, courses, bindings), [lesson, courses, bindings]);
  const matchKey = matched ? `${matched.courseId}:${matched.classId}` : "";

  const fetchDetail = async (force = false) => {
    if (!matched || !api?.cxCourseDetail) return;
    if (!force) {
      const cached = getCachedCxDetail(acctKey, matched.courseId, matched.classId);
      if (cached) {
        setDetail(cached);
        setErr("");
        return;
      }
    }
    setLoading(true);
    setErr("");
    if (force) {
      clearCxCache(acctKey);
      setFolderStack([]);
      setFolderErr("");
      setExpandedTaskId("");
      setTaskDetails({});
      setPreviewDoc(null);
    }
    try {
      const res = await api.cxCourseDetail({
        courseId: matched.courseId,
        classId: matched.classId,
        cpi: matched.cpi
      });
      if (!res?.ok) {
        setErr(res?.error || "获取学习通数据失败");
        return;
      }
      setCachedCxDetail(acctKey, matched.courseId, matched.classId, res);
      setDetail(res);
    } catch (ex) {
      setErr(ex?.message || "请求异常");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setDetail(null);
    setErr("");
    setFolderStack([]);
    setFolderErr("");
    setExpandedTaskId("");
    setTaskDetails({});
    setPreviewDoc(null);
    if (loggedIn && matched) {
      fetchDetail(false);
    }
  }, [loggedIn, matchKey]);

  const handleBind = (key) => {
    saveCxBinding(lesson?.Name, key, acctKey);
    setBindings(readCxBindings(acctKey));
    setBindOpen(false);
  };

  const summary = detail?.summary || null;
  const tasks = Array.isArray(detail?.tasks) ? detail.tasks : [];
  const chapters = Array.isArray(detail?.chapters) ? detail.chapters : [];
  const materials = Array.isArray(detail?.materials) ? detail.materials : [];
  const curFolder = folderStack.length ? folderStack[folderStack.length - 1] : null;
  const visibleMaterials = curFolder ? curFolder.items : materials;

  const openExternal = (url) => {
    if (!url) return;
    if (api?.openUpdateUrl) {
      api.openUpdateUrl(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const toggleTaskDetail = async (t) => {
    if (!t?.id) return;
    if (expandedTaskId === t.id) {
      setExpandedTaskId("");
      return;
    }
    setExpandedTaskId(t.id);
    if (taskDetails[t.id]?.loaded || !matched || !api?.cxTaskDetail) return;
    const cached = getCachedCxTask(acctKey, `${matched.courseId}:${t.id}`);
    if (cached) {
      setTaskDetails((prev) => ({ ...prev, [t.id]: { loaded: true, ...cached } }));
      return;
    }
    setTaskDetails((prev) => ({ ...prev, [t.id]: { loading: true } }));
    try {
      const res = await api.cxTaskDetail({
        kind: t.kind,
        activeType: t.activeType || 0,
        rawId: t.rawId || "",
        url: t.url || "",
        courseId: matched.courseId,
        classId: matched.classId,
        cpi: matched.cpi,
        title: t.title
      });
      if (!res?.ok) {
        setTaskDetails((prev) => ({ ...prev, [t.id]: { loaded: true, error: res?.error || "获取任务内容失败" } }));
        return;
      }
      const entry = {
        content: res.content || "",
        attachments: Array.isArray(res.attachments) ? res.attachments : [],
        groups: Array.isArray(res.groups) ? res.groups : [],
        url: res.url || t.url || ""
      };
      setCachedCxTask(acctKey, `${matched.courseId}:${t.id}`, entry);
      setTaskDetails((prev) => ({ ...prev, [t.id]: { loaded: true, ...entry } }));
    } catch (ex) {
      setTaskDetails((prev) => ({ ...prev, [t.id]: { loaded: true, error: ex?.message || "获取任务内容异常" } }));
    }
  };

  const openDocPreview = async (fileObj) => {
    if (!fileObj) return;
    const name = fileObj.name || "文档预览";
    const ext = (fileObj.ext || "").toUpperCase();
    const url = fileObj.url || "";
    const objectId = fileObj.objectId || "";
    const canRead = Boolean(api?.cxReadFile) && /^(DOCX|PPTX|PDF|TXT|MD|CSV|JSON|XML|HTML|LOG)$/.test(ext || (name.match(/\.([a-z0-9]+)$/i)?.[1] || "").toUpperCase());
    if (!canRead) {
      if (url) openExternal(url);
      else setFolderErr("该资料暂无可用的下载或查看链接");
      return;
    }
    const fKey = objectId || fileObj.dataId || url || name;
    const cached = getCachedCxFile(acctKey, fKey);
    if (cached) {
      setPreviewDoc({ name: cached.name || name, ext: cached.ext || ext, url: cached.url || url, loading: false, text: cached.text || "", charCount: cached.charCount || 0, truncated: Boolean(cached.truncated) });
      return;
    }
    setPreviewDoc({ name, ext, url, loading: true, error: "", text: "" });
    try {
      const res = await api.cxReadFile({ url, objectId, name });
      if (!res?.ok) {
        setPreviewDoc({ name, ext, url, loading: false, error: res?.error || "暂不支持软件内预览该文件，可点击外部打开", text: "" });
        return;
      }
      setCachedCxFile(acctKey, fKey, res);
      setPreviewDoc({
        name: res.name || name,
        ext: res.ext || ext,
        url: res.url || url,
        loading: false,
        error: "",
        text: res.text || "",
        charCount: res.charCount || 0,
        truncated: Boolean(res.truncated)
      });
    } catch (ex) {
      setPreviewDoc({ name, ext, url, loading: false, error: ex?.message || "预览加载失败", text: "" });
    }
  };

  const openMaterial = async (m) => {
    if (!m) return;
    setFolderErr("");
    const tryAsFolder = m.isFolder || (!m.url && m.dataId) || (m.ext === "FILE" && m.dataId);
    if (tryAsFolder && matched) {
      if (!api?.cxCourseMaterials) {
        if (m.url) openExternal(m.url);
        else setFolderErr("请重启应用以启用目录展开");
        return;
      }
      if (!m.dataId && !m.url) {
        setFolderErr("该条目缺少目录信息，请点击右上角刷新后重试");
        return;
      }
      const cachedDir = m.dataId ? getCachedCxFolder(acctKey, matched.courseId, matched.classId, m.dataId) : null;
      if (cachedDir) {
        setFolderStack((prev) => [
          ...prev,
          { id: m.dataId || m.id, name: m.name, items: cachedDir, url: m.url || "" }
        ]);
        return;
      }
      setFolderLoading(true);
      try {
        const res = await api.cxCourseMaterials({
          courseId: matched.courseId,
          classId: matched.classId,
          cpi: matched.cpi,
          dataId: m.dataId || "",
          enc: m.enc || "",
          folderUrl: m.url || ""
        });
        if (res?.ok && (m.isFolder || (Array.isArray(res.materials) && res.materials.length > 0))) {
          const items = Array.isArray(res.materials) ? res.materials : [];
          if (m.dataId) setCachedCxFolder(acctKey, matched.courseId, matched.classId, m.dataId, items);
          setFolderStack((prev) => [
            ...prev,
            { id: m.dataId || m.id, name: m.name, items, url: m.url || "" }
          ]);
          return;
        }
        if (!m.isFolder && m.url) {
          openDocPreview(m);
          return;
        }
        setFolderErr(res?.error || "展开目录失败");
      } catch (ex) {
        setFolderErr(ex?.message || "展开目录异常");
      } finally {
        setFolderLoading(false);
      }
      return;
    }
    openDocPreview(m);
  };

  return (
    <div className="detail-note-box cx-insp-card">
      <div className="cx-insp-head">
        <div className="detail-note-label">
          <Icon name="book" size={13} />
          <span>学习通</span>
          {summary?.activeTaskCount > 0 && (
            <em className="cx-live-badge">{summary.activeTaskCount} 进行中</em>
          )}
        </div>
        <div className="cx-insp-acts">
          {loggedIn && matched && (
            <button type="button" className="inline-link" onClick={() => fetchDetail(true)} disabled={loading}>
              {loading ? "刷新中…" : "刷新"}
            </button>
          )}
          {loggedIn && courses.length > 0 && (
            <button type="button" className="inline-link" onClick={() => setBindOpen((v) => !v)}>
              {bindOpen ? "收起" : (matched ? "换绑" : "关联课程")}
            </button>
          )}
        </div>
      </div>

      {!loggedIn ? (
        <button type="button" className="btn-ghost sm full" onClick={onOpenLogin}>
          <Icon name="book" size={13} />
          <span>登录学习通查看任务与章节进度</span>
        </button>
      ) : (
        <>
          {bindOpen && (
            <div className="cx-bind-box">
              <select
                value={matchKey}
                onChange={(e) => handleBind(e.target.value)}
                aria-label="关联学习通课程"
              >
                <option value="">自动匹配</option>
                {courses.map((c) => (
                  <option key={`${c.courseId}:${c.classId}`} value={`${c.courseId}:${c.classId}`}>
                    {c.name}{c.teacher ? ` · ${c.teacher}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!matched ? (
            <div className="cx-empty-row">
              <span>未自动匹配到对应课程</span>
              {courses.length > 0 && !bindOpen && (
                <button type="button" className="inline-link" onClick={() => setBindOpen(true)}>手动关联</button>
              )}
            </div>
          ) : loading && !detail ? (
            <div className="cx-loading-row">
              <Spinner size={14} />
              <span>正在同步「{matched.name}」…</span>
            </div>
          ) : err ? (
            <div className="cx-err-row">
              <span>{err}</span>
              <button type="button" className="inline-link" onClick={() => fetchDetail(true)}>重试</button>
            </div>
          ) : detail ? (
            <>
              <div className="cx-prog-wrap">
                <div className="cx-prog-top">
                  <strong className="cx-course-name">{matched.name}</strong>
                  <span>{summary?.totalJobs > 0 ? `${summary.finishedJobs}/${summary.totalJobs} (${summary.percent}%)` : "暂无任务点"}</span>
                </div>
                {summary?.totalJobs > 0 && (
                  <div className="cx-prog-track">
                    <div className="cx-prog-fill" style={{ width: `${Math.min(100, Math.max(0, summary.percent))}%` }} />
                  </div>
                )}
              </div>

              <div className="cx-sub-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "tasks"}
                  className={tab === "tasks" ? "active" : ""}
                  onClick={() => setTab("tasks")}
                >
                  任务 ({tasks.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "chapters"}
                  className={tab === "chapters" ? "active" : ""}
                  onClick={() => setTab("chapters")}
                >
                  章节 ({chapters.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "materials"}
                  className={tab === "materials" ? "active" : ""}
                  onClick={() => setTab("materials")}
                >
                  资料 ({materials.length})
                </button>
              </div>

              {previewDoc ? (
                <div className="cx-doc-preview">
                  <div className="cx-mat-crumb">
                    <button type="button" className="cx-crumb-back" onClick={() => setPreviewDoc(null)}>
                      <Icon name="left" size={12} />
                      <span>返回</span>
                    </button>
                    <strong title={previewDoc.name}>{previewDoc.name}</strong>
                    {previewDoc.url && (
                      <button type="button" className="inline-link" onClick={() => openExternal(previewDoc.url)}>
                        外部打开
                      </button>
                    )}
                  </div>
                  {previewDoc.loading ? (
                    <div className="cx-loading-row">
                      <Spinner size={13} />
                      <span>正在加载文档预览…</span>
                    </div>
                  ) : previewDoc.error ? (
                    <div className="cx-err-row">
                      <span>{previewDoc.error}</span>
                    </div>
                  ) : (
                    <div className="cx-doc-preview-body">
                      {previewDoc.text || "文档内容为空"}
                    </div>
                  )}
                </div>
              ) : tab === "tasks" ? (
                <div className="cx-items-list">
                  {tasks.length === 0 ? (
                    <div className="cx-empty-row"><span>暂无课堂任务或作业</span></div>
                  ) : tasks.slice(0, 20).map((t) => {
                    const isOpen = expandedTaskId === t.id;
                    const td = taskDetails[t.id];
                    return (
                      <div key={t.id} className="cx-task-wrap">
                        <button
                          type="button"
                          className={"cx-task-item is-btn" + (t.status === "active" ? " is-active" : "") + (isOpen ? " is-open" : "")}
                          onClick={() => toggleTaskDetail(t)}
                        >
                          <span className="cx-task-type">{t.typeName}</span>
                          <div className="cx-task-copy">
                            <strong title={t.title}>{t.title}</strong>
                            {t.timeText && <span>{t.timeText}</span>}
                          </div>
                          <em className={"cx-task-st " + t.status}>{t.statusText}</em>
                        </button>
                        {isOpen && (
                          <div className="cx-task-detail">
                            {td?.loading ? (
                              <div className="cx-loading-row"><Spinner size={12} /><span>正在读取任务内容…</span></div>
                            ) : td?.error ? (
                              <div className="cx-err-row"><span>{td.error}</span></div>
                            ) : (
                              <>
                                {td?.content && <div className="cx-task-content">{td.content}</div>}
                                {td?.groups?.length > 0 && (
                                  <div className="cx-group-list">
                                    {td.groups.map((g, gi) => (
                                      <div key={gi} className="cx-group-card">
                                        <div className="cx-group-head">
                                          <strong>{g.name}</strong>
                                          {(g.status || g.score) && (
                                            <span>{[g.status, g.score ? `${g.score}分` : ""].filter(Boolean).join(" · ")}</span>
                                          )}
                                        </div>
                                        {g.leader && <div className="cx-group-meta">组长：{g.leader}</div>}
                                        {g.members?.length > 0 && (
                                          <div className="cx-group-members">
                                            {g.members.map((mem, mi) => (
                                              <span key={mi} className={"cx-mem-chip" + (mem === g.leader ? " is-leader" : "")}>{mem}</span>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {td?.attachments?.length > 0 && (
                                  <div className="cx-task-atts">
                                    {td.attachments.map((att) => (
                                      <button
                                        key={att.id}
                                        type="button"
                                        className="cx-att-pill"
                                        onClick={() => openDocPreview(att)}
                                      >
                                        <Icon name="note" size={11} />
                                        <span>{att.name}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {td?.url && (
                                  <div className="cx-task-atts">
                                    <button type="button" className="inline-link" onClick={() => openExternal(td.url)}>
                                      打开活动页面
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : tab === "chapters" ? (
                <div className="cx-items-list">
                  {chapters.length === 0 ? (
                    <div className="cx-empty-row"><span>暂无章节目录</span></div>
                  ) : chapters.map((ch) => (
                    <div
                      key={ch.id}
                      className={"cx-ch-item" + (ch.completed ? " is-done" : "")}
                      style={{ paddingLeft: `${8 + Math.min(2, ch.depth || 0) * 12}px` }}
                    >
                      <span className="cx-ch-name">
                        {ch.label ? `${ch.label} ` : ""}{ch.name}
                      </span>
                      {ch.totalJobs > 0 && (
                        <em className={"cx-ch-st" + (ch.completed ? " done" : "")}>
                          {ch.completed ? "已完成" : `${ch.finishedJobs}/${ch.totalJobs}`}
                        </em>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="cx-items-list">
                  {curFolder && (
                    <div className="cx-mat-crumb">
                      <button
                        type="button"
                        className="cx-crumb-back"
                        onClick={() => { setFolderStack((prev) => prev.slice(0, -1)); setFolderErr(""); }}
                      >
                        <Icon name="left" size={12} />
                        <span>返回</span>
                      </button>
                      <strong title={curFolder.name}>{curFolder.name}</strong>
                    </div>
                  )}
                  {folderLoading ? (
                    <div className="cx-loading-row">
                      <Spinner size={13} />
                      <span>正在展开目录…</span>
                    </div>
                  ) : folderErr ? (
                    <div className="cx-err-row"><span>{folderErr}</span></div>
                  ) : visibleMaterials.length === 0 ? (
                    <div className="cx-empty-row">
                      <span>{curFolder ? "该目录下暂无文件" : "暂无课程资料"}</span>
                      {curFolder?.url && (
                        <button type="button" className="inline-link" onClick={() => openExternal(curFolder.url)}>浏览器查看</button>
                      )}
                    </div>
                  ) : visibleMaterials.slice(0, 60).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="cx-mat-item is-link"
                      onClick={() => openMaterial(m)}
                    >
                      <span className={"cx-mat-ext " + (m.isFolder ? "is-folder" : "")}>
                        {m.isFolder ? "目录" : (m.ext || "文件")}
                      </span>
                      <div className="cx-task-copy">
                        <strong title={m.name}>{m.name}</strong>
                        {(m.sizeText || m.dateText) && (
                          <span>{[m.sizeText, m.dateText].filter(Boolean).join(" · ")}</span>
                        )}
                      </div>
                      <Icon name="right" size={12} />
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
