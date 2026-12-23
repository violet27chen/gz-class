"use strict";

const DAY_MS = 86400000;
const GZ_DEFAULT_BELLS = {
  1: { Start: "08:00", End: "08:40" },
  2: { Start: "08:45", End: "09:25" },
  3: { Start: "09:45", End: "10:25" },
  4: { Start: "10:30", End: "11:10" },
  5: { Start: "11:20", End: "12:00" },
  6: { Start: "14:00", End: "14:40" },
  7: { Start: "14:45", End: "15:25" },
  8: { Start: "15:45", End: "16:25" },
  9: { Start: "16:30", End: "17:10" },
  10: { Start: "19:00", End: "19:40" },
  11: { Start: "19:45", End: "20:25" },
  12: { Start: "20:35", End: "21:15" },
  13: { Start: "21:20", End: "22:00" }
};

function beijingNow(nowMs = Date.now()) {
  const d = new Date(nowMs + 8 * 3600000);
  const hh = d.getUTCHours();
  const mm = d.getUTCMinutes();
  return {
    day: (d.getUTCDay() + 6) % 7,
    date: d.toISOString().slice(0, 10),
    time: String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0"),
    minutes: hh * 60 + mm
  };
}

function addDays(dateStr, offset) {
  return new Date(Date.parse(dateStr + "T00:00:00Z") + offset * DAY_MS).toISOString().slice(0, 10);
}

function weekNumber(monday, dateStr) {
  if (!monday) return null;
  const diff = (Date.parse(dateStr + "T00:00:00Z") - Date.parse(monday + "T00:00:00Z")) / DAY_MS;
  return Number.isFinite(diff) ? Math.floor(diff / 7) + 1 : null;
}

function weekday(day) {
  const d = String(day || "").trim().replace(/^(星期|礼拜|周)/, "").replace("天", "日");
  if (/^[1-7]$/.test(d)) return Number(d) - 1;
  return d.length === 1 ? "一二三四五六日".indexOf(d) : -1;
}

function occurs(rule, week) {
  if (!Number.isInteger(week) || week < 1) return false;
  for (const part of String(rule || "").replace(/\s/g, "").split(/[,，、;；]/)) {
    if (part === "每周" || part === "全周") return true;
    const m = part.match(/^第?(\d+)(?:[-~～—–至](\d+))?周?(?:[（(]?([单双])周?[）)]?)?$/);
    if (!m) continue;
    const [, a, b, parity] = m;
    if (week >= +a && week <= +(b || a) && (!parity || (parity === "单") === (week % 2 === 1))) return true;
  }
  return false;
}

function periods(text) {
  const result = [];
  const prefix = String(text || "").replace(/[（(]\s*\d{1,2}[:：].*$/, "");
  for (const part of prefix.replace(/第|节|\s/g, "").split(/[,，、]/)) {
    const m = part.match(/^(\d+)(?:[-~～—–至](\d+))?$/);
    if (!m) continue;
    const s = +m[1], e = +(m[2] || m[1]);
    if (s < 1 || e > 40) continue;
    for (let p = s; p <= e; p++) result.push(p);
  }
  return result;
}

function toMinutes(hhmm) {
  const m = String(hhmm || "").match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function guessTermMonday(term) {
  const s = String(term || "").trim();
  const m = s.match(/(\d{4})\s*[-–—]\s*(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  const second = /(?:第二学期|第2学期|·\s*2$|\|\s*2$)/.test(s);
  const anchor = second ? `${y + 1}-02-23` : `${y}-09-01`;
  const dt = new Date(anchor + "T00:00:00Z");
  if (Number.isNaN(dt.getTime())) return null;
  const offset = (dt.getUTCDay() + 6) % 7;
  return new Date(dt.getTime() - offset * 86400000).toISOString().slice(0, 10);
}

function resolveCalendar(snapshot) {
  const term = String(snapshot?.Term || "").trim();
  const confirmed = guessTermMonday(term);
  const schoolBells = snapshot?.Clock?.Bells || {};
  const bells = Object.keys(schoolBells).length > 0 ? schoolBells : GZ_DEFAULT_BELLS;
  return {
    monday: snapshot?.Clock?.Monday || confirmed,
    bells
  };
}

function lessonTimes(lesson, bells) {
  const ps = periods(lesson?.Period);
  let start = null, end = null;
  for (const p of ps) { if (bells[p]?.Start) { start = bells[p].Start; break; } }
  for (let i = ps.length - 1; i >= 0; i--) { if (bells[ps[i]]?.End) { end = bells[ps[i]].End; break; } }
  return { start: start || lesson?.Starts || null, end: end || lesson?.Ends || null };
}

// Find lessons starting strictly within (0, leadMinutes] from now that haven't been notified yet.
function findDueReminders(snapshot, nowMs = Date.now(), notifiedSet = new Set(), leadMinutes = 30) {
  if (!snapshot || !Array.isArray(snapshot.Lessons) || !snapshot.Lessons.length) return [];
  const { monday, bells } = resolveCalendar(snapshot);
  if (!monday) return [];
  const now = beijingNow(nowMs);
  const week = weekNumber(monday, now.date);
  if (!Number.isInteger(week) || week < 1) return [];

  const due = [];
  for (const lesson of snapshot.Lessons) {
    if (weekday(lesson.Day) !== now.day) continue;
    if (!occurs(lesson.Weeks, week)) continue;
    const { start, end } = lessonTimes(lesson, bells);
    const startMin = toMinutes(start);
    if (startMin === null) continue;
    const diff = startMin - now.minutes;
    if (diff > 0 && diff <= leadMinutes) {
      const key = `${now.date}|${start}|${lesson.Name || ""}|${lesson.Room || ""}`;
      if (notifiedSet.has(key)) continue;
      due.push({
        key,
        minutesLeft: diff,
        start,
        end,
        lesson,
        title: `即将上课 · 还有 ${diff} 分钟`,
        body: `${lesson.Name || "课程"}\n时间：${start}${end ? "–" + end : ""}${lesson.Period ? "（" + lesson.Period + "）" : ""}\n地点：${lesson.Room || "地点待定"}`
      });
    }
  }
  due.sort((a, b) => a.minutesLeft - b.minutesLeft);
  return due;
}

function findNextClassSummary(snapshot, nowMs = Date.now()) {
  if (!snapshot || !Array.isArray(snapshot.Lessons) || !snapshot.Lessons.length) return null;
  const { monday, bells } = resolveCalendar(snapshot);
  if (!monday) return null;
  const now = beijingNow(nowMs);
  const currentWeek = weekNumber(monday, now.date);
  for (let offset = 0; offset <= 14; offset++) {
    const date = addDays(now.date, offset);
    const day = (now.day + offset) % 7;
    const week = weekNumber(monday, date);
    if (!Number.isInteger(week) || week < 1) continue;
    const hits = [];
    for (const lesson of snapshot.Lessons) {
      if (weekday(lesson.Day) !== day || !occurs(lesson.Weeks, week)) continue;
      const { start, end } = lessonTimes(lesson, bells);
      if (!start) continue;
      if (offset === 0 && start <= now.time) continue;
      hits.push({ lesson, start, end });
    }
    if (hits.length) {
      hits.sort((a, b) => a.start.localeCompare(b.start));
      const h = hits[0];
      const dayNames = "一二三四五六日";
      const label = offset === 0 ? "今天" : (offset === 1 ? "明天" : (week === currentWeek ? "本周" + dayNames[day] : "下周" + dayNames[day]));
      return {
        label,
        start: h.start,
        end: h.end,
        lesson: h.lesson,
        text: `${label} ${h.start} ${h.lesson.Name}${h.lesson.Room ? " · " + h.lesson.Room : ""}`
      };
    }
  }
  return null;
}

function normText(s) {
  return String(s || "").trim().replace(/\s+/g, " ");
}

function lessonExactSig(l) {
  return [normText(l?.Name), normText(l?.Day), normText(l?.Period), normText(l?.Weeks), normText(l?.Room), normText(l?.Teacher)].join("|");
}

function lessonSlotKey(l) {
  return [normText(l?.Name), normText(l?.Day), normText(l?.Period), normText(l?.Weeks)].join("|");
}

function diffTimetables(prevSnap, nextSnap) {
  if (!prevSnap || !nextSnap) return { changed: false, count: 0, lines: [], title: "", summary: "" };
  const prevTerm = normText(prevSnap.Term);
  const nextTerm = normText(nextSnap.Term);
  if (prevTerm && nextTerm && prevTerm !== nextTerm) {
    return { changed: false, count: 0, lines: [], title: "", summary: "" };
  }
  const prevList = Array.isArray(prevSnap.Lessons) ? prevSnap.Lessons : [];
  const nextList = Array.isArray(nextSnap.Lessons) ? nextSnap.Lessons : [];
  if (!prevList.length || !nextList.length) {
    return { changed: false, count: 0, lines: [], title: "", summary: "" };
  }

  // Cancel out exact unchanged entries (multiset)
  const prevCounts = new Map();
  for (const l of prevList) {
    const sig = lessonExactSig(l);
    prevCounts.set(sig, (prevCounts.get(sig) || 0) + 1);
  }
  const addedPool = [];
  for (const l of nextList) {
    const sig = lessonExactSig(l);
    const cnt = prevCounts.get(sig) || 0;
    if (cnt > 0) prevCounts.set(sig, cnt - 1);
    else addedPool.push(l);
  }
  const removedPool = [];
  const prevExactUsed = new Map();
  for (const l of nextList) {
    const sig = lessonExactSig(l);
    prevExactUsed.set(sig, (prevExactUsed.get(sig) || 0) + 1);
  }
  for (const l of prevList) {
    const sig = lessonExactSig(l);
    const cnt = prevExactUsed.get(sig) || 0;
    if (cnt > 0) prevExactUsed.set(sig, cnt - 1);
    else removedPool.push(l);
  }

  if (!addedPool.length && !removedPool.length) {
    return { changed: false, count: 0, lines: [], title: "", summary: "" };
  }

  const lines = [];
  const entries = [];
  const record = (line, before, after) => {
    lines.push(line);
    const beforeWeeks = normText(before?.Weeks), afterWeeks = normText(after?.Weeks);
    const weekLabel = beforeWeeks && afterWeeks && beforeWeeks !== afterWeeks
      ? "（周次：" + beforeWeeks + " → " + afterWeeks + "）"
      : beforeWeeks || afterWeeks ? "（" + (beforeWeeks || afterWeeks) + "）" : "";
    entries.push({ name: normText(after?.Name || before?.Name), line: line + weekLabel, beforeWeeks, afterWeeks });
  };
  const usedRemoved = new Set();
  const usedAdded = new Set();

  // 1. Match same course + slot (room or teacher changed)
  for (let ai = 0; ai < addedPool.length; ai++) {
    const a = addedPool[ai];
    const slotA = lessonSlotKey(a);
    const ri = removedPool.findIndex((r, idx) => !usedRemoved.has(idx) && lessonSlotKey(r) === slotA);
    if (ri >= 0) {
      usedAdded.add(ai);
      usedRemoved.add(ri);
      const r = removedPool[ri];
      const oldRoom = normText(r.Room) || "待定";
      const newRoom = normText(a.Room) || "待定";
      const when = [normText(a.Day), normText(a.Period)].filter(Boolean).join(" ");
      if (oldRoom !== newRoom) {
        record(`换教室：《${normText(a.Name)}》（${when}）${oldRoom} → ${newRoom}`, r, a);
      } else {
        record(`信息更新：《${normText(a.Name)}》（${when}）任课教师 ${normText(r.Teacher) || "待定"} → ${normText(a.Teacher) || "待定"}`, r, a);
      }
    }
  }

  // 2. Match same course name (rescheduled time / period / weeks)
  for (let ai = 0; ai < addedPool.length; ai++) {
    if (usedAdded.has(ai)) continue;
    const a = addedPool[ai];
    const nameA = normText(a.Name);
    const ri = removedPool.findIndex((r, idx) => !usedRemoved.has(idx) && normText(r.Name) === nameA);
    if (ri >= 0) {
      usedAdded.add(ai);
      usedRemoved.add(ri);
      const r = removedPool[ri];
      const oldDesc = [normText(r.Day), normText(r.Period), normText(r.Room)].filter(Boolean).join(" ");
      const newDesc = [normText(a.Day), normText(a.Period), normText(a.Room)].filter(Boolean).join(" ");
      record(`调课：《${nameA}》${oldDesc} → ${newDesc}`, r, a);
    }
  }

  // 3. Remaining added / removed
  for (let ai = 0; ai < addedPool.length; ai++) {
    if (usedAdded.has(ai)) continue;
    const a = addedPool[ai];
    const desc = [normText(a.Day), normText(a.Period), normText(a.Room)].filter(Boolean).join(" ");
    record(`新增课程：《${normText(a.Name)}》（${desc}）`, null, a);
  }
  for (let ri = 0; ri < removedPool.length; ri++) {
    if (usedRemoved.has(ri)) continue;
    const r = removedPool[ri];
    const desc = [normText(r.Day), normText(r.Period)].filter(Boolean).join(" ");
    record(`取消/调整：《${normText(r.Name)}》（原 ${desc}）`, r, null);
  }

  const count = lines.length;
  const title = `广职课表 · 检测到 ${count} 处课表变动`;
  const summary = lines.slice(0, 3).join("\n") + (count > 3 ? `\n…等共 ${count} 项变动` : "");
  return { changed: count > 0, count, lines, title, summary, entries };
}

// Keep changes from successful personal intranet syncs only. Never mix a shared timetable, user, or term.
function recordSchoolChanges(previous, next, diff) {
  const previousId = normText(previous?.Student?.Id);
  const nextId = normText(next?.Student?.Id);
  const comparable = Boolean(previousId && previousId === nextId &&
    !previous?.Student?.IsShared && !next?.Student?.IsShared && normText(next?.Term) &&
    normText(previous?.Term) === normText(next?.Term) && previous?.Lessons?.length && next?.Lessons?.length);
  const checkedAt = next?.Saved || new Date().toISOString();
  if (!comparable) return { checkedAt, compared: false, entries: [] };
  const changes = diff || diffTimetables(previous, next);
  const older = previous.SchoolChanges?.entries;
  const latest = (changes.entries || []).map(e => ({...e, recordedAt: checkedAt}));
  return { checkedAt, compared: true, entries: [...latest, ...(Array.isArray(older) ? older : [])].slice(0, 40) };
}

module.exports = { findDueReminders, findNextClassSummary, beijingNow, diffTimetables, recordSchoolChanges };
