"use strict";

const CLOCK_PATTERN = /(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)/g;
const CLOCK_EXACT = /^([01]?\d|2[0-3])[:：]([0-5]\d)(?::\d{2})?$/;

function htmlDecode(str) {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function field(row, ...keys) {
  if (!row || typeof row !== "object") return "";
  for (const key of keys) {
    const v = row[key];
    if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim();
  }
  return "";
}

function normalizeTime(value) {
  const m = String(value || "").trim().match(CLOCK_EXACT);
  return m ? m[1].padStart(2, "0") + ":" + m[2] : null;
}

function attribute(attrs, name) {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = String(attrs || "").match(re);
  if (!m) return "";
  return htmlDecode(m[1] ?? m[2] ?? m[3] ?? "");
}

function plainText(html) {
  return htmlDecode(String(html || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function parseDateToMonday(dateStr) {
  const s = String(dateStr || "").trim();
  let y, mo, d;
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!m) m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
  if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const offset = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - offset);
  return dt.toISOString().slice(0, 10);
}

class TermClock {
  constructor() {
    this.Monday = null;
    this.Bells = {};
  }

  addBell(number, start, end, group = "", part = "") {
    const s = normalizeTime(start);
    const e = normalizeTime(end);
    const m = String(number || "").match(/^\s*(?:第\s*)?(\d{1,2})\s*(?:节)?\s*$/);
    if (!m || !s || !e || s >= e) return;
    const n = Number(m[1]);
    if (n >= 1 && n <= 40) {
      const entry = { Start: s, End: e };
      if (group) entry.Group = String(group).trim();
      if (part) entry.Part = String(part).trim();
      this.Bells[String(n)] = entry;
    }
  }

  anchor(dateStr) {
    if (this.Monday) return;
    const monday = parseDateToMonday(dateStr);
    if (monday) this.Monday = monday;
  }

  currentWeek(value) {
    if (this.Monday) return;
    const m = String(value || "").match(/^\s*(?:第\s*)?(\d{1,2})(?:\s*周)?\s*$/);
    if (!m) return;
    const week = Number(m[1]);
    if (week < 1 || week > 40) return;
    const today = new Date(Date.now() + 8 * 3600 * 1000);
    today.setUTCHours(0, 0, 0, 0);
    today.setUTCDate(today.getUTCDate() - 7 * (week - 1));
    this.anchor(today.toISOString().slice(0, 10));
  }

  static fromObject(root) {
    const clock = new TermClock();
    if (!root || typeof root !== "object") return clock;
    clock.anchor(field(root, "xqksrq", "kxrq", "xqkssj", "ksrq"));
    clock.currentWeek(field(root, "dqzc", "currentWeek", "zc"));
    for (const key of ["jcList", "jcsjList", "jcsj", "sjkzList", "periods"]) {
      const list = root[key];
      if (!Array.isArray(list)) continue;
      for (const row of list) {
        if (!row || typeof row !== "object") continue;
        const period = field(row, "jc", "jcm", "jcs", "jcmc", "period");
        const group = field(row, "xsdj", "group");
        const part = field(row, "rsdmc", "part");
        clock.addBell(period, field(row, "kssj", "qssj", "sksj", "start"), field(row, "jssj", "xksj", "end"), group, part);
        const range = [...field(row, "jcsj", "sjd").matchAll(CLOCK_PATTERN)].map(x => x[0]);
        if (range.length === 2) clock.addBell(period, range[0], range[1], group, part);
      }
    }
    return clock;
  }

  readPage(html) {
    const src = String(html || "");
    const plain = htmlDecode(src.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "));
    const first = plain.match(/(?:第一周周一|开学日期|学期开始日期|第一周|第\s*1\s*周)[^0-9]{0,20}(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{4}年\d{1,2}月\d{1,2}日)/);
    if (first) this.anchor(first[1]);
    const week = plain.match(/(?:当前(?:教学)?周(?:次)?|本(?:教学)?周|现在是|今天是|第\s*\d\s*学期)\s*[:：为,，\s]*第?\s*(\d{1,2})\s*(?:教学)?周/);
    if (week) this.currentWeek(week[1]);
    const genericWeek = plain.match(/(?:^|[\s，,。；;（(])第\s*(\d{1,2})\s*教学周/);
    if (genericWeek) this.currentWeek(genericWeek[1]);

    for (const m of src.matchAll(/\b(?:data-current-week|(?:var|let|const)\s+(?:dqzc|currentWeek))\s*=\s*['"]?(\d{1,2})\b/gi)) {
      this.currentWeek(m[1]);
    }
    for (const m of src.matchAll(/\b(?:jcsjList|jcList)\s*[:=]\s*(\[\s*\{[^;<>]{1,20000}?\}\s*\])/g)) {
      try {
        const parsed = JSON.parse(m[1]);
        if (Array.isArray(parsed)) this.fillMissing(TermClock.fromObject({ jcList: parsed }));
      } catch {}
    }
    for (const m of src.matchAll(/<input\b([^>]*)>/gi)) {
      const attrs = m[1];
      const key = attribute(attrs, "id") || attribute(attrs, "name");
      const value = attribute(attrs, "value");
      if (key === "dqzc" || key === "currentWeek") this.currentWeek(value);
      if (key === "xqksrq" || key === "kxrq") this.anchor(value);
    }
    for (const row of src.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...row[1].matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)];
      for (let i = 0; i < cells.length; i++) {
        const cell = plainText(cells[i][2]);
        const n = cell.match(/^(?:第\s*)?(\d{1,2})\s*(?:节(?:课)?)?(?=\s|$|[（(])/);
        if (!n) continue;
        let detail = cell + " " + attribute(cells[i][1], "title");
        if (cells.length <= 4) {
          for (let j = i + 1; j < cells.length; j++) detail += " " + plainText(cells[j][2]);
        }
        const times = [...detail.matchAll(CLOCK_PATTERN)].map(x => x[0]);
        if (times.length === 2) this.addBell(n[1], times[0], times[1]);
      }
    }
  }

  fillMissing(old) {
    if (!old) return;
    if (!this.Monday && old.Monday) this.Monday = old.Monday;
    if (old.Bells) {
      for (const [k, v] of Object.entries(old.Bells)) {
        if (!this.Bells[k]) this.Bells[k] = v;
        else if (v) {
          if (!this.Bells[k].Group && v.Group) this.Bells[k].Group = v.Group;
          if (!this.Bells[k].Part && v.Part) this.Bells[k].Part = v.Part;
        }
      }
    }
  }

  toJSON() {
    return { Monday: this.Monday, Bells: this.Bells };
  }
}

function parseSchedule(body, term) {
  let root;
  try { root = JSON.parse(body); } catch {
    throw new Error("教务课表接口返回格式异常，未能解析课程数据。");
  }
  if (!root || typeof root !== "object" || String(field(root, "success")).toLowerCase() === "false" || !Array.isArray(root.kbList)) {
    throw new Error("教务接口未返回有效课表数据。");
  }
  const lessons = [];
  for (const row of root.kbList) {
    if (!row || typeof row !== "object" || !field(row, "kcmc")) {
      throw new Error("教务课表数据条目缺少课程名称。");
    }
    let day = field(row, "xqjmc", "xqj");
    const n = Number(day);
    if (Number.isInteger(n) && n >= 1 && n <= 7) day = "星期" + "一二三四五六日"[n - 1];
    lessons.push({
      Day: day,
      Period: field(row, "jc", "jcs"),
      Name: field(row, "kcmc"),
      Room: field(row, "cdmc", "cdbh"),
      Building: field(row, "jxlmc", "lh", "lh_mc", "jxl"),
      Floor: field(row, "lc", "lch", "cdlc", "louceng"),
      RoomType: field(row, "cdlbmc", "cdlx"),
      Weeks: field(row, "zcd"),
      Teacher: field(row, "xm", "jsxm"),
      CampusId: field(row, "xqh_id"),
      Starts: normalizeTime(field(row, "kssj", "sksj")),
      Ends: normalizeTime(field(row, "jssj", "xksj"))
    });
  }
  if (Array.isArray(root.sjkList)) {
    for (const row of root.sjkList) {
      if (row && typeof row === "object" && field(row, "kcmc")) {
        lessons.push({
          Day: "实践",
          Name: field(row, "kcmc"),
          Period: field(row, "jc", "jcs"),
          Room: field(row, "cdmc"),
          Weeks: field(row, "zcd", "qsjsz"),
          Teacher: field(row, "xm"),
          CampusId: "",
          Starts: null,
          Ends: null
        });
      }
    }
  }
  const xsxx = root.xsxx && typeof root.xsxx === "object" ? root.xsxx : null;
  const studentName = xsxx ? field(xsxx, "XM", "xm") : "";
  const student = xsxx && (studentName || field(xsxx, "XH", "xh")) ? {
    Name: studentName,
    Id: field(xsxx, "XH", "xh"),
    ClassName: field(xsxx, "BJMC", "bjmc"),
    Major: field(xsxx, "ZYMC", "zymc"),
    Grade: field(xsxx, "NJDM_ID", "njdm_id")
  } : null;
  return {
    Saved: new Date().toISOString(),
    Term: term,
    Student: student,
    Lessons: lessons,
    Clock: TermClock.fromObject(root)
  };
}

module.exports = { TermClock, parseSchedule, field, attribute, htmlDecode, plainText, normalizeTime };
