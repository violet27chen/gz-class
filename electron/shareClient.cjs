"use strict";

const http = require("node:http");
const https = require("node:https");
const crypto = require("node:crypto");
const zlib = require("node:zlib");

const SHARE_ORIGIN = "https://class.violet27chen.com";
const SHARE_HOST = "class.violet27chen.com";
const RELAY_BASE = "https://textdb.online";
const RELAY_UPDATE = `${RELAY_BASE}/update`;
const RELAY_PREFIX = "gzv27c-";
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function defaultHttp(urlStr, opts = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch {
      reject(new Error("共享链接格式不正确，请输入如 class.violet27chen.com/xxxxxx 的链接。"));
      return;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      reject(new Error("仅支持 http 或 https 公网共享链接。"));
      return;
    }
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, {
      method: opts.method || "GET",
      headers: {
        "User-Agent": UA,
        "Accept-Encoding": "gzip, deflate",
        ...(opts.headers || {})
      },
      timeout: opts.timeout || 10000
    }, res => {
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => {
        let raw = Buffer.concat(chunks);
        const enc = String(res.headers["content-encoding"] || "").toLowerCase();
        try {
          if (enc.includes("gzip")) raw = zlib.gunzipSync(raw);
          else if (enc.includes("deflate")) raw = zlib.inflateSync(raw);
        } catch {}
        resolve({ status: res.statusCode || 0, headers: res.headers, text: () => raw.toString("utf8") });
      });
    });
    req.on("timeout", () => req.destroy(new Error("连接公网共享服务超时，请检查网络连接。")));
    req.on("error", err => reject(new Error(err.message || "无法连接公网共享服务。")));
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

// Generate clean 6-char short code for https://class.violet27chen.com/xxxxxx
function createShareKey() {
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

function createShareToken() {
  return crypto.randomBytes(18).toString("hex");
}

function shortUrlFor(code) {
  return `${SHARE_ORIGIN}/${code}`;
}

function extractShortCode(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.hostname.toLowerCase() === SHARE_HOST) {
      const m = u.pathname.match(/^\/([a-zA-Z0-9_-]{4,32})\/?$/);
      if (m) return m[1];
    }
  } catch {}
  return null;
}

function normalizeShareUrl(input) {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("请输入共享短链接（如 class.violet27chen.com/xxxxxx）。");
  if (/^[a-zA-Z0-9_-]{4,32}$/.test(raw)) return shortUrlFor(raw);
  const withProto = /^https?:\/\//i.test(raw) ? raw : (/^class\.violet27chen\.com\//i.test(raw) ? "https://" + raw : raw);
  let u;
  try { u = new URL(withProto); } catch {
    throw new Error("共享链接格式无效，请输入如 https://class.violet27chen.com/xxxxxx 的链接。");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("共享链接必须以 https:// 或 http:// 开头。");
  }
  return u.toString();
}

// Strictly sanitize shared timetable: NEVER include username, password, student ID (XH), or cookies!
function buildSharedPayload(snapshot, options = {}) {
  if (!snapshot || !Array.isArray(snapshot.Lessons)) {
    throw new Error("当前还没有可共享的课表数据，请先同步一次课表。");
  }
  const hideName = options.hideName !== false;
  const student = snapshot.Student || {};
  const className = String(student.ClassName || student.Major || "").trim();
  const sharedBy = hideName ? (className ? `${className}同学` : "同班同学") : (String(student.Name || "").trim() || className || "同班同学");
  const lessons = snapshot.Lessons.map(l => ({
    Day: String(l.Day || ""),
    Period: String(l.Period || ""),
    Name: String(l.Name || ""),
    Room: String(l.Room || ""),
    Building: String(l.Building || ""),
    Floor: String(l.Floor || ""),
    RoomType: String(l.RoomType || ""),
    Weeks: String(l.Weeks || ""),
    Teacher: String(l.Teacher || ""),
    CampusId: String(l.CampusId || ""),
    Starts: l.Starts || null,
    Ends: l.Ends || null
  }));
  return {
    version: 1,
    app: "guangzhi-schedule",
    updatedAt: new Date().toISOString(),
    term: String(snapshot.Term || ""),
    className,
    sharedBy,
    lessons,
    clock: snapshot.Clock || { Monday: null, Bells: {} },
    ...(options.appearance ? {appearance:options.appearance} : {})
  };
}

async function publishShared(code, payload, transportOrOpts = defaultHttp, maybeTransport = null) {
  let editToken = "";
  let transport = defaultHttp;
  if (typeof transportOrOpts === "function") {
    transport = transportOrOpts;
  } else if (transportOrOpts && typeof transportOrOpts === "object") {
    editToken = String(transportOrOpts.token || "");
    transport = transportOrOpts.transport || maybeTransport || defaultHttp;
  }
  const jsonText = JSON.stringify(payload);
  // 1. Primary: publish directly to user's Cloudflare KV Worker at https://class.violet27chen.com/api/share/<code>
  try {
    const primaryUrl = `${SHARE_ORIGIN}/api/share/${encodeURIComponent(code)}`;
    const hdrs = {
      "Content-Type": "application/json; charset=UTF-8",
      "Content-Length": String(Buffer.byteLength(jsonText))
    };
    if (editToken) hdrs["X-Share-Token"] = editToken;
    const primaryRes = await transport(primaryUrl, {
      method: "PUT",
      headers: hdrs,
      body: jsonText,
      timeout: 5000
    });
    if (primaryRes.status >= 200 && primaryRes.status < 300) {
      return { key: code, url: shortUrlFor(code), updatedAt: payload.updatedAt };
    }
    if (primaryRes.status === 400 || primaryRes.status === 403 || primaryRes.status === 413) {
      let msg = `发布共享课表被拒绝（HTTP ${primaryRes.status}）`;
      try { const j = JSON.parse(primaryRes.text()); if (j?.error) msg = j.error; } catch {}
      throw new Error(msg);
    }
  } catch (err) {
    if (err && /拒绝|无权|格式|超过|敏感/.test(err.message || "")) throw err;
  }

  // 2. Fallback relay only when custom domain Worker is not reachable yet
  const relayKey = RELAY_PREFIX + code;
  const body = new URLSearchParams({ value: jsonText }).toString();
  const url = `${RELAY_UPDATE}?key=${encodeURIComponent(relayKey)}`;
  const res = await transport(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "Content-Length": String(Buffer.byteLength(body))
    },
    body,
    timeout: 12000
  });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`发布共享课表失败（HTTP ${res.status}）。`);
  }
  let parsed;
  try { parsed = JSON.parse(res.text()); } catch {
    throw new Error("公网共享服务返回了无法解析的响应。");
  }
  if (!parsed || parsed.status !== 1) {
    throw new Error(parsed?.error ? `发布失败：${parsed.error}` : "发布共享课表未成功，请稍后重试。");
  }
  return { key: code, url: shortUrlFor(code), updatedAt: payload.updatedAt };
}

async function deleteShared(code, transportOrOpts = defaultHttp) {
  if (!code) return;
  let editToken = "";
  let transport = defaultHttp;
  if (typeof transportOrOpts === "function") {
    transport = transportOrOpts;
  } else if (transportOrOpts && typeof transportOrOpts === "object") {
    editToken = String(transportOrOpts.token || "");
    transport = transportOrOpts.transport || defaultHttp;
  }
  try {
    const hdrs = editToken ? { "X-Share-Token": editToken } : {};
    await transport(`${SHARE_ORIGIN}/api/share/${encodeURIComponent(code)}`, { method: "DELETE", headers: hdrs, timeout: 4000 });
  } catch {}
  try {
    const relayKey = RELAY_PREFIX + code;
    const body = "value=";
    await transport(`${RELAY_UPDATE}?key=${encodeURIComponent(relayKey)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Content-Length": String(Buffer.byteLength(body))
      },
      body,
      timeout: 8000
    });
  } catch {}
}

function parseSharedJson(text, url) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("该共享链接内容为空，可能共享者已停止共享。");
  let data;
  try { data = JSON.parse(trimmed); } catch {
    throw new Error("共享链接返回的不是有效的课表数据，请确认链接是否正确。");
  }
  const rawLessons = Array.isArray(data.lessons) ? data.lessons : (Array.isArray(data.Lessons) ? data.Lessons : null);
  if (!rawLessons) {
    throw new Error("共享数据缺少课程列表，请确认这是由广职课表生成的共享链接。");
  }
  const lessons = rawLessons.filter(l => l && typeof l === "object" && (l.Name || l.kcmc)).map(l => ({
    Day: String(l.Day || ""),
    Period: String(l.Period || ""),
    Name: String(l.Name || ""),
    Room: String(l.Room || ""),
    Building: String(l.Building || ""),
    Floor: String(l.Floor || ""),
    RoomType: String(l.RoomType || ""),
    Weeks: String(l.Weeks || ""),
    Teacher: String(l.Teacher || ""),
    CampusId: String(l.CampusId || ""),
    Starts: l.Starts || null,
    Ends: l.Ends || null
  }));
  const sharedBy = String(data.sharedBy || data.className || "共享课表").trim();
  const className = String(data.className || "").trim();
  const updatedAt = String(data.updatedAt || new Date().toISOString());
  const clock = (data.clock && typeof data.clock === "object")
    ? { Monday: data.clock.Monday || null, Bells: data.clock.Bells || {} }
    : { Monday: null, Bells: {} };
  return {
    url,
    sharedBy,
    className,
    updatedAt,
    snapshot: {
      Saved: updatedAt,
      Term: String(data.term || data.Term || "共享学期"),
      Student: {
        Name: sharedBy,
        Id: "",
        ClassName: className,
        Major: "",
        Grade: "",
        IsShared: true
      },
      Lessons: lessons,
      Clock: clock
    }
  };
}

async function httpGetFollow(url, transport, timeout) {
  let cur = url;
  let res = null;
  for (let i = 0; i < 4; i++) {
    res = await transport(cur, {
      method: "GET",
      headers: { Accept: "application/json, text/plain, */*", "Cache-Control": "no-cache" },
      timeout
    });
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      cur = new URL(res.headers.location, cur).toString();
      continue;
    }
    break;
  }
  return res;
}

async function fetchShared(rawUrl, transport = defaultHttp) {
  const url = normalizeShareUrl(rawUrl);
  const shortCode = extractShortCode(url);

  if (shortCode) {
    // 1. Primary: read directly from Cloudflare KV Worker https://class.violet27chen.com/<code>
    try {
      const primary = await httpGetFollow(url, transport, 5000);
      if (primary && primary.status >= 200 && primary.status < 300) {
        const text = primary.text().trim();
        if (text.startsWith("{")) return parseSharedJson(text, url);
      }
      if (primary && primary.status === 404) {
        try {
          const j = JSON.parse(primary.text());
          if (j && j.ok === false && j.error) throw new Error(j.error);
        } catch (inner) {
          if (inner && /不存在|停止共享/.test(inner.message || "")) throw inner;
        }
      }
    } catch (err) {
      if (err && /不存在|停止共享/.test(err.message || "")) throw err;
    }

    // 2. Fallback relay lookup for short code
    const relayUrl = `${RELAY_BASE}/${encodeURIComponent(RELAY_PREFIX + shortCode)}`;
    const relayRes = await httpGetFollow(relayUrl, transport, 12000);
    if (!relayRes || relayRes.status < 200 || relayRes.status >= 300) {
      throw new Error(`拉取共享课表失败（HTTP ${relayRes ? relayRes.status : 0}），请检查短链接是否正确。`);
    }
    return parseSharedJson(relayRes.text(), url);
  }

  const res = await httpGetFollow(url, transport, 12000);
  if (!res || res.status < 200 || res.status >= 300) {
    throw new Error(`拉取共享课表失败（HTTP ${res ? res.status : 0}），请检查共享链接是否有效。`);
  }
  return parseSharedJson(res.text(), url);
}

module.exports = {
  SHARE_ORIGIN,
  createShareKey,
  createShareToken,
  shortUrlFor,
  normalizeShareUrl,
  buildSharedPayload,
  publishShared,
  deleteShared,
  fetchShared
};
