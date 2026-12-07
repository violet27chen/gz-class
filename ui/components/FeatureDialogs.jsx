import React, { useEffect, useMemo, useState } from "react";
import { lessonColorKey, lessonsForView, occurs, periods, weekday } from "../clock.mjs";
import { COMPARE_FRIEND_KEY, COMPARE_FRIENDS_KEY, days, readLocalJson, shortDays } from "../utils/platform.mjs";
import { renderTimetablePoster } from "../utils/posterExport.mjs";
import { Dialog, Icon, Spinner } from "./Primitives.jsx";

const COMPARE_SLOTS = [
  { label: "1-2节", nums: [1, 2] },
  { label: "3-4节", nums: [3, 4] },
  { label: "6-7节", nums: [6, 7] },
  { label: "8-9节", nums: [8, 9] },
  { label: "10-11节", nums: [10, 11] }
];

function extractShareUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^[a-zA-Z0-9_-]{4,32}$/.test(s)) return `https://class.violet27chen.com/${s}`;
  if (/^class\.violet27chen\.com\/[a-zA-Z0-9_-]{4,32}\/?$/i.test(s)) return "https://" + s;
  try {
    const u = new URL(s);
    if (u.hostname.toLowerCase() === "class.violet27chen.com") return u.toString();
  } catch {}
  return "";
}

function loadSavedFriends() {
  const list = readLocalJson(COMPARE_FRIENDS_KEY, null);
  if (Array.isArray(list) && list.length) return list.filter((x) => x && Array.isArray(x.lessons));
  const legacy = readLocalJson(COMPARE_FRIEND_KEY, null);
  if (legacy && Array.isArray(legacy.lessons)) {
    return [{ ...legacy, id: legacy.id || "f-legacy", nickname: legacy.nickname || "" }];
  }
  return [];
}

function persistSavedFriends(list) {
  try {
    localStorage.setItem(COMPARE_FRIENDS_KEY, JSON.stringify(list));
    if (list[0]) localStorage.setItem(COMPARE_FRIEND_KEY, JSON.stringify(list[0]));
    else localStorage.removeItem(COMPARE_FRIEND_KEY);
  } catch {}
}

// ==================== 1. 双人 / 情侣 / 室友课表对比 ====================
export function CompareDialog({ myLessons, currentWeek, displayNameFor, close, onNotify }) {
  const [friends, setFriends] = useState(() => loadSavedFriends());
  const [activeId, setActiveId] = useState(() => loadSavedFriends()[0]?.id || "");
  const [inputUrl, setInputUrl] = useState("");
  const [nickInput, setNickInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [cmpWeek, setCmpWeek] = useState(() => (currentWeek > 0 ? currentWeek : 1));
  const [onlyFree, setOnlyFree] = useState(false);
  const [picked, setPicked] = useState(null);

  const friend = useMemo(() => {
    return friends.find((f) => f.id === activeId) || friends[0] || null;
  }, [friends, activeId]);

  const friendDisplayName = friend ? String(friend.nickname || friend.name || "TA").trim() : "";

  async function importFriend(e) {
    e?.preventDefault?.();
    const targetUrl = extractShareUrl(inputUrl || friend?.url || "");
    if (!targetUrl) {
      setErr("请输入有效的广职课表公网共享链接或 6 位短码（如 class.violet27chen.com/xxxxxx）");
      return;
    }
    setLoading(true);
    setErr("");
    try {
      const res = await fetch(targetUrl, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`拉取共享课表失败（HTTP ${res.status}）`);
      const data = await res.json();
      const rawLessons = Array.isArray(data?.lessons) ? data.lessons : (Array.isArray(data?.Lessons) ? data.Lessons : null);
      if (!rawLessons) throw new Error("该共享链接不包含有效的课表数据");
      const existing = friends.find((f) => f.url === targetUrl);
      const id = existing?.id || ("f-" + Date.now());
      const nick = nickInput.trim() || existing?.nickname || "";
      const saved = {
        id,
        url: targetUrl,
        name: String(data?.sharedBy || data?.className || "TA 的课表").trim(),
        nickname: nick,
        term: String(data?.term || "").trim(),
        lessons: rawLessons,
        updatedAt: new Date().toLocaleString("zh-CN", { hour12: false })
      };
      const nextList = [saved, ...friends.filter((f) => f.id !== id)].slice(0, 8);
      setFriends(nextList);
      setActiveId(id);
      setInputUrl("");
      setNickInput("");
      setPicked(null);
      persistSavedFriends(nextList);
      onNotify?.("ok", `已保存「${nick || saved.name}」的课表，后续直接跟 AI 提 TA 的称呼即可查共同空课！`);
    } catch (ex) {
      setErr(ex?.message || "无法连接共享服务，请检查网络或确认链接有效");
    } finally {
      setLoading(false);
    }
  }

  function removeFriend(id) {
    const nextList = friends.filter((f) => f.id !== id);
    setFriends(nextList);
    setActiveId(nextList[0]?.id || "");
    setPicked(null);
    persistSavedFriends(nextList);
  }

  function renameFriend(id, nextNick) {
    const nextList = friends.map((f) => (f.id === id ? { ...f, nickname: nextNick.trim() } : f));
    setFriends(nextList);
    persistSavedFriends(nextList);
  }

  const matrix = useMemo(() => {
    const myWeek = lessonsForView(myLessons || [], String(cmpWeek), cmpWeek);
    const taWeek = friend ? lessonsForView(friend.lessons || [], String(cmpWeek), cmpWeek) : [];
    const hit = (list, dayIdx, slotNums) => list.filter((l) => {
      if (weekday(l.Day) !== dayIdx) return false;
      const ps = periods(l.Period);
      return slotNums.some((n) => ps.includes(n));
    });
    let freeCount = 0;
    const grid = COMPARE_SLOTS.map((slot) => {
      const row = [];
      for (let d = 0; d < 7; d++) {
        const mine = hit(myWeek, d, slot.nums);
        const theirs = hit(taWeek, d, slot.nums);
        const state = !mine.length && !theirs.length
          ? "free"
          : (mine.length && theirs.length ? "both" : (mine.length ? "me" : "ta"));
        if (state === "free") freeCount++;
        row.push({ day: d, slot: slot.label, state, mine, theirs });
      }
      return { slot: slot.label, cells: row };
    });
    return { grid, freeCount };
  }, [myLessons, friend, cmpWeek]);

  return (
    <Dialog title="双人课表对比 · 找共同空课" close={close} className="feature-dialog compare-dialog">
      <form className="cmp-import-form" onSubmit={importFriend}>
        <div className="cmp-import-row">
          <input
            type="text"
            value={inputUrl}
            onChange={(e) => { setInputUrl(e.target.value); setErr(""); }}
            placeholder="共享链接 / 短码"
            disabled={loading}
          />
          <input
            type="text"
            className="cmp-nick-input"
            value={nickInput}
            onChange={(e) => setNickInput(e.target.value)}
            placeholder="称呼"
            disabled={loading}
          />
          <button type="submit" className="btn-primary sm" disabled={loading}>
            {loading ? <Spinner size={13}/> : <Icon name="plus" size={13}/>}
            <span>添加</span>
          </button>
        </div>
      </form>
      {err && <p className="err-msg">{err}</p>}

      {friends.length > 0 && (
        <div className="cmp-friend-bar">
          {friends.map((f) => {
            const lbl = String(f.nickname || f.name || "TA").trim();
            const active = friend && f.id === friend.id;
            return (
              <div key={f.id} className={"cmp-friend-chip" + (active ? " active" : "")}>
                <button type="button" className="cfc-pick" onClick={() => { setActiveId(f.id); setPicked(null); }}>
                  <span>{lbl}</span>
                </button>
                <button type="button" className="cfc-del" title="移除" onClick={() => removeFriend(f.id)}>
                  <Icon name="close" size={11}/>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {!friend ? (
        <div className="cmp-empty">
          <div className="agenda-empty-icon"><Icon name="user" size={22}/></div>
          <strong>输入舍友或对象的共享短链</strong>
        </div>
      ) : (
        <div className="cmp-body">
          <div className="cmp-toolbar">
            <div className="cmp-summary">
              <span className="cmp-peer-badge">{friendDisplayName}</span>
              <span className="cmp-free-pill">共同空课 <b>{matrix.freeCount}</b> 节</span>
            </div>
            <div className="cmp-controls">
              <select value={cmpWeek} onChange={(e) => { setCmpWeek(Number(e.target.value)); setPicked(null); }} aria-label="选择对比周次">
                {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>第 {i + 1} 周</option>)}
              </select>
              <button type="button" className={"btn-ghost sm" + (onlyFree ? " is-on" : "")} onClick={() => setOnlyFree((v) => !v)}>
                {onlyFree ? "显示全部" : "只看共同空课"}
              </button>
            </div>
          </div>

          <div className="cmp-legend">
            <span className="lg-free"><i/>共同空课</span>
            <span className="lg-me"><i/>仅我有课</span>
            <span className="lg-ta"><i/>仅 TA 有课</span>
            <span className="lg-both"><i/>双方有课</span>
          </div>

          <div className="cmp-grid-wrap">
            <div className="cmp-grid">
              <div className="cg-corner">节次</div>
              {shortDays.map((sd, i) => <div key={i} className="cg-day">周{sd}</div>)}
              {matrix.grid.map((row) => (
                <React.Fragment key={row.slot}>
                  <div className="cg-slot-lbl">{row.slot}</div>
                  {row.cells.map((c) => {
                    const dim = onlyFree && c.state !== "free";
                    const sel = picked && picked.day === c.day && picked.slot === c.slot;
                    const txt = c.state === "free" ? "空" : c.state === "both" ? "双" : c.state === "me" ? "我" : "TA";
                    return (
                      <button
                        key={c.day}
                        type="button"
                        className={"cg-cell st-" + c.state + (dim ? " dim" : "") + (sel ? " sel" : "")}
                        onClick={() => setPicked(c)}
                      >
                        {txt}
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>

          {picked && (
            <div className="cmp-detail-card">
              <div className="cdc-head">
                <strong>{days[picked.day]} · {picked.slot}</strong>
                <span>{picked.state === "free" ? "双方都空闲，适合约饭/自习！" : ""}</span>
              </div>
              {picked.state !== "free" && (
                <div className="cdc-cols">
                  <div>
                    <small>我的安排</small>
                    {picked.mine.length ? picked.mine.map((l, i) => (
                      <p key={i}><b>{displayNameFor ? displayNameFor(l) : l.Name}</b>{l.Room ? ` · ${l.Room}` : ""}</p>
                    )) : <p className="cdc-free">空闲</p>}
                  </div>
                  <div>
                    <small>{friendDisplayName}</small>
                    {picked.theirs.length ? picked.theirs.map((l, i) => (
                      <p key={i}><b>{l.Name}</b>{l.Room ? ` · ${l.Room}` : ""}</p>
                    )) : <p className="cdc-free">空闲</p>}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <footer>
        <button type="button" className="btn-primary" onClick={close}>完成</button>
      </footer>
    </Dialog>
  );
}

// ==================== 2. 学期进度与课时统计仪表盘 ====================
export function StatsDialog({ lessons, currentWeek, nowDay = 0, displayNameFor, close }) {
  const TOTAL_WEEKS = 20;
  const curW = Math.max(1, Math.min(TOTAL_WEEKS, currentWeek || 1));

  const stats = useMemo(() => {
    const all = Array.isArray(lessons) ? lessons : [];
    const weekList = lessonsForView(all, String(curW), curW);
    const dayCounts = Array(7).fill(0);
    let weekPeriods = 0;
    let early8Count = 0;
    const weekCourseSet = new Set();

    for (const l of weekList) {
      const d = weekday(l.Day);
      const ps = periods(l.Period);
      const cnt = ps.length || 2;
      weekPeriods += cnt;
      if (d >= 0 && d < 7) dayCounts[d] += cnt;
      if (ps.includes(1)) early8Count++;
      const cName = String(l.Name || "").trim();
      if (cName) weekCourseSet.add(cName);
    }

    let busiestDay = -1;
    let busiestMax = 0;
    dayCounts.forEach((c, i) => {
      if (c > busiestMax) { busiestMax = c; busiestDay = i; }
    });

    // 按「课程名称」聚合全学期总课时与剩余课时，并按 (周次, 星期, 节次) 去重防止重复计数
    const courseMap = new Map();
    for (const l of all) {
      const rawName = String(l?.Name || "").trim();
      if (!rawName) continue;
      const d = weekday(l.Day);
      const ps = periods(l.Period);
      const slotList = ps.length ? ps : [0, 1];
      if (!courseMap.has(rawName)) {
        courseMap.set(rawName, {
          key: rawName,
          name: displayNameFor ? displayNameFor(l) : rawName,
          allSlots: new Set(),
          doneSlots: new Set()
        });
      }
      const entry = courseMap.get(rawName);
      for (let w = 1; w <= TOTAL_WEEKS; w++) {
        if (occurs(l.Weeks, w) === true) {
          const isDone = w < curW || (w === curW && d >= 0 && d < nowDay);
          for (const p of slotList) {
            const slotKey = `${w}-${d}-${p}`;
            entry.allSlots.add(slotKey);
            if (isDone) entry.doneSlots.add(slotKey);
          }
        }
      }
    }
    const courses = [...courseMap.values()]
      .map((c) => {
        const totalPeriods = c.allSlots.size;
        const donePeriods = c.doneSlots.size;
        const remainPeriods = Math.max(0, totalPeriods - donePeriods);
        return { key: c.key, name: c.name, totalPeriods, donePeriods, remainPeriods };
      })
      .filter((c) => c.totalPeriods > 0)
      .sort((a, b) => b.remainPeriods - a.remainPeriods || b.totalPeriods - a.totalPeriods);

    return {
      pct: Math.round((curW / TOTAL_WEEKS) * 100),
      remainWeeks: Math.max(0, TOTAL_WEEKS - curW),
      weekPeriods,
      weekCourses: weekCourseSet.size,
      early8Count,
      busiestLabel: busiestDay >= 0 ? `${days[busiestDay]} (${busiestMax}节)` : "无课",
      dayCounts,
      maxDay: Math.max(1, ...dayCounts),
      courses
    };
  }, [lessons, curW, nowDay, displayNameFor]);

  return (
    <Dialog title="学期进度与课时统计" close={close} className="feature-dialog stats-dialog">
      <div className="stats-box">
        <div className="stats-progress-card">
          <div className="spc-head">
            <strong>第 {curW} / {TOTAL_WEEKS} 周</strong>
            <span>{stats.pct}%</span>
          </div>
          <div className="spc-track">
            <div className="spc-fill" style={{ width: `${stats.pct}%` }}/>
          </div>
        </div>

        <div className="stats-kpi-grid">
          <div className="kpi-card"><b>{stats.weekPeriods}</b><span>本周总节数</span></div>
          <div className="kpi-card"><b>{stats.weekCourses}</b><span>本周课程数</span></div>
          <div className="kpi-card"><b>{stats.early8Count}</b><span>本周早八</span></div>
          <div className="kpi-card"><b className="kpi-sm">{stats.busiestLabel}</b><span>最忙的一天</span></div>
        </div>

        <div className="stats-sec">
          <span className="theme-sec-label">本周每日课时分布</span>
          <div className="stats-bars">
            {stats.dayCounts.map((c, i) => (
              <div key={i} className="sb-col">
                <em>{c || ""}</em>
                <div className="sb-track">
                  <div className="sb-bar" style={{ height: `${Math.round((c / stats.maxDay) * 100)}%` }}/>
                </div>
                <span>周{shortDays[i]}</span>
              </div>
            ))}
          </div>
        </div>

        {stats.courses.length > 0 && (
          <div className="stats-sec">
            <span className="theme-sec-label">各科剩余课时</span>
            <div className="stats-course-list">
              {stats.courses.map((c) => {
                const donePct = Math.round((c.donePeriods / Math.max(1, c.totalPeriods)) * 100);
                return (
                  <div key={c.key} className="sc-row">
                    <div className="sc-top">
                      <strong>{c.name}</strong>
                      <span>剩余 <b>{c.remainPeriods}</b> / 共 {c.totalPeriods} 节</span>
                    </div>
                    <div className="sc-track">
                      <div className="sc-fill" style={{ width: `${donePct}%` }}/>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <footer>
        <button type="button" className="btn-primary" onClick={close}>好</button>
      </footer>
    </Dialog>
  );
}

// ==================== 3. 课表一键生成高清长图 / 锁屏壁纸 ====================
export function PosterDialog({
  weekTitle, subtitle, visibleDayIndices, dates, rows, columns, breaks, nowDate,
  colorFor, displayNameFor, cardBgFor, roomInfoFor, wallpaper, layout, palette, themeMode, cardStyle, api, close, onNotify
}) {
  const [mode, setMode] = useState("sheet"); // "sheet" | "lockscreen"
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    renderTimetablePoster({
      mode,
      title: `广职课表 · ${weekTitle}`,
      subtitle,
      visibleDayIndices,
      dates,
      rows,
      columns,
      breaks,
      nowDate,
      colorFor,
      displayNameFor,
      cardBgFor,
      roomInfoFor,
      wallpaper,
      layout,
      cardStyle: layout?.cardStyle || cardStyle
    }).then((url) => {
      if (!cancelled) { setPreviewUrl(url); setBusy(false); }
    }).catch(() => {
      if (!cancelled) setBusy(false);
    });
    return () => { cancelled = true; };
  }, [mode, weekTitle, subtitle, visibleDayIndices, dates, rows, columns, breaks, nowDate, wallpaper, layout, palette, themeMode, cardStyle]);

  function handleSave() {
    if (!previewUrl) return;
    const filename = `广职课表-${weekTitle.replace(/\s+/g, "")}-${mode === "lockscreen" ? "锁屏壁纸" : "高清周表"}.png`;
    if (typeof api?.savePngFile === "function") {
      api.savePngFile(filename, previewUrl);
      onNotify?.("ok", "正在保存高清课表图片到相册/下载目录…");
      return;
    }
    try {
      const a = document.createElement("a");
      a.href = previewUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onNotify?.("ok", `已导出图片「${filename}」。`);
    } catch {
      onNotify?.("error", "导出图片失败，请重试。");
    }
  }

  return (
    <Dialog title="生成课表图片 / 锁屏壁纸" close={close} className="feature-dialog poster-dialog">
      <div className="poster-box">
        <div className="theme-mode-seg two-col" role="radiogroup" aria-label="图片比例">
          <button type="button" role="radio" aria-checked={mode === "sheet"} className={mode === "sheet" ? "active" : ""} onClick={() => setMode("sheet")}>
            <span>横版周表</span>
          </button>
          <button type="button" role="radio" aria-checked={mode === "lockscreen"} className={mode === "lockscreen" ? "active" : ""} onClick={() => setMode("lockscreen")}>
            <span>竖版锁屏</span>
          </button>
        </div>

        <div className={"poster-preview" + (mode === "lockscreen" ? " is-lock" : "")}>
          {busy ? (
            <div className="poster-loading"><Spinner size={18}/><span>渲染中…</span></div>
          ) : previewUrl ? (
            <img src={previewUrl} alt="课表预览图"/>
          ) : (
            <span className="poster-loading">生成失败，请重试</span>
          )}
        </div>
      </div>
      <footer>
        <button type="button" className="btn-ghost" onClick={close}>关闭</button>
        <button type="button" className="btn-primary" disabled={busy || !previewUrl} onClick={handleSave}>
          <Icon name="download" size={14}/><span>保存高清 PNG</span>
        </button>
      </footer>
    </Dialog>
  );
}
