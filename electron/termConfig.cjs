"use strict";

// Semester preference model shared by Electron main and tests.
// Stored plain (no secrets): which semester to show, its configured date range,
// and the year/term options learned from the academic portal.

const DAY_MS = 86400000;
const DEFAULT_WEEKS = 20;

function pad2(n) {
  return String(n).padStart(2, "0");
}

function beijingDate(nowMs = Date.now()) {
  return new Date(nowMs + 8 * 3600000).toISOString().slice(0, 10);
}

function normalizeDate(value) {
  if (value === null || value === undefined) return "";
  const s = String(value).trim();
  if (!s) return "";
  let m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
  if (!m) m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "";
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

function addDays(dateStr, offset) {
  const d = normalizeDate(dateStr);
  if (!d) return "";
  return new Date(Date.parse(d + "T00:00:00Z") + offset * DAY_MS).toISOString().slice(0, 10);
}

// Week 1 always starts on a Monday, so any picked date snaps back to its week's Monday.
function mondayOf(dateStr) {
  const d = normalizeDate(dateStr);
  if (!d) return "";
  const dt = new Date(d + "T00:00:00Z");
  const offset = (dt.getUTCDay() + 6) % 7;
  return addDays(d, -offset);
}

function defaultEndDate(startDate) {
  const monday = mondayOf(startDate);
  return monday ? addDays(monday, DEFAULT_WEEKS * 7 - 1) : "";
}

function termKey(xnm, xqm) {
  return `${String(xnm ?? "").trim()}|${String(xqm ?? "").trim()}`;
}

function splitTermKey(key) {
  const raw = String(key || "");
  const idx = raw.indexOf("|");
  if (idx < 0) return { xnm: "", xqm: "" };
  return { xnm: raw.slice(0, idx).trim(), xqm: raw.slice(idx + 1).trim() };
}

function defaultTermName(term) {
  const year = term.yearLabel || term.xnm || "";
  const termPart = term.termLabel || term.xqm || "";
  return [year, termPart].filter(Boolean).join(" · ");
}

function cleanTerm(raw) {
  if (!raw || typeof raw !== "object") return null;
  const xnm = String(raw.xnm ?? "").trim();
  const xqm = String(raw.xqm ?? "").trim();
  if (!xnm || !xqm) return null;
  const startDate = mondayOf(raw.startDate);
  let endDate = normalizeDate(raw.endDate);
  if (startDate && !endDate) endDate = defaultEndDate(startDate);
  if (startDate && endDate && endDate < startDate) endDate = defaultEndDate(startDate);
  const yearLabel = String(raw.yearLabel || "").trim();
  const termLabel = String(raw.termLabel || "").trim();
  const name = String(raw.name || "").trim();
  const base = { xnm, xqm, yearLabel, termLabel };
  return {
    key: termKey(xnm, xqm),
    xnm,
    xqm,
    yearLabel,
    termLabel,
    name: name || defaultTermName(base),
    startDate,
    endDate
  };
}

function cleanOptionList(input) {
  const out = [];
  const index = new Map();
  for (const item of Array.isArray(input) ? input : []) {
    if (item === null || item === undefined) continue;
    const value = String(typeof item === "object" ? (item.value ?? item.key ?? "") : item).trim();
    if (!value) continue;
    const label = String(typeof item === "object" ? (item.label || value) : item).trim() || value;
    if (index.has(value)) {
      out[index.get(value)].label = label;
    } else {
      index.set(value, out.length);
      out.push({ value, label });
    }
  }
  return out;
}

// Reject implausible dates that were seeded from the portal's default semester
// calendar into a different semester (e.g. an autumn Monday recorded as the
// start date of the upcoming spring term). Keep the term itself, drop its dates.
function plausibleTermDates(term, termOptions) {
  if (!term.startDate) return true;
  const opt = termOptions.find(o => o.value === term.xqm);
  const order = semesterOrder(opt);
  if (!order || order > 2) return true;
  const month = Number(term.startDate.slice(5, 7));
  if (order === 2 && month >= 8) return false;
  if (order === 1 && month >= 3 && month <= 7) return false;
  return true;
}

function cleanTermConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const years = cleanOptionList(src.years);
  const termOptions = cleanOptionList(src.termOptions);
  const list = [];
  const seen = new Set();
  for (const item of Array.isArray(src.list) ? src.list : []) {
    const term = cleanTerm(item);
    if (!term || seen.has(term.key)) continue;
    seen.add(term.key);
    if (!plausibleTermDates(term, termOptions)) {
      term.startDate = "";
      term.endDate = "";
    }
    list.push(term);
  }
  const mode = src.mode === "manual" ? "manual" : "auto";
  const manualRaw = splitTermKey(src.manualKey);
  const manualKey = manualRaw.xnm && manualRaw.xqm ? termKey(manualRaw.xnm, manualRaw.xqm) : "";
  return {
    mode,
    manualKey,
    list,
    years,
    termOptions,
    learnedAt: String(src.learnedAt || "")
  };
}

function mergeOptions(config, options) {
  const cfg = cleanTermConfig(config);
  if (!options || typeof options !== "object") return cfg;
  const years = Array.isArray(options.years) ? options.years : [];
  const terms = Array.isArray(options.terms) ? options.terms : (Array.isArray(options.termOptions) ? options.termOptions : []);
  if (years.length) cfg.years = cleanOptionList([...cfg.years, ...years]);
  if (terms.length) cfg.termOptions = cleanOptionList([...cfg.termOptions, ...terms]);
  cfg.learnedAt = new Date().toISOString();
  return cfg;
}

const CN_SEMESTER_NUM = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5 };

// Map a portal option (value/label) to a semester ordinal: 1 = first term, 2 = second term.
function semesterOrder(option) {
  if (!option || typeof option !== "object") return 0;
  const parse = (text) => {
    const s = String(text ?? "").trim();
    if (!s) return 0;
    const m = s.match(/第?\s*([一二三四五1-5])\s*学期/);
    if (m) return CN_SEMESTER_NUM[m[1]] || Number(m[1]) || 0;
    if (/^[1-5]$/.test(s)) return Number(s);
    if (CN_SEMESTER_NUM[s]) return CN_SEMESTER_NUM[s];
    return 0;
  };
  return parse(option.label) || parse(option.value);
}

// Without configured dates, pick the semester from today's date rather than the
// portal's default selection: the autumn term runs Aug-Feb (winter break
// included) and the spring term Mar-Jul, matching the school calendar.
function guessTermForDate(config, today = beijingDate()) {
  const cfg = cleanTermConfig(config);
  const day = normalizeDate(today) || beijingDate();
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  if (!year || !month) return null;
  const xnm = String(month >= 8 ? year : year - 1);
  const xqm = month >= 8 || month <= 2 ? "1" : "2";
  const pickYear = () => {
    if (!cfg.years.length) return { value: xnm, label: xnm };
    const exact = cfg.years.find(o => o.value === xnm);
    if (exact) return exact;
    const numeric = cfg.years
      .map(o => ({ option: o, num: Number(String(o.value).match(/\d{4}/)?.[0] || "") }))
      .filter(x => Number.isFinite(x.num) && x.num > 0);
    if (!numeric.length) return { value: xnm, label: xnm };
    const target = Number(xnm);
    numeric.sort((a, b) => Math.abs(a.num - target) - Math.abs(b.num - target) || b.num - a.num);
    return numeric[0].option;
  };
  const wantSem = xqm === "1" ? 1 : 2;
  const pickTerm = () => {
    // Portals use opaque option values (e.g. 3/12/16) with labels like "1", "2", "第一学期".
    const byOrder = cfg.termOptions.find(o => semesterOrder(o) === wantSem);
    if (byOrder) return byOrder;
    const exact = cfg.termOptions.find(o => o.value === xqm);
    if (exact) return exact;
    return { value: xqm, label: xqm === "1" ? "第一学期" : "第二学期" };
  };
  const yearOpt = pickYear();
  const termOpt = pickTerm();
  const key = termKey(yearOpt.value, termOpt.value);
  const existing = cfg.list.find(t => t.key === key);
  if (existing) return existing;
  return cleanTerm({
    xnm: yearOpt.value,
    xqm: termOpt.value,
    yearLabel: yearOpt.label,
    termLabel: termOpt.label
  });
}

function termHasPublishedData(context, key) {
  if (!key) return false;
  const src = context && context.published;
  if (!src) return false;
  if (typeof src === "function") return Boolean(src(key));
  if (Array.isArray(src)) return src.includes(key);
  if (typeof src.has === "function") return src.has(key);
  if (typeof src === "object") return Boolean(src[key]);
  return false;
}

function termFromKey(cfg, key) {
  if (!key) return null;
  const existing = cfg.list.find(t => t.key === key);
  if (existing) return existing;
  const { xnm, xqm } = splitTermKey(key);
  if (!xnm || !xqm) return null;
  return cleanTerm({ xnm, xqm });
}

// Calendar-aware resolution. Context comes from the live app state:
//   portalDefaultKey: the term the academic portal currently selects
//   published: keys of terms whose timetable actually has lessons cached
// Configured/learned term dates win; each term holds until the next term starts.
// Then today's date is used, except that we never jump to a newer term that has
// no timetable yet unless the portal itself also points at it.
function resolveTerm(config, today = beijingDate(), context = {}) {
  const cfg = cleanTermConfig(config);
  const day = normalizeDate(today) || beijingDate();
  if (cfg.mode === "manual" && cfg.manualKey) {
    const hit = cfg.list.find(t => t.key === cfg.manualKey);
    if (hit) return { term: hit, source: "manual" };
    const { xnm, xqm } = splitTermKey(cfg.manualKey);
    if (xnm && xqm) {
      return { term: cleanTerm({ xnm, xqm }), source: "manual" };
    }
    return null;
  }
  const dated = cfg.list
    .filter(t => t.startDate)
    .map(t => ({ term: t, start: t.startDate, end: t.endDate || defaultEndDate(t.startDate) }))
    .sort((a, b) => a.start.localeCompare(b.start));
  for (let i = dated.length - 1; i >= 0; i--) {
    const cur = dated[i];
    const next = dated[i + 1];
    let limit = cur.end;
    if (next && next.start > cur.start) {
      // Vacations belong to the term that just ended, until the next one starts.
      const beforeNext = addDays(next.start, -1);
      if (beforeNext > limit) limit = beforeNext;
    }
    if (day >= cur.start && day <= limit) return { term: cur.term, source: "auto" };
  }
  const guessed = guessTermForDate(cfg, day);
  const recentEntry = [...dated].reverse().find(x => x.start <= day) || null;
  const recent = recentEntry ? recentEntry.term : null;
  const portalKey = String((context && context.portalDefaultKey) || "");
  const portalTerm = termFromKey(cfg, portalKey);
  if (guessed) {
    const guessedDated = dated.find(x => x.term.key === guessed.key) || null;
    if (guessedDated && guessedDated.start > day) {
      // The guessed term has a known start date that hasn't arrived yet.
      if (recent && recent.key !== guessed.key) return { term: recent, source: "hold" };
      return { term: guessed, source: "time" };
    }
    if (termHasPublishedData(context, guessed.key)) return { term: guessed, source: "time" };
    if (portalKey && portalKey === guessed.key) return { term: guessed, source: "time" };
    if (portalTerm && termHasPublishedData(context, portalKey)) {
      if (recent && portalTerm.key === recent.key) return { term: recent, source: "hold" };
      return { term: portalTerm, source: "portal" };
    }
    if (recent && recent.key !== guessed.key) return { term: recent, source: "hold" };
    // Never override today's inferred semester with the portal's default just
    // because it points elsewhere: the portal can already default to next term
    // before that term's timetable is published.
    return { term: guessed, source: "time" };
  }
  if (!dated.length) return null;
  // Last resort: the closest configured semester.
  if (recent) return { term: recent, source: "nearest" };
  const future = dated[0];
  return future ? { term: future.term, source: "nearest" } : null;
}

function guessTermMonday(term) {
  const s = String(term || "").trim();
  const m = s.match(/(\d{4})\s*[-–—]\s*(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  const second = /(?:第二学期|第2学期|·\s*2$|\|\s*2$)/.test(s);
  return mondayOf(second ? `${y + 1}-02-23` : `${y}-09-01`) || null;
}

function applyTermToSnapshot(snapshot, term) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  if (!snapshot.Clock || typeof snapshot.Clock !== "object") snapshot.Clock = { Monday: null, Bells: {} };
  if (snapshot.OfficialMonday === undefined) snapshot.OfficialMonday = snapshot.Clock.Monday || null;
  const configured = term && term.startDate ? mondayOf(term.startDate) : "";
  snapshot.Clock.Monday = configured || snapshot.OfficialMonday || null;
  return snapshot;
}

function seedTermFromSnapshot(config, snapshot) {
  const cfg = cleanTermConfig(config);
  if (!snapshot || typeof snapshot !== "object") return cfg;
  if (!snapshot.TermKey) return cfg;
  const xnm = String(snapshot.TermXnm || splitTermKey(snapshot.TermKey).xnm || "").trim();
  const xqm = String(snapshot.TermXqm || splitTermKey(snapshot.TermKey).xqm || "").trim();
  if (!xnm || !xqm) return cfg;
  const key = termKey(xnm, xqm);
  const officialMonday = mondayOf(snapshot.OfficialMonday || snapshot.Clock?.Monday || "");
  let term = cfg.list.find(t => t.key === key);
  if (!term) {
    term = cleanTerm({
      xnm,
      xqm,
      yearLabel: snapshot.TermYearLabel || "",
      termLabel: snapshot.TermLabel || "",
      name: snapshot.Term || "",
      startDate: officialMonday,
      endDate: officialMonday ? defaultEndDate(officialMonday) : ""
    });
    if (term) cfg.list.push(term);
  } else if (!term.startDate && officialMonday) {
    term.startDate = officialMonday;
    term.endDate = defaultEndDate(officialMonday);
  }
  return cfg;
}

module.exports = {
  DAY_MS,
  DEFAULT_WEEKS,
  beijingDate,
  normalizeDate,
  addDays,
  mondayOf,
  defaultEndDate,
  termKey,
  cleanTerm,
  cleanOptionList,
  cleanTermConfig,
  mergeOptions,
  semesterOrder,
  guessTermForDate,
  guessTermMonday,
  resolveTerm,
  applyTermToSnapshot,
  seedTermFromSnapshot
};
