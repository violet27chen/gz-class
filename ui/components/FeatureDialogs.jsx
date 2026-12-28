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

// ==================== 1. 宿舍 / 小组多人空课雷达（支持 2–6 人） ====================
export function CompareDialog({ myLessons, currentWeek, displayNameFor, close, onNotify, allowShareImport=true }) {
  const [friends, setFriends] = useState(() => loadSavedFriends());
  const [selectedIds, setSelectedIds] = useState(() => loadSavedFriends().slice(0, 5).map((f) => f.id));
  const [inputUrl, setInputUrl] = useState("");
  const [nickInput, setNickInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [cmpWeek, setCmpWeek] = useState(() => (currentWeek > 0 ? currentWeek : 1));
  const [onlyFree, setOnlyFree] = useState(false);
  const [picked, setPicked] = useState(null);

  const selectedFriends = useMemo(() => {
    const pickedList = friends.filter((f) => selectedIds.includes(f.id));
    if (pickedList.length) return pickedList;
    return friends.length ? [friends[0]] : [];
  }, [friends, selectedIds]);

  const totalPeople = 1 + selectedFriends.length;
  const isGroupMode = selectedFriends.length > 1;

  function toggleFriend(id) {
    setPicked(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((x) => x !== id);
        return next.length ? next : prev;
      }
      return [...prev, id].slice(-5);
    });
  }

  function selectAllFriends() {
    setPicked(null);
    setSelectedIds(friends.slice(0, 5).map((f) => f.id));
  }

  async function importFriend(e) {
    e?.preventDefault?.();
    const targetUrl = extractShareUrl(inputUrl || selectedFriends[0]?.url || "");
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
      setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id].slice(-5)));
      setInputUrl("");
      setNickInput("");
      setPicked(null);
      persistSavedFriends(nextList);
      onNotify?.("ok", `已加入「${nick || saved.name}」的课表，支持多人空课雷达与 AI 共同空课查询！`);
    } catch (ex) {
      setErr(ex?.message || "无法连接共享服务，请检查网络或确认链接有效");
    } finally {
      setLoading(false);
    }
  }

  function removeFriend(id) {
    const nextList = friends.filter((f) => f.id !== id);
    setFriends(nextList);
    setSelectedIds((prev) => {
      const filtered = prev.filter((x) => x !== id);
      return filtered.length ? filtered : (nextList[0] ? [nextList[0].id] : []);
    });
    setPicked(null);
    persistSavedFriends(nextList);
  }

  const matrix = useMemo(() => {
    const myWeek = lessonsForView(myLessons || [], String(cmpWeek), cmpWeek);
    const peerWeeks = selectedFriends.map((f) => ({
      id: f.id,
      label: String(f.nickname || f.name || "TA").trim(),
      lessons: lessonsForView(f.lessons || [], String(cmpWeek), cmpWeek)
    }));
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
        const peers = peerWeeks.map((pw) => ({
          id: pw.id,
          label: pw.label,
          lessons: hit(pw.lessons, d, slot.nums)
        }));
        const busyPeople = (mine.length ? 1 : 0) + peers.filter((p) => p.lessons.length > 0).length;
        const freePeople = totalPeople - busyPeople;
        let state = "partial";
        if (busyPeople === 0) state = "free";
        else if (busyPeople === totalPeople) state = "both";
        else if (!isGroupMode) state = mine.length ? "me" : "ta";
        if (state === "free") freeCount++;
        row.push({ day: d, slot: slot.label, state, mine, peers, busyPeople, freePeople });
      }
      return { slot: slot.label, cells: row };
    });
    return { grid, freeCount };
  }, [myLessons, selectedFriends, cmpWeek, totalPeople, isGroupMode]);

  return (
    <Dialog title="宿舍 / 小组多人空课雷达" close={close} className="feature-dialog compare-dialog">
      {allowShareImport && <form className="cmp-import-form" onSubmit={importFriend}>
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
      </form>}
      {allowShareImport && err && <p className="err-msg">{err}</p>}

      {friends.length > 0 && (
        <div className="cmp-friend-bar">
          {friends.length > 1 && (
            <button type="button" className="cmp-all-btn" onClick={selectAllFriends}>全选({Math.min(5, friends.length)})</button>
          )}
          {friends.map((f) => {
            const lbl = String(f.nickname || f.name || "TA").trim();
            const active = selectedFriends.some((x) => x.id === f.id);
            return (
              <div key={f.id} className={"cmp-friend-chip" + (active ? " active" : "")}>
                <button type="button" className="cfc-pick" onClick={() => toggleFriend(f.id)}>
                  {active && <Icon name="check" size={11}/>}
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

      {!selectedFriends.length ? (
        <div className="cmp-empty">
          <div className="agenda-empty-icon"><Icon name="user" size={22}/></div>
          <strong>{allowShareImport?"输入舍友或同学的共享短链":"暂无同学课表可对比"}</strong>
        </div>
      ) : (
        <div className="cmp-body">
          <div className="cmp-toolbar">
            <div className="cmp-summary">
              <span className="cmp-peer-badge">{isGroupMode ? `${totalPeople} 人小组` : selectedFriends[0]?.nickname || selectedFriends[0]?.name}</span>
              <span className="cmp-free-pill">全员空课 <b>{matrix.freeCount}</b> 节</span>
            </div>
            <div className="cmp-controls">
              <select value={cmpWeek} onChange={(e) => { setCmpWeek(Number(e.target.value)); setPicked(null); }} aria-label="选择对比周次">
                {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>第 {i + 1} 周</option>)}
              </select>
              <button type="button" className={"btn-ghost sm" + (onlyFree ? " is-on" : "")} onClick={() => setOnlyFree((v) => !v)}>
                {onlyFree ? "显示全部" : "只看全员空课"}
              </button>
            </div>
          </div>

          <div className="cmp-legend">
            <span className="lg-free"><i/>全员空课</span>
            {isGroupMode ? (
              <span className="lg-ta"><i/>部分人空</span>
            ) : (
              <>
                <span className="lg-me"><i/>仅我有课</span>
                <span className="lg-ta"><i/>仅 TA 有课</span>
              </>
            )}
            <span className="lg-both"><i/>全员有课</span>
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
                    const txt = isGroupMode
                      ? (c.state === "free" ? "全空" : c.state === "both" ? "全满" : `${c.freePeople}空`)
                      : (c.state === "free" ? "空" : c.state === "both" ? "双" : c.state === "me" ? "我" : "TA");
                    const cls = c.state === "partial" ? "ta" : c.state;
                    return (
                      <button
                        key={c.day}
                        type="button"
                        className={"cg-cell st-" + cls + (dim ? " dim" : "") + (sel ? " sel" : "")}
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
                <span>{picked.state === "free" ? `全员 ${totalPeople} 人都空闲，适合约饭/开会/自习！` : `${picked.freePeople}/${totalPeople} 人空闲`}</span>
              </div>
              {picked.state !== "free" && (
                <div className="cdc-cols">
                  <div>
                    <small>我的安排</small>
                    {picked.mine.length ? picked.mine.map((l, i) => (
                      <p key={i}><b>{displayNameFor ? displayNameFor(l) : l.Name}</b>{l.Room ? ` · ${l.Room}` : ""}</p>
                    )) : <p className="cdc-free">空闲</p>}
                  </div>
                  {picked.peers.map((peer) => (
                    <div key={peer.id}>
                      <small>{peer.label}</small>
                      {peer.lessons.length ? peer.lessons.map((l, i) => (
                        <p key={i}><b>{l.Name}</b>{l.Room ? ` · ${l.Room}` : ""}</p>
                      )) : <p className="cdc-free">空闲</p>}
                    </div>
                  ))}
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

// ==================== 2. 学期进度、考试倒计时与调休补课 ====================
export function StatsDialog({
  lessons, currentWeek, nowDay = 0, nowDate = "", calendar = null,
  holidaySwaps = [], onAddHolidaySwap, onRemoveHolidaySwap, onAddExam,
  displayNameFor, close
}) {
  const TOTAL_WEEKS = 20;
  const curW = Math.max(1, Math.min(TOTAL_WEEKS, currentWeek || 1));
  const [swapOpen, setSwapOpen] = useState(false);
  const [swapWeek, setSwapWeek] = useState(curW);
  const [swapFrom, setSwapFrom] = useState(2);
  const [swapTo, setSwapTo] = useState(5);

  const examCountdowns = useMemo(() => {
    const all = Array.isArray(lessons) ? lessons : [];
    const monMs = calendar?.Monday ? Date.parse(calendar.Monday + "T00:00:00Z") : NaN;
    const todayMs = nowDate ? Date.parse(nowDate + "T00:00:00Z") : Date.now();
    const out = [];
    for (const l of all) {
      if (!l || (!l.IsExam && !/考试|测验|答辩/.test(String(l.Name || "")))) continue;
      const d = weekday(l.Day);
      let targetW = 0;
      for (let w = 1; w <= 30; w++) {
        if (occurs(l.Weeks, w) === true) {
          if (w >= curW) { targetW = w; break; }
          targetW = w;
        }
      }
      let dateStr = "";
      let daysLeft = null;
      if (Number.isFinite(monMs) && targetW > 0 && d >= 0) {
        const examMs = monMs + ((targetW - 1) * 7 + d) * 86400000;
        dateStr = new Date(examMs).toISOString().slice(0, 10);
        daysLeft = Math.round((examMs - todayMs) / 86400000);
      }
      out.push({
        name: displayNameFor ? displayNameFor(l) : l.Name,
        room: l.Room || "地点待定",
        period: l.Period || "",
        day: l.Day || "",
        week: targetW,
        dateStr,
        daysLeft
      });
    }
    return out.sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999));
  }, [lessons, calendar?.Monday, nowDate, curW, displayNameFor]);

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
    <Dialog title="考试倒计时与课时统计" close={close} className="feature-dialog stats-dialog">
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
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span className="theme-sec-label">考试倒计时（{examCountdowns.length} 场）</span>
            {onAddExam && <button type="button" className="inline-link" onClick={onAddExam}>+ 添加考试</button>}
          </div>
          {examCountdowns.length > 0 ? (
            <div className="exam-cd-list">
              {examCountdowns.map((ex, i) => (
                <div key={i} className={"exam-cd-row" + (ex.daysLeft !== null && ex.daysLeft <= 3 && ex.daysLeft >= 0 ? " urgent" : "")}>
                  <div className="exam-cd-main">
                    <strong>{ex.name}</strong>
                    <span>{ex.dateStr ? `${ex.dateStr} ` : (ex.week ? `第${ex.week}周 ` : "")}{ex.day} {ex.period} · {ex.room}</span>
                  </div>
                  <span className="exam-cd-badge">
                    {ex.daysLeft === null ? (ex.week ? `第${ex.week}周` : "待定")
                      : ex.daysLeft < 0 ? "已结束"
                        : ex.daysLeft === 0 ? "今天开考"
                          : `剩 ${ex.daysLeft} 天`}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="stats-muted">暂无考试日程</p>
          )}
        </div>

        <div className="stats-sec">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span className="theme-sec-label">法定节假日调休补课（{holidaySwaps.length} 条）</span>
            {onAddHolidaySwap && <button type="button" className="inline-link" onClick={() => setSwapOpen((v) => !v)}>{swapOpen ? "收起" : "+ 添加调休"}</button>}
          </div>
          {swapOpen && (
            <div className="week-move-form">
              <div className="wm-row">
                <select value={swapWeek} onChange={(e) => setSwapWeek(Number(e.target.value))} aria-label="调休周次">
                  {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>第 {i + 1} 周</option>)}
                </select>
                <select value={swapFrom} onChange={(e) => setSwapFrom(Number(e.target.value))} aria-label="原星期">
                  {days.map((d, i) => <option key={i} value={i}>把{d}课</option>)}
                </select>
                <select value={swapTo} onChange={(e) => setSwapTo(Number(e.target.value))} aria-label="补课星期">
                  {days.map((d, i) => <option key={i} value={i}>调至{d}</option>)}
                </select>
              </div>
              <div className="wm-acts">
                <button type="button" className="btn-primary sm" onClick={() => {
                  if (swapFrom === swapTo) return;
                  onAddHolidaySwap?.({ id: "sw_" + Date.now(), week: swapWeek, fromDay: swapFrom, toDay: swapTo });
                  setSwapOpen(false);
                }}>应用调休</button>
              </div>
            </div>
          )}
          {holidaySwaps.length > 0 && (
            <div className="exam-cd-list">
              {holidaySwaps.map((sw) => (
                <div key={sw.id} className="exam-cd-row">
                  <div className="exam-cd-main">
                    <strong>第 {sw.week} 周：{days[sw.fromDay]} → {days[sw.toDay]} 补课</strong>
                  </div>
                  <button type="button" className="inline-link" onClick={() => onRemoveHolidaySwap?.(sw.id)}>撤销</button>
                </div>
              ))}
            </div>
          )}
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
    const suffix = mode === "lockscreen" ? "锁屏壁纸" : mode === "a4" ? "A4打印版" : "高清周表";
    const filename = `广职课表-${weekTitle.replace(/\s+/g, "")}-${suffix}.png`;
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

  function handlePrintPdf() {
    if (!previewUrl) return;
    try {
      const iframe = document.createElement("iframe");
      iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
      document.body.appendChild(iframe);
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc) { iframe.remove(); onNotify?.("warn", "当前环境不支持直接打印，请先保存高清 PNG。"); return; }
      doc.open();
      doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>广职课表 - ${weekTitle}</title><style>@page{size:A4 landscape;margin:6mm;}html,body{margin:0;padding:0;background:#f7f9fb;width:100%;height:100%;display:flex;align-items:center;justify-content:center;}img{max-width:100%;max-height:100vh;object-fit:contain;display:block;}</style></head><body><img src="${previewUrl}" onload="window.focus();window.print();"/></body></html>`);
      doc.close();
      setTimeout(() => { try { iframe.remove(); } catch {} }, 15000);
      onNotify?.("ok", "已唤起系统打印对话框，可在打印机列表中选择「另存为 PDF」导出 A4 美化 PDF！");
    } catch {
      onNotify?.("warn", "当前设备暂不支持打印对话框，建议直接保存高清 A4 图片。");
    }
  }

  return (
    <Dialog title="课表导出 · 图片 / 锁屏 / A4 PDF" close={close} className="feature-dialog poster-dialog">
      <div className="poster-box">
        <div className="theme-mode-seg" role="radiogroup" aria-label="导出样式" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
          <button type="button" role="radio" aria-checked={mode === "sheet"} className={mode === "sheet" ? "active" : ""} onClick={() => setMode("sheet")}>
            <span>横版周表</span>
          </button>
          <button type="button" role="radio" aria-checked={mode === "lockscreen"} className={mode === "lockscreen" ? "active" : ""} onClick={() => setMode("lockscreen")}>
            <span>竖版锁屏</span>
          </button>
          <button type="button" role="radio" aria-checked={mode === "a4"} className={mode === "a4" ? "active" : ""} onClick={() => setMode("a4")}>
            <span>A4 打印 / PDF</span>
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
        {mode === "a4" && (
          <button type="button" className="btn-ghost" disabled={busy || !previewUrl} onClick={handlePrintPdf}>
            <Icon name="print" size={14}/><span>打印 / 存为 PDF</span>
          </button>
        )}
        <button type="button" className="btn-primary" disabled={busy || !previewUrl} onClick={handleSave}>
          <Icon name="download" size={14}/><span>保存高清 PNG</span>
        </button>
      </footer>
    </Dialog>
  );
}
