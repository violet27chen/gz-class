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

function cleanTermConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const list = [];
  const seen = new Set();
  for (const item of Array.isArray(src.list) ? src.list : []) {
    const term = cleanTerm(item);
    if (!term || seen.has(term.key)) continue;
    seen.add(term.key);
    list.push(term);
  }
  const mode = src.mode === "manual" ? "manual" : "auto";
  const manualRaw = splitTermKey(src.manualKey);
  const manualKey = manualRaw.xnm && manualRaw.xqm ? termKey(manualRaw.xnm, manualRaw.xqm) : "";
  return {
    mode,
    manualKey,
    list,
    years: cleanOptionList(src.years),
    termOptions: cleanOptionList(src.termOptions),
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

function resolveTerm(config, today = beijingDate()) {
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
  const dated = cfg.list.filter(t => t.startDate);
  if (!dated.length) return null;
  const covering = dated
    .filter(t => day >= t.startDate && day <= (t.endDate || defaultEndDate(t.startDate)))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  if (covering.length) return { term: covering[0], source: "auto" };
  // Vacations fall back to the closest configured semester rather than the portal's default.
  const past = dated.filter(t => t.startDate <= day).sort((a, b) => b.startDate.localeCompare(a.startDate));
  if (past.length) return { term: past[0], source: "nearest" };
  const future = [...dated].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (future.length) return { term: future[0], source: "nearest" };
  return null;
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
  resolveTerm,
  applyTermToSnapshot,
  seedTermFromSnapshot
};
