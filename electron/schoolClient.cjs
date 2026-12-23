"use strict";

const http = require("node:http");
const https = require("node:https");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { TermClock, parseSchedule, field, attribute, htmlDecode } = require("./termClock.cjs");

const DEFAULT_BASE = "http://172.20.1.12";
const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

class SignInRequired extends Error {
  constructor(message = "", credentialsRejected = false) {
    super(message);
    this.name = "SignInRequired";
    this.credentialsRejected = credentialsRejected;
  }
}

class NetworkError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "NetworkError";
    this.code = code || "NETWORK";
  }
}

class CookieJar {
  constructor() {
    this.map = new Map();
  }

  clear() {
    this.map.clear();
  }

  absorb(setCookies, requestUrl) {
    if (!setCookies) return;
    const list = Array.isArray(setCookies) ? setCookies : [setCookies];
    const u = new URL(requestUrl);
    for (const raw of list) {
      const parts = String(raw || "").split(";").map(s => s.trim()).filter(Boolean);
      if (!parts.length) continue;
      const eq = parts[0].indexOf("=");
      if (eq <= 0) continue;
      const name = parts[0].slice(0, eq).trim();
      const value = parts[0].slice(eq + 1).trim();
      let domain = u.hostname;
      let path = "/";
      let expires = 0;
      let remove = false;
      let httpOnly = false;
      let secure = false;
      for (const attr of parts.slice(1)) {
        const aeq = attr.indexOf("=");
        const k = (aeq < 0 ? attr : attr.slice(0, aeq)).trim().toLowerCase();
        const v = aeq < 0 ? "" : attr.slice(aeq + 1).trim();
        if (k === "path" && v) path = v;
        else if (k === "domain" && v) domain = v.replace(/^\./, "").toLowerCase();
        else if (k === "httponly") httpOnly = true;
        else if (k === "secure") secure = true;
        else if (k === "max-age") {
          const sec = Number(v);
          if (Number.isFinite(sec)) {
            if (sec <= 0) remove = true;
            else expires = Date.now() + sec * 1000;
          }
        } else if (k === "expires") {
          const ts = Date.parse(v);
          if (Number.isFinite(ts)) {
            if (ts <= Date.now()) remove = true;
            else expires = ts;
          }
        }
      }
      const key = `${domain}\0${path}\0${name}`;
      if (remove || value === "deleteMe") this.map.delete(key);
      else this.map.set(key, { name, value, domain, path, expires, httpOnly, secure });
    }
  }

  headerFor(requestUrl) {
    const u = new URL(requestUrl);
    const host = u.hostname.toLowerCase();
    const pathname = u.pathname || "/";
    const now = Date.now();
    const matched = [];
    for (const [key, c] of this.map.entries()) {
      if (c.expires && c.expires <= now) {
        this.map.delete(key);
        continue;
      }
      if (host !== c.domain && !host.endsWith("." + c.domain)) continue;
      const p = c.path.endsWith("/") ? c.path : c.path + "/";
      const matchesPath = pathname === c.path || pathname.startsWith(p) || c.path === "/";
      if (matchesPath) matched.push(c);
    }
    matched.sort((a, b) => b.path.length - a.path.length);
    return matched.map(c => `${c.name}=${c.value}`).join("; ");
  }

  exportList() {
    const now = Date.now();
    return [...this.map.values()].filter(c => !c.expires || c.expires > now);
  }

  importList(entries, allowedHost) {
    if (!Array.isArray(entries)) return;
    const host = allowedHost.toLowerCase();
    const now = Date.now();
    for (const c of entries) {
      if (!c || !c.name || !c.domain) continue;
      const d = String(c.domain).replace(/^\./, "").toLowerCase();
      if (d !== host) continue;
      if (c.expires && c.expires <= now) continue;
      const p = c.path || "/";
      this.map.set(`${d}\0${p}\0${c.name}`, {
        name: String(c.name),
        value: String(c.value ?? ""),
        domain: d,
        path: p,
        expires: Number(c.expires) || 0,
        httpOnly: Boolean(c.httpOnly),
        secure: Boolean(c.secure)
      });
    }
  }
}

function trimLeadingZeros(buf) {
  let i = 0;
  while (i < buf.length - 1 && buf[i] === 0) i++;
  return i === 0 ? buf : buf.subarray(i);
}

function encryptPassword(password, modulusB64, exponentB64) {
  const n = trimLeadingZeros(Buffer.from(modulusB64, "base64")).toString("base64url");
  const e = trimLeadingZeros(Buffer.from(exponentB64, "base64")).toString("base64url");
  const pubKey = crypto.createPublicKey({ key: { kty: "RSA", n, e }, format: "jwk" });
  return crypto.publicEncrypt(
    { key: pubKey, padding: crypto.constants.RSA_PKCS1_PADDING },
    Buffer.from(String(password), "utf8")
  ).toString("base64");
}

function inputValue(html, key) {
  const target = key.toLowerCase();
  for (const m of String(html || "").matchAll(/<input\b([^>]*)>/gi)) {
    const attrs = m[1];
    if (attribute(attrs, "name").toLowerCase() === target || attribute(attrs, "id").toLowerCase() === target) {
      return attribute(attrs, "value").trim();
    }
  }
  return "";
}

function hasCaptcha(html) {
  if (inputValue(html, "dlsfbxyzm") === "1") return true;
  for (const m of String(html || "").matchAll(/<input\b([^>]*)>/gi)) {
    const attrs = m[1];
    const name = attribute(attrs, "name").toLowerCase();
    const id = attribute(attrs, "id").toLowerCase();
    if ((name === "yzm" || id === "yzm") && attribute(attrs, "type").toLowerCase() !== "hidden") {
      return true;
    }
  }
  return false;
}

function extractTips(html) {
  const m = String(html || "").match(/<p\b[^>]*\bid\s*=\s*['"]?tips['"]?[^>]*>([\s\S]*?)<\/p>/i);
  if (!m) return "";
  return htmlDecode(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function extractTitle(html) {
  const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? htmlDecode(m[1]).replace(/\s+/g, " ").trim() : "";
}

function looksLikeLoginPage(html) {
  return /<input\b[^>]*\btype\s*=\s*['"]?password\b|\blocation(?:\.href)?\s*=\s*['"][^'"]*(?:login_slogin|\/cas\/login)|action\s*=\s*['"][^'"]*login_slogin/i.test(String(html || ""));
}

function readOptions(page, key) {
  for (const sel of String(page || "").matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select\s*>/gi)) {
    if (attribute(sel[1], "id") !== key && attribute(sel[1], "name") !== key) continue;
    let opts = [...sel[2].matchAll(/<option\b([^>]*)>([^<]*)/gi)].map(o => ({
      value: attribute(o[1], "value"),
      label: htmlDecode(o[2].trim()),
      selected: /(?:^|\s)selected(?:\s|=|$)/i.test(o[1])
    }));
    if (key === "xnm" || key === "xqm") opts = opts.filter(o => o.value !== "");
    if (opts.length) return opts;
  }
  for (const input of String(page || "").matchAll(/<input\b([^>]*)>/gi)) {
    const attrs = input[1];
    if (attribute(attrs, "id") !== key && attribute(attrs, "name") !== key) continue;
    const v = attribute(attrs, "value");
    if (v) return [{ value: v, label: v, selected: true }];
  }
  return [];
}

function selectedOption(page, key) {
  const opts = readOptions(page, key);
  const choice = opts.find(o => o.selected) || opts[0];
  if (choice) {
    return { key: choice.value, label: choice.label };
  }
  throw new Error("未识别到教务页面的学年或学期。");
}

function pickOption(opts, wanted) {
  const value = String(wanted ?? "").trim();
  if (!value) return null;
  const hit = opts.find(o => o.value === value);
  return hit ? { key: hit.value, label: hit.label } : null;
}

function defaultTransport(urlStr, opts) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, {
      method: opts.method || "GET",
      headers: opts.headers || {},
      ...(opts.localAddress ? { localAddress: opts.localAddress, family: 4 } : {}),
      timeout: opts.timeout || 18000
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
        resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          buffer: raw,
          text: () => raw.toString("utf8")
        });
      });
    });
    req.on("timeout", () => {
      req.destroy(new NetworkError("连接教务超时，稍后自动重试。", "TIMEOUT"));
    });
    req.on("error", err => {
      if (err instanceof NetworkError) reject(err);
      else reject(new NetworkError(err.message || "教务连接失败", err.code || "NETWORK"));
    });
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

class SchoolClient {
  constructor(store, options = {}) {
    this.store = store;
    this.baseUrl = (options.baseUrl || DEFAULT_BASE).replace(/\/$/, "");
    this.transport = options.transport || ((url, opts) => defaultTransport(url, { ...opts, localAddress: options.localAddress || undefined }));
    this.origin = new URL(this.baseUrl).origin;
    this.host = new URL(this.baseUrl).hostname;
    this.homeUrl = `${this.baseUrl}/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N253508&layout=default`;
    this.queryUrl = `${this.baseUrl}/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N253508`;
    this.bellUrl = `${this.baseUrl}/jwglxt/kbcx/xskbcx_cxRjc.html?gnmkdm=N253508`;
    this.loginPageUrl = `${this.baseUrl}/jwglxt/xtgl/login_slogin.html`;
    this.logoutAccountUrl = `${this.baseUrl}/jwglxt/xtgl/login_logoutAccount.html`;
    this.publicKeyUrl = `${this.baseUrl}/jwglxt/xtgl/login_getPublicKey.html`;
    this.captchaUrl = `${this.baseUrl}/jwglxt/kaptcha`;

    this.cookies = new CookieJar();
    this.savedCredentials = null;
    this.pending = null;
    this.clockKey = "";
    this.previousClock = null;
    this.nextClockLookup = 0;

    this._loadPersisted();
  }

  _loadPersisted() {
    if (!this.store) return;
    const session = this.store.readJson("session.bin");
    if (Array.isArray(session)) this.cookies.importList(session, this.host);
    const creds = this.store.readJson("credentials.bin");
    if (creds && typeof creds.username === "string" && creds.username.trim() && typeof creds.password === "string" && creds.password.length > 0) {
      this.savedCredentials = { username: creds.username.trim(), password: creds.password };
    }
  }

  get hasCredentials() {
    return Boolean(this.savedCredentials && this.savedCredentials.username && this.savedCredentials.password);
  }

  get savedUsername() {
    return this.savedCredentials ? this.savedCredentials.username : "";
  }

  saveCredentials(username, password) {
    const next = { username: String(username || "").trim(), password: String(password || "") };
    if (this.store) this.store.writeJson("credentials.bin", next);
    this.savedCredentials = next;
  }

  persistSession() {
    if (this.store) this.store.writeJson("session.bin", this.cookies.exportList());
  }

  clearPendingLogin() {
    this.pending = null;
  }

  clearAuth() {
    this.savedCredentials = null;
    this.pending = null;
    this.cookies.clear();
    if (this.store) {
      this.store.remove("credentials.bin");
      this.store.remove("session.bin");
    }
  }

  async _send(method, urlStr, { headers = {}, body = null, timeout = 18000 } = {}) {
    const reqHeaders = {
      "User-Agent": CHROME_UA,
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      "Accept-Encoding": "gzip, deflate",
      ...headers
    };
    const cookieHeader = this.cookies.headerFor(urlStr);
    if (cookieHeader) reqHeaders["Cookie"] = cookieHeader;
    if (body !== null && body !== undefined) {
      reqHeaders["Content-Length"] = String(Buffer.byteLength(body));
    }
    const res = await this.transport(urlStr, { method, headers: reqHeaders, body, timeout });
    this.cookies.absorb(res.headers["set-cookie"], urlStr);
    return res;
  }

  async probeIntranet(timeout = 3500) {
    const start = Date.now();
    try {
      const res = await this.transport(this.loginPageUrl, {
        method: "GET",
        headers: { "User-Agent": CHROME_UA, Accept: "text/html,*/*;q=0.8" },
        timeout
      });
      const latencyMs = Math.max(1, Date.now() - start);
      if (res.status >= 200 && res.status < 500) {
        return { ok: true, latencyMs, message: `校园内网已连通（${latencyMs}ms）` };
      }
      return { ok: false, latencyMs, message: `内网教务返回异常状态（HTTP ${res.status}）` };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isTimeout = err && err.code === "TIMEOUT";
      return {
        ok: false,
        latencyMs,
        message: isTimeout ? "连接校园内网超时（请确认已连校园 Wi-Fi）" : "未连接到校园内网（无法访问 172.20.1.12）"
      };
    }
  }

  async refreshCaptcha() {
    const res = await this._send("GET", `${this.captchaUrl}?time=${Date.now()}`, {
      headers: { Referer: this.loginPageUrl, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" }
    });
    if (res.status < 200 || res.status >= 300 || !res.buffer.length) return "";
    const contentType = String(res.headers["content-type"] || "image/jpeg").split(";")[0].trim();
    return `data:${contentType};base64,${res.buffer.toString("base64")}`;
  }

  async relogin() {
    if (!this.hasCredentials) return { status: "rejected", message: "尚未保存账号密码。" };
    this.clearPendingLogin();
    return this.login(this.savedCredentials.username, this.savedCredentials.password, "", false);
  }

  async login(username, password, captcha = "", fetchCaptchaImage = true) {
    const user = String(username || "").trim();
    const pass = String(password || "");
    const code = String(captcha || "").trim();
    if (!user) return { status: "rejected", message: "请输入学号或教工号。" };
    if (!pass) return { status: "rejected", message: "请输入教务系统密码。" };

    let state = this.pending;
    const reusePending = Boolean(state && state.needCaptcha && state.csrf && code);
    if (!reusePending) {
      this.clearPendingLogin();
      this.cookies.clear();
      let currentUrl = this.loginPageUrl;
      let loginRes = null;
      for (let hop = 0; hop < 4; hop++) {
        loginRes = await this._send("GET", currentUrl, {
          headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" }
        });
        if (loginRes.status >= 300 && loginRes.status < 400 && loginRes.headers.location) {
          const next = new URL(loginRes.headers.location, currentUrl).toString();
          if (new URL(next).origin !== this.origin) {
            return { status: "rejected", message: `教务登录页跳转到外部地址（${new URL(next).host}），请确认是否在校园网内。` };
          }
          currentUrl = next;
          continue;
        }
        break;
      }
      if (!loginRes || loginRes.status < 200 || loginRes.status >= 300) {
        return { status: "rejected", message: `无法打开教务登录页（HTTP ${loginRes ? loginRes.status : 0}）。` };
      }
      const html = loginRes.text();
      state = {
        csrf: inputValue(html, "csrftoken"),
        language: inputValue(html, "language") || "zh_CN",
        ydType: inputValue(html, "ydType"),
        encrypt: inputValue(html, "mmsfjm") !== "0",
        needCaptcha: hasCaptcha(html)
      };
      if (state.needCaptcha && !code) {
        this.pending = state;
        const img = fetchCaptchaImage ? await this.refreshCaptcha() : "";
        return { status: "needCaptcha", message: "教务系统要求输入验证码。", captchaImage: img };
      }
    }

    let encodedPassword = pass;
    if (state.encrypt) {
      const pkRes = await this._send("GET", `${this.publicKeyUrl}?time=${Date.now()}`, {
        headers: {
          Referer: this.loginPageUrl,
          "X-Requested-With": "XMLHttpRequest",
          Accept: "application/json, text/javascript, */*; q=0.01"
        }
      });
      if (pkRes.status < 200 || pkRes.status >= 300) {
        throw new Error(`未能从教务系统获取加密公钥（HTTP ${pkRes.status}）。`);
      }
      let pk;
      try { pk = JSON.parse(pkRes.text()); } catch { throw new Error("教务公钥返回格式异常。"); }
      if (!pk || !pk.modulus || !pk.exponent) throw new Error("未能从教务系统获取加密公钥。");
      encodedPassword = encryptPassword(pass, pk.modulus, pk.exponent);
    }

    // Mirror login.js: call login_logoutAccount.html before submitting form.
    try {
      const loBody = new URLSearchParams({ csrfTokenLogout: "" }).toString();
      await this._send("POST", this.logoutAccountUrl, {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          Origin: this.origin,
          Referer: this.loginPageUrl,
          "X-Requested-With": "XMLHttpRequest"
        },
        body: loBody,
        timeout: 6000
      });
    } catch {}

    const params = new URLSearchParams();
    params.append("csrftoken", state.csrf || "");
    params.append("language", state.language || "zh_CN");
    params.append("ydType", state.ydType || "");
    params.append("yhm", user);
    params.append("mm", encodedPassword);
    params.append("mm", encodedPassword);
    if (code) params.append("yzm", code);

    const postUrl = `${this.loginPageUrl}?time=${Date.now()}`;
    let reply = await this._send("POST", postUrl, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: this.origin,
        Referer: this.loginPageUrl,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
      },
      body: params.toString()
    });

    // Follow 302/303 redirects so Shiro/Zhengfang initializes the session (e.g. index_initMenu.html)
    // and so any redirect back to login_slogin.html reveals the true server message instead of guessing.
    const hops = [];
    let finalUrl = postUrl;
    for (let i = 0; i < 6 && reply.status >= 300 && reply.status < 400 && reply.headers.location; i++) {
      const nextUrl = new URL(reply.headers.location, finalUrl).toString();
      hops.push(nextUrl);
      const parsedNext = new URL(nextUrl);
      if (parsedNext.origin !== this.origin) {
        this.clearPendingLogin();
        return { status: "rejected", message: `教务系统跳转到外部认证地址：${parsedNext.host}` };
      }
      finalUrl = nextUrl;
      reply = await this._send("GET", finalUrl, {
        headers: {
          Referer: this.loginPageUrl,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        }
      });
    }

    if (reply.status < 200 || reply.status >= 300) {
      this.clearPendingLogin();
      return { status: "rejected", message: `教务登录返回异常状态（HTTP ${reply.status}）。` };
    }

    const body = reply.text();
    const finalPath = new URL(finalUrl).pathname.toLowerCase();
    const tips = extractTips(body);

    // Explicitly check if we landed on a login page or password-protected form.
    const landedOnLogin = finalPath.includes("login_slogin") || finalPath.includes("/cas/login");
    if (!landedOnLogin && !looksLikeLoginPage(body)) {
      if (finalPath.includes("pwdmgr") || finalPath.includes("mmxg") || finalPath.includes("updatepwd")) {
        this.clearPendingLogin();
        return { status: "rejected", message: "教务系统提示需先修改密码，请在教务页面修改密码后再登录。" };
      }
      this.clearPendingLogin();
      return { status: "ok" };
    }

    if (hasCaptcha(body)) {
      this.pending = {
        csrf: inputValue(body, "csrftoken"),
        language: inputValue(body, "language") || "zh_CN",
        ydType: inputValue(body, "ydType"),
        encrypt: inputValue(body, "mmsfjm") !== "0",
        needCaptcha: true
      };
      const img = fetchCaptchaImage ? await this.refreshCaptcha() : "";
      return { status: "needCaptcha", message: tips || "请输入验证码后重试。", captchaImage: img };
    }

    this.clearPendingLogin();
    if (tips) return { status: "rejected", message: tips };

    // Last-resort check: if server redirected weirdly but cookies actually grant timetable access, verify directly!
    if (hops.length > 0) {
      try {
        await this._timetablePage();
        return { status: "ok" };
      } catch {}
    }

    const title = extractTitle(body);
    const detail = hops.length ? `（跳转路径：${new URL(hops[hops.length - 1]).pathname}）` : (title ? `（页面：${title}）` : "");
    return { status: "rejected", message: `教务系统未接受本次登录${detail}，请确认使用的是教务系统账号密码。` };
  }

  _checkBody(res) {
    if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) {
      throw new SignInRequired();
    }
    if (res.status < 200 || res.status >= 300) {
      throw new NetworkError(`教务返回 HTTP ${res.status}`, "HTTP_" + res.status);
    }
    const text = res.text();
    if (looksLikeLoginPage(text)) throw new SignInRequired();
    return text;
  }

  async _timetablePage() {
    let uri = this.homeUrl;
    for (let i = 0; i < 5; i++) {
      const res = await this._send("GET", uri, {
        headers: { Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" }
      });
      if (res.status < 300 || res.status >= 400) return this._checkBody(res);
      if (!res.headers.location) throw new SignInRequired();
      const next = new URL(res.headers.location, uri);
      if (next.origin !== this.origin || !next.pathname.toLowerCase().startsWith("/jwglxt/kbcx/")) {
        throw new SignInRequired();
      }
      uri = next.toString();
    }
    throw new Error("教务课表页连续跳转，稍后会自动重试。");
  }

  async fetchTimetable(preferred = {}) {
    const html = await this._timetablePage();
    const yearOpts = readOptions(html, "xnm");
    const termOpts = readOptions(html, "xqm");
    const pageYear = selectedOption(html, "xnm");
    const pageTerm = selectedOption(html, "xqm");
    const year = pickOption(yearOpts, preferred?.xnm) || pageYear;
    const term = pickOption(termOpts, preferred?.xqm) || pageTerm;
    const fields = new URLSearchParams({ xnm: year.key, xqm: term.key, kzlx: "ck" });
    for (const key of ["xsdm", "kclbdm", "kclxdm"]) {
      try { fields.set(key, selectedOption(html, key).key); } catch { fields.set(key, ""); }
    }
    const res = await this._send("POST", this.queryUrl, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        Origin: this.origin,
        Referer: this.homeUrl,
        "X-Requested-With": "XMLHttpRequest",
        Accept: "application/json, text/javascript, */*; q=0.01"
      },
      body: fields.toString()
    });
    const body = this._checkBody(res);
    if (body.trimStart().startsWith("<")) {
      throw new Error("个人课表接口返回了网页，未取得课程数据。");
    }
    const result = parseSchedule(body, `${year.label} · ${term.label}`);
    result.Clock.readPage(html);
    await this._completeClock(result, html, year.key, term.key);
    return {
      Saved: result.Saved,
      Term: result.Term,
      TermKey: `${year.key}|${term.key}`,
      TermXnm: year.key,
      TermXqm: term.key,
      TermYearLabel: year.label,
      TermLabel: term.label,
      DefaultTermKey: `${pageYear.key}|${pageTerm.key}`,
      TermOptions: {
        years: yearOpts.map(o => ({ value: o.value, label: o.label })),
        terms: termOpts.map(o => ({ value: o.value, label: o.label }))
      },
      Student: result.Student || null,
      Lessons: result.Lessons,
      Clock: result.Clock.toJSON()
    };
  }

  async _completeClock(result, html, year, term) {
    const campusCounts = new Map();
    for (const l of result.Lessons) {
      if (l.CampusId) campusCounts.set(l.CampusId, (campusCounts.get(l.CampusId) || 0) + 1);
    }
    const campus = [...campusCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    const key = `${year}/${term}/${campus}`;
    if (key === this.clockKey && Date.now() < this.nextClockLookup) {
      result.Clock.fillMissing(this.previousClock);
      return;
    }
    const clock = result.Clock;
    if (!clock.Monday || Object.keys(clock.Bells).length === 0) {
      await this._readCalendarLinks(html, clock);
    }
    if (!clock.Monday) {
      await this._probePortalCalendar(clock);
    }
    const hasDetailedBells = Object.values(clock.Bells).some(b => b && b.Group && b.Part);
    if (!hasDetailedBells || Object.keys(clock.Bells).length === 0) {
      try {
        const params = { xnm: year, xqm: term };
        if (campus) params.xqh_id = campus;
        const body = new URLSearchParams(params).toString();
        const r = await this._send("POST", this.bellUrl, {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            Origin: this.origin,
            Referer: this.homeUrl,
            "X-Requested-With": "XMLHttpRequest"
          },
          body,
          timeout: 3000
        });
        if (r.status >= 200 && r.status < 300) {
          const rows = JSON.parse(r.text());
          if (Array.isArray(rows)) clock.fillMissing(TermClock.fromObject({ jcList: rows }));
        }
      } catch {}
    }
    if (key === this.clockKey) clock.fillMissing(this.previousClock);
    this.clockKey = key;
    this.previousClock = clock.toJSON();
    this.nextClockLookup = Date.now() + (clock.Monday && Object.keys(clock.Bells).length > 0 ? 60 : 5) * 60000;
  }

  async _probePortalCalendar(clock) {
    const endpoints = [
      "/jwglxt/xtgl/index_cxYhxxIndex.html?xt=jw&localeKey=zh_CN",
      "/jwglxt/xtgl/index_initMenu.html",
      "/jwglxt/xtgl/index_cxXl.html"
    ];
    for (const ep of endpoints) {
      if (clock.Monday) break;
      try {
        const res = await this._send("GET", this.origin + ep, {
          headers: { Referer: this.homeUrl, Accept: "text/html,application/json,*/*;q=0.8" },
          timeout: 2500
        });
        if (res.status >= 200 && res.status < 300) {
          const txt = res.text();
          if (txt.trimStart().startsWith("{")) {
            try { clock.fillMissing(TermClock.fromObject(JSON.parse(txt))); } catch {}
          } else {
            clock.readPage(txt);
          }
        }
      } catch {}
    }
  }

  async _readCalendarLinks(html, clock) {
    for (const m of String(html || "").matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      if (!/作息时间|节次时间|教学日历|校历/.test(m[2])) continue;
      const href = attribute(m[1], "href");
      if (!href || href.startsWith("#")) continue;
      let dest;
      try { dest = new URL(href, this.homeUrl); } catch { continue; }
      if (dest.origin !== this.origin) continue;
      try {
        const res = await this._send("GET", dest.toString(), { timeout: 3000 });
        if (res.status >= 200 && res.status < 300) clock.readPage(res.text());
      } catch {}
      if (clock.Monday && Object.keys(clock.Bells).length > 0) break;
    }
  }
}

module.exports = { SchoolClient, SignInRequired, NetworkError, CookieJar, encryptPassword };
