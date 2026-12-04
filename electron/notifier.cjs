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

function resolveCalendar(snapshot) {
  const term = String(snapshot?.Term || "").trim();
  const confirmed = /^2026\s*[-–—]\s*2027(?:\s*学年)?\s*·\s*(?:1|第一学期|第1学期)$/.test(term) ? "2026-08-31" : null;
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

module.exports = { findDueReminders, findNextClassSummary, beijingNow };
