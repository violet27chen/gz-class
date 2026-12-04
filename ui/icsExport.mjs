import { lessonEndTime, lessonStartTime, occurs, weekday } from "./clock.mjs";

const DAY_MS = 86400000;

function addDays(dateStr, offset) {
  return new Date(Date.parse(dateStr + "T00:00:00Z") + offset * DAY_MS).toISOString().slice(0, 10);
}

function escapeIcs(text) {
  return String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function fmtLocalStamp(dateIso, hhmm) {
  const d = String(dateIso || "").replace(/-/g, "");
  const t = String(hhmm || "08:00").replace(":", "") + "00";
  return `${d}T${t}`;
}

function foldLine(line) {
  if (line.length <= 72) return line;
  const out = [];
  let i = 0;
  while (i < line.length) {
    const chunk = line.slice(i, i + (i === 0 ? 72 : 71));
    out.push(i === 0 ? chunk : " " + chunk);
    i += chunk.length;
  }
  return out.join("\r\n");
}

export function buildIcsCalendar(lessons, calendar, options = {}) {
  const monday = calendar?.Monday;
  if (!monday || !Array.isArray(lessons) || !lessons.length) {
    return { filename: "广职课表.ics", content: "", eventCount: 0 };
  }
  const term = String(options.term || "广职课表").trim();
  const leadMinutes = Number.isFinite(options.leadMinutes) ? Math.max(0, Math.round(options.leadMinutes)) : 30;
  const notesMap = options.notesMap || {};
  const maxWeek = Number.isInteger(options.maxWeek) ? options.maxWeek : 24;
  const dtstamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guangzhi Schedule//GXPU Timetable//ZH-CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcs("广职课表 · " + term)}`,
    "X-WR-TIMEZONE:Asia/Shanghai",
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Shanghai",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:CST",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE"
  ];

  let eventCount = 0;
  for (let w = 1; w <= maxWeek; w++) {
    for (let idx = 0; idx < lessons.length; idx++) {
      const lesson = lessons[idx];
      const dayIdx = weekday(lesson?.Day);
      if (dayIdx < 0) continue;
      if (occurs(lesson?.Weeks, w) !== true) continue;
      const start = lessonStartTime(lesson, calendar);
      const end = lessonEndTime(lesson, calendar);
      if (!start || !end) continue;

      const dateIso = addDays(monday, (w - 1) * 7 + dayIdx);
      const titlePrefix = lesson.IsExam ? "[考试] " : "";
      const summary = `${titlePrefix}${lesson.Name || "课程"}`;
      const descParts = [];
      if (lesson.Period) descParts.push(`节次：${lesson.Period}`);
      if (lesson.Teacher) descParts.push(`教师：${lesson.Teacher}`);
      if (lesson.Weeks) descParts.push(`周次：第 ${w} 周（${lesson.Weeks}）`);
      const noteText = lesson.Note || (options.noteLookup ? options.noteLookup(lesson) : notesMap[lesson.Name]) || "";
      if (noteText) descParts.push(`备注：${noteText}`);

      const uid = `gz-${dateIso.replace(/-/g, "")}-${start.replace(":", "")}-${idx}-${w}@class.violet27chen.com`;
      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${uid}`);
      lines.push(`DTSTAMP:${dtstamp}`);
      lines.push(`DTSTART;TZID=Asia/Shanghai:${fmtLocalStamp(dateIso, start)}`);
      lines.push(`DTEND;TZID=Asia/Shanghai:${fmtLocalStamp(dateIso, end)}`);
      lines.push(foldLine(`SUMMARY:${escapeIcs(summary)}`));
      if (lesson.Room) lines.push(foldLine(`LOCATION:${escapeIcs(lesson.Room)}`));
      if (descParts.length) lines.push(foldLine(`DESCRIPTION:${escapeIcs(descParts.join("\n"))}`));
      if (leadMinutes > 0) {
        lines.push("BEGIN:VALARM");
        lines.push("ACTION:DISPLAY");
        lines.push(`TRIGGER:-PT${leadMinutes}M`);
        lines.push(foldLine(`DESCRIPTION:${escapeIcs(`即将上课：${summary}${lesson.Room ? " @ " + lesson.Room : ""}`)}`));
        lines.push("END:VALARM");
      }
      lines.push("END:VEVENT");
      eventCount++;
    }
  }

  lines.push("END:VCALENDAR");
  const safeTerm = term.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 32);
  return {
    filename: `广职课表_${safeTerm || "导出"}.ics`,
    content: lines.join("\r\n") + "\r\n",
    eventCount
  };
}
