"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { SecureStore } = require("./store.cjs");
const { SchoolClient, SignInRequired } = require("./schoolClient.cjs");
const { createShareKey, createShareToken, buildSharedPayload, publishShared, deleteShared, fetchShared } = require("./shareClient.cjs");
const { findDueReminders, findNextClassSummary, diffTimetables } = require("./notifier.cjs");
const { compareSemver, shouldRunAutoCheck, evaluateUpdateState, fetchLatestUpdate, detectWindowsInstallMode, resolvePortableTarget, buildWindowsReplaceScript } = require("./updater.cjs");

function createFakeSafeStorage() {
  const key = crypto.randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    encryptString(str) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const enc = Buffer.concat([cipher.update(str, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), enc]);
    },
    decryptString(buf) {
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const enc = buf.subarray(28);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
    }
  };
}

function modPow(base, exp, mod) {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

function decryptPkcs1ForTest(privateKey, b64) {
  const jwk = privateKey.export({ format: "jwk" });
  const nBuf = Buffer.from(jwk.n, "base64url");
  const dBuf = Buffer.from(jwk.d, "base64url");
  const n = BigInt("0x" + nBuf.toString("hex"));
  const d = BigInt("0x" + dBuf.toString("hex"));
  const c = BigInt("0x" + Buffer.from(b64, "base64").toString("hex"));
  const m = modPow(c, d, n);
  const em = Buffer.from(m.toString(16).padStart(nBuf.length * 2, "0"), "hex");
  assert.equal(em[0], 0x00, "PKCS#1 v1.5 leading zero");
  assert.equal(em[1], 0x02, "PKCS#1 v1.5 block type 2");
  const sep = em.indexOf(0x00, 2);
  assert.ok(sep >= 10, "PKCS#1 v1.5 padding separator");
  return em.subarray(sep + 1).toString("utf8");
}

function createMockSchool() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 1024 });
  const jwk = publicKey.export({ format: "jwk" });
  // Prepend leading 0x00 byte like Java BigInteger.toByteArray() on 172.20.1.12
  const modulusB64 = Buffer.concat([Buffer.from([0]), Buffer.from(jwk.n, "base64url")]).toString("base64");
  const exponentB64 = Buffer.from(jwk.e, "base64url").toString("base64");

  const state = {
    expectedUser: "20240001",
    expectedPass: "GzPass@2026",
    csrf: "csrf-token-abc,csrftokenabc",
    activeSession: "",
    initializedMenu: false,
    requireCaptcha: false,
    redirectErrorBounce: false,
    fetchCount: 0,
    loginCalls: 0,
    logoutAccountCalls: 0
  };

  function loginHtml(tips = "", showCaptcha = false) {
    return `<html><head><title>教学管理信息服务平台</title></head><body>
      <input type="hidden" name="mmsfjm" id="mmsfjm" value= 1>
      <input type="hidden" name="dlsfbxyzm" id="dlsfbxyzm" value= ${showCaptcha ? 1 : 0}>
      <form action="/jwglxt/xtgl/login_slogin.html" method="post">
        <input type="hidden" id="csrftoken" name="csrftoken" value="${state.csrf}"/>
        <input type="hidden" id="language" name="language" value="zh_CN"/>
        <input type="hidden" name="ydType" id="ydType" value= >
        ${tips ? `<p id="tips"><span class="glyphicon"></span>${tips}</p>` : ""}
        <input type="text" name="yhm" id="yhm">
        <input type="password" name="mm" id="mm">
        ${showCaptcha ? `<input type="text" name="yzm" id="yzm"><img id="yzmPic" src="/jwglxt/kaptcha">` : ""}
      </form></body></html>`;
  }

  function ok(text, headers = {}) {
    const buf = Buffer.from(text, "utf8");
    return { status: 200, headers, buffer: buf, text: () => text };
  }

  function redirect(location, headers = {}) {
    const buf = Buffer.alloc(0);
    return { status: 302, headers: { location, ...headers }, buffer: buf, text: () => "" };
  }

  async function transport(urlStr, opts) {
    const u = new URL(urlStr);
    const p = u.pathname;
    const cookie = opts.headers["Cookie"] || "";
    const hasSession = state.activeSession && cookie.includes(`JSESSIONID=${state.activeSession}`);

    if (p === "/jwglxt/xtgl/login_slogin.html" && opts.method === "GET") {
      if (u.searchParams.get("err") === "bounce") {
        return ok(loginHtml("您的账号已在其他地方登录，请重试。"));
      }
      return ok(loginHtml("", state.requireCaptcha), {
        "set-cookie": ["JSESSIONID=PRELOGIN; Path=/jwglxt; HttpOnly", "route=node71; Path=/"]
      });
    }
    if (p === "/jwglxt/xtgl/login_getPublicKey.html") {
      assert.ok(cookie.includes("route=node71"), "sticky route cookie must be sent on pubkey");
      return ok(JSON.stringify({ modulus: modulusB64, exponent: exponentB64 }));
    }
    if (p === "/jwglxt/xtgl/login_logoutAccount.html") {
      state.logoutAccountCalls++;
      return ok("1");
    }
    if (p === "/jwglxt/kaptcha") {
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
      return { status: 200, headers: { "content-type": "image/png" }, buffer: png, text: () => "" };
    }
    if (p === "/jwglxt/xtgl/login_slogin.html" && opts.method === "POST") {
      state.loginCalls++;
      assert.equal(opts.headers["Origin"], "http://172.20.1.12");
      assert.ok(opts.headers["User-Agent"].includes("Chrome/"));
      const form = new URLSearchParams(opts.body);
      assert.equal(form.get("csrftoken"), state.csrf);
      if (state.redirectErrorBounce) {
        return redirect("/jwglxt/xtgl/login_slogin.html?err=bounce");
      }
      const enc = form.get("mm");
      const pass = decryptPkcs1ForTest(privateKey, enc);
      if (state.requireCaptcha && form.get("yzm") !== "7890") {
        return ok(loginHtml("验证码输入错误！", true));
      }
      if (form.get("yhm") !== state.expectedUser || pass !== state.expectedPass) {
        return ok(loginHtml("用户名或密码不正确，请重新输入！"));
      }
      state.activeSession = "SESS_" + state.loginCalls;
      state.initializedMenu = false;
      return redirect("/jwglxt/xtgl/index_initMenu.html?jsdm=xs", {
        "set-cookie": [`JSESSIONID=${state.activeSession}; Path=/jwglxt; HttpOnly`]
      });
    }
    if (p === "/jwglxt/xtgl/index_initMenu.html") {
      if (!hasSession) return redirect("/jwglxt/xtgl/login_slogin.html");
      state.initializedMenu = true;
      return ok("<html><head><title>教学管理信息服务平台</title></head><body><div id='menu'>主页</div></body></html>");
    }
    if (!hasSession || !state.initializedMenu) {
      return redirect("/jwglxt/xtgl/login_slogin.html");
    }
    if (p === "/jwglxt/xtgl/index_cxYhxxIndex.html") {
      return ok("<div>2026-2027学年 第1学期 第一周：2026-08-31</div>");
    }
    if (p === "/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html") {
      return ok("<select id='xnm'><option value='2025'>2025–2026 学年</option><option selected value='2026'>2026–2027 学年</option></select><select name='xqm'><option value='2'>第二学期</option><option selected value='1'>第一学期</option></select>");
    }
    if (p === "/jwglxt/kbcx/xskbcx_cxRjc.html") {
      return ok(JSON.stringify([
        { jcmc: "1", xsdj: "1", rsdmc: "上午", qssj: "08:00", jssj: "08:40" },
        { jcmc: "2", xsdj: "1", rsdmc: "上午", qssj: "08:45", jssj: "09:25" }
      ]));
    }
    if (p === "/jwglxt/kbcx/xskbcx_cxXsgrkb.html") {
      state.fetchCount++;
      state.lastQuery = Object.fromEntries(new URLSearchParams(opts.body || ""));
      return ok(JSON.stringify({
        xsxx: { XM: "林测试", XH: "20240001", BJMC: "软工2401班", ZYMC: "软件工程" },
        kbList: [
          { xqj: "1", jc: "1-2节", kcmc: "高等数学", cdmc: state.fetchCount === 1 ? "A201" : "B306", zcd: "1-16周", xm: "李老师", xqh_id: "main" },
          { xqj: "4", jc: "6-9节", kcmc: "数据结构实训", cdmc: "实训楼 308", zcd: "1-16周", xm: "王老师", xqh_id: "main" }
        ]
      }));
    }
    return { status: 404, headers: {}, buffer: Buffer.alloc(0), text: () => "" };
  }

  return { state, transport };
}

test("直连 RSA 登录、302 跳转初始化会话、本地加密存储与无感重登", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gz-electron-test-"));
  try {
    const safeStorage = createFakeSafeStorage();
    const store = new SecureStore(dir, safeStorage);
    const { state, transport } = createMockSchool();
    const client = new SchoolClient(store, { transport });

    // 未登录直接拉取应抛出 SignInRequired
    await assert.rejects(() => client.fetchTimetable(), SignInRequired);

    // 302 退回登录页时，应跟随跳转提取服务端真实提示，而非笼统报错
    state.redirectErrorBounce = true;
    const bounceRes = await client.login(state.expectedUser, state.expectedPass);
    assert.equal(bounceRes.status, "rejected");
    assert.match(bounceRes.message, /已在其他地方登录/);
    state.redirectErrorBounce = false;

    // 错密码被拒绝，且不写凭据文件
    const badRes = await client.login(state.expectedUser, "WrongPassword");
    assert.equal(badRes.status, "rejected");
    assert.match(badRes.message, /用户名或密码不正确/);
    assert.equal(fs.existsSync(path.join(dir, "credentials.bin")), false);

    // 正确密码直连登录，自动跟随 302 到 index_initMenu.html 初始化会话
    const okRes = await client.login(state.expectedUser, state.expectedPass);
    assert.equal(okRes.status, "ok");
    assert.equal(state.initializedMenu, true);
    assert.ok(state.logoutAccountCalls >= 1);

    client.saveCredentials(state.expectedUser, state.expectedPass);
    client.persistSession();

    // 验证 credentials.bin 加密存储（磁盘绝不含明文密码）
    const rawCreds = fs.readFileSync(path.join(dir, "credentials.bin"), "utf8");
    assert.equal(rawCreds.includes(state.expectedPass), false);
    assert.equal(rawCreds.includes(state.expectedUser), false);

    // 拉取课表与节次作息
    const snap = await client.fetchTimetable();
    assert.equal(snap.Term, "2026–2027 学年 · 第一学期");
    assert.equal(snap.Student.Name, "林测试");
    assert.equal(snap.Student.ClassName, "软工2401班");
    assert.equal(snap.Lessons.length, 2);
    assert.equal(snap.Lessons[0].Room, "A201");
    assert.equal(snap.Clock.Monday, "2026-08-31");
    assert.equal(snap.Clock.Bells["1"].Start, "08:00");
    assert.equal(snap.Clock.Bells["1"].Group, "1");
    assert.equal(snap.Clock.Bells["1"].Part, "上午");
    assert.equal(snap.Clock.Bells["2"].End, "09:25");
    assert.equal(snap.TermKey, "2026|1");
    assert.equal(snap.DefaultTermKey, "2026|1");
    assert.deepEqual(snap.TermOptions.years.map(o => o.value), ["2025", "2026"]);
    assert.deepEqual(snap.TermOptions.terms.map(o => o.value), ["2", "1"]);

    // 指定学年/学期抓取：请求体使用所选值，返回对应学期标签
    const second = await client.fetchTimetable({ xnm: "2025", xqm: "2" });
    assert.equal(second.Term, "2025–2026 学年 · 第二学期");
    assert.equal(second.TermKey, "2025|2");
    assert.equal(second.TermXnm, "2025");
    assert.equal(second.TermXqm, "2");
    assert.equal(second.DefaultTermKey, "2026|1");
    assert.equal(state.lastQuery.xnm, "2025");
    assert.equal(state.lastQuery.xqm, "2");
    // 教务页面不存在指定学期时回退到页面默认选项
    const fallback = await client.fetchTimetable({ xnm: "1999", xqm: "9" });
    assert.equal(fallback.TermKey, "2026|1");
    assert.equal(fallback.Term, "2026–2027 学年 · 第一学期");

    // 模拟重启应用 & 服务端会话过期 -> 读取本地加密凭据自动重登并获取新教室 B306
    state.activeSession = "EXPIRED";
    const client2 = new SchoolClient(store, { transport });
    assert.equal(client2.hasCredentials, true);
    assert.equal(client2.savedUsername, state.expectedUser);
    await assert.rejects(() => client2.fetchTimetable(), SignInRequired);
    const relog = await client2.relogin();
    assert.equal(relog.status, "ok");
    const snap2 = await client2.fetchTimetable();
    assert.equal(snap2.Lessons[0].Room, "B306");

    // 验证码登录流程
    state.requireCaptcha = true;
    const capNeed = await client2.login(state.expectedUser, state.expectedPass);
    assert.equal(capNeed.status, "needCaptcha");
    assert.ok(capNeed.captchaImage.startsWith("data:image/png;base64,"));
    const capOk = await client2.login(state.expectedUser, state.expectedPass, "7890");
    assert.equal(capOk.status, "ok");

    // 退出登录彻底清除本地凭据与会话
    client2.clearAuth();
    assert.equal(client2.hasCredentials, false);
    assert.equal(fs.existsSync(path.join(dir, "credentials.bin")), false);
    assert.equal(fs.existsSync(path.join(dir, "session.bin")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("内网连通性探测与公网共享课表脱敏发布/订阅/更新/优雅报错", async () => {
  const { transport } = createMockSchool();
  const client = new SchoolClient(null, { transport });
  const probeOk = await client.probeIntranet(2000);
  assert.equal(probeOk.ok, true);

  const offlineClient = new SchoolClient(null, {
    transport: async () => { throw new Error("ECONNREFUSED"); }
  });
  const probeFail = await offlineClient.probeIntranet(2000);
  assert.equal(probeFail.ok, false);
  assert.match(probeFail.message, /未连接到校园内网/);

  // 1) 测试自有域名 https://class.violet27chen.com/xxxxxx（域名未部署时透明回退中转，仍输出统一短链）
  const remote = new Map();
  const mockFallbackRelay = async (urlStr, opts) => {
    const u = new URL(urlStr);
    if (u.hostname === "class.violet27chen.com") {
      throw new Error("ENOTFOUND class.violet27chen.com");
    }
    if (u.pathname === "/update" && opts.method === "POST") {
      const key = u.searchParams.get("key");
      const val = new URLSearchParams(opts.body).get("value") || "";
      if (!val) remote.delete(key);
      else remote.set(key, val);
      const txt = JSON.stringify({ status: 1, data: { key, url: `https://textdb.online/${key}` } });
      return { status: 200, headers: {}, text: () => txt };
    }
    const key = u.pathname.replace(/^\//, "");
    const val = remote.get(key) || "";
    return { status: 200, headers: {}, text: () => val };
  };

  const snap = {
    Saved: "2026-12-04T01:30:00Z",
    Term: "2026–2027 学年 · 第一学期",
    Student: { Name: "林星辰", Id: "20249999", ClassName: "软工2401班", Major: "软件工程" },
    Lessons: [{ Day: "星期五", Period: "1-2节", Name: "操作系统", Room: "明德楼 108", Weeks: "1-16周", Teacher: "周涛" }],
    Clock: { Monday: "2026-08-31", Bells: { "1": { Start: "08:00", End: "08:40", Group: "1", Part: "上午" } } }
  };

  // 脱敏校验：绝不泄露学号或真实姓名（默认隐藏姓名）
  const payload = buildSharedPayload(snap, { hideName: true });
  const rawPayload = JSON.stringify(payload);
  assert.equal(rawPayload.includes("20249999"), false, "Student ID must NEVER be shared");
  assert.equal(rawPayload.includes("林星辰"), false, "Student name hidden when hideName=true");
  assert.equal(payload.sharedBy, "软工2401班同学");

  const key = createShareKey();
  assert.match(key, /^[a-z0-9]{6}$/, "Short code must be 6 chars");
  const pub = await publishShared(key, payload, mockFallbackRelay);
  assert.equal(pub.url, `https://class.violet27chen.com/${key}`);

  // 同班同学免登录从短链接或 6 位短码拉取
  const sub = await fetchShared(pub.url, mockFallbackRelay);
  assert.equal(sub.snapshot.Term, snap.Term);
  assert.equal(sub.snapshot.Student.IsShared, true);
  assert.equal(sub.snapshot.Lessons.length, 1);
  assert.equal(sub.snapshot.Lessons[0].Room, "明德楼 108");

  const subByCode = await fetchShared(key, mockFallbackRelay);
  assert.equal(subByCode.url, `https://class.violet27chen.com/${key}`);

  // 共享者调课更新后推送到同一短链 -> 同学立即拉取到新教室
  snap.Lessons[0].Room = "实训楼 502";
  await publishShared(key, buildSharedPayload(snap, { hideName: true }), mockFallbackRelay);
  const sub2 = await fetchShared(pub.url, mockFallbackRelay);
  assert.equal(sub2.snapshot.Lessons[0].Room, "实训楼 502");

  // 停止共享后同学拉取应给出清晰中文报错
  await deleteShared(key, mockFallbackRelay);
  await assert.rejects(() => fetchShared(pub.url, mockFallbackRelay), /共享链接内容为空/);

  // 2) 测试自有域名 Worker 已部署时的直连路径
  const kv = new Map();
  const mockOwnDomain = async (urlStr, opts) => {
    const u = new URL(urlStr);
    assert.equal(u.hostname, "class.violet27chen.com", "Must hit custom domain directly when deployed");
    if (opts.method === "PUT" && u.pathname.startsWith("/api/share/")) {
      kv.set(u.pathname.slice("/api/share/".length), opts.body);
      return { status: 200, headers: {}, text: () => JSON.stringify({ ok: true }) };
    }
    if (opts.method === "GET") {
      const data = kv.get(u.pathname.replace(/^\//, ""));
      return data ? { status: 200, headers: {}, text: () => data } : { status: 404, headers: {}, text: () => "" };
    }
    return { status: 200, headers: {}, text: () => "{}" };
  };
  const pubOwn = await publishShared(key, buildSharedPayload(snap, { hideName: true }), mockOwnDomain);
  assert.equal(pubOwn.url, `https://class.violet27chen.com/${key}`);
  const subOwn = await fetchShared(pubOwn.url, mockOwnDomain);
  assert.equal(subOwn.snapshot.Lessons[0].Room, "实训楼 502");

  // 无效链接应优雅报错
  await assert.rejects(() => fetchShared("not a url", mockFallbackRelay), /共享链接格式无效/);
});

test("Cloudflare KV Worker 全流程：创建、读取、ETag、令牌鉴权、防敏感字段与删除", async () => {
  const workerMod = await import("../server/worker.js");
  const worker = workerMod.default;

  // 模拟 Cloudflare KV Namespace (getWithMetadata / put / delete) 并统计写入次数
  const kvStore = new Map();
  let kvPutCalls = 0;
  const env = {
    SCHEDULES: {
      async getWithMetadata(k) {
        const entry = kvStore.get(k);
        return entry ? { value: entry.value, metadata: entry.metadata } : { value: null, metadata: null };
      },
      async put(k, value, opts = {}) {
        kvPutCalls++;
        kvStore.set(k, { value, metadata: opts.metadata || null, ttl: opts.expirationTtl || 0 });
      },
      async delete(k) {
        kvStore.delete(k);
      }
    }
  };

  // 将 Worker 包装为 shareClient 的 transport，端到端直连验证
  const workerTransport = async (urlStr, opts = {}) => {
    const req = new Request(urlStr, { method: opts.method || "GET", headers: opts.headers || {}, body: opts.body || undefined });
    const res = await worker.fetch(req, env);
    const txt = await res.text();
    const hdrs = {};
    res.headers.forEach((v, k) => { hdrs[k.toLowerCase()] = v; });
    return { status: res.status, headers: hdrs, text: () => txt };
  };

  // 1. /health 检查
  const health = await worker.fetch(new Request("https://class.violet27chen.com/health"), env);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);

  // 2. 拒绝含敏感字段的数据
  const badRes = await worker.fetch(new Request("https://class.violet27chen.com/api/share/abc123", {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Share-Token": "tok1" },
    body: JSON.stringify({ lessons: [], password: "secret" })
  }), env);
  assert.equal(badRes.status, 400);

  // 3. 通过 shareClient 直连 Worker 创建、更新、读取（含 ETag 304）
  const code = createShareKey();
  const ownerToken = createShareToken();
  const snap = {
    Saved: "2026-12-04T02:00:00Z",
    Term: "2026–2027 学年 · 第一学期",
    Student: { Name: "林星辰", Id: "20240001", ClassName: "软工2401班" },
    Lessons: [{ Day: "星期一", Period: "1-2节", Name: "高等数学", Room: "A101", Weeks: "1-16周", Teacher: "李老师" }],
    Clock: { Monday: "2026-08-31", Bells: {} }
  };
  const pub = await publishShared(code, buildSharedPayload(snap, { hideName: true }), { token: ownerToken, transport: workerTransport });
  assert.equal(pub.url, `https://class.violet27chen.com/${code}`);
  assert.equal(kvPutCalls, 1, "首次发布应执行 1 次 KV 写入");

  // 关键省流验证：重复推送相同课表（哪怕 updatedAt 不同）必须跳过 KV 写入（0 次新增写入）
  for (let i = 0; i < 4; i++) {
    const dupPayload = buildSharedPayload(snap, { hideName: true });
    dupPayload.updatedAt = new Date(Date.now() + (i + 1) * 30000).toISOString();
    const dupRes = await worker.fetch(new Request(`https://class.violet27chen.com/api/share/${code}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "X-Share-Token": ownerToken },
      body: JSON.stringify(dupPayload)
    }), env);
    assert.equal(dupRes.status, 200);
    const dupJson = await dupRes.json();
    assert.equal(dupJson.unchanged, true);
  }
  assert.equal(kvPutCalls, 1, "内容未变化时绝不可重复写入 KV");

  const sub = await fetchShared(pub.url, workerTransport);
  assert.equal(sub.snapshot.Lessons[0].Room, "A101");

  // 验证 ETag 缓存命中返回 304
  const firstGet = await worker.fetch(new Request(pub.url), env);
  const etag = firstGet.headers.get("ETag");
  assert.ok(etag);
  const cachedGet = await worker.fetch(new Request(pub.url, { headers: { "If-None-Match": etag } }), env);
  assert.equal(cachedGet.status, 304);

  // 验证浏览器打开短链（Accept: text/html）返回免装 App 网页直看版，同时 /api/share/:code 仍返回 JSON
  const htmlRes = await worker.fetch(new Request(pub.url, { headers: { Accept: "text/html,application/xhtml+xml" } }), env);
  assert.equal(htmlRes.status, 200);
  assert.match(htmlRes.headers.get("Content-Type") || "", /text\/html/);
  const htmlText = await htmlRes.text();
  assert.match(htmlText, /<title>[^<]*广职课表</);
  assert.match(htmlText, /id="icsBtn"/);
  assert.match(htmlText, /导出 \.ics 日历/);

  // 4. 错误令牌尝试篡改或删除必须返回 403
  await assert.rejects(
    () => publishShared(code, buildSharedPayload(snap, { hideName: true }), { token: "wrong-token", transport: workerTransport }),
    /无权修改/
  );
  const badDel = await worker.fetch(new Request(`https://class.violet27chen.com/api/share/${code}`, {
    method: "DELETE",
    headers: { "X-Share-Token": "wrong-token" }
  }), env);
  assert.equal(badDel.status, 403);

  // 5. 正确令牌更新与删除后返回 404
  snap.Lessons[0].Room = "B308";
  await publishShared(code, buildSharedPayload(snap, { hideName: true }), { token: ownerToken, transport: workerTransport });
  assert.equal(kvPutCalls, 2, "教室发生真实变化时应执行第 2 次 KV 写入");
  const sub2 = await fetchShared(pub.url, workerTransport);
  assert.equal(sub2.snapshot.Lessons[0].Room, "B308");

  await deleteShared(code, { token: ownerToken, transport: workerTransport });
  await assert.rejects(() => fetchShared(pub.url, workerTransport), /不存在或已停止共享/);
});

test("Cloudflare KV 云端头像同步：永久存储、ETag 304、令牌防篡改、去重省写与删除", async () => {
  const workerMod = await import("../server/worker.js");
  const worker = workerMod.default;

  const kvStore = new Map();
  let kvPutCalls = 0;
  const env = {
    SCHEDULES: {
      async getWithMetadata(k) {
        const entry = kvStore.get(k);
        return entry ? { value: entry.value, metadata: entry.metadata } : { value: null, metadata: null };
      },
      async put(k, value, opts = {}) {
        kvPutCalls++;
        kvStore.set(k, { value, metadata: opts.metadata || null, ttl: opts.expirationTtl || 0 });
      },
      async delete(k) {
        kvStore.delete(k);
      }
    }
  };

  const avatarId = crypto.createHash("sha256").update("gz-avatar-id-v1:20240001").digest("hex").slice(0, 32);
  const ownerTok = crypto.createHash("sha256").update("gz-avatar-tok-v1:20240001:陈海富").digest("hex");
  const fakeTok = crypto.createHash("sha256").update("gz-avatar-tok-v1:20240001:冒充者").digest("hex");
  const samplePng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
  const apiUrl = `https://class.violet27chen.com/api/avatar/${avatarId}`;

  // 1. 初始不存在返回 404；非法 ID / 非图片格式被拒绝
  assert.equal((await worker.fetch(new Request(apiUrl), env)).status, 404);
  assert.equal((await worker.fetch(new Request("https://class.violet27chen.com/api/avatar/20240001"), env)).status, 400);
  const badImg = await worker.fetch(new Request(apiUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Avatar-Token": ownerTok },
    body: JSON.stringify({ avatar: "data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=" })
  }), env);
  assert.equal(badImg.status, 400);

  // 2. 合法上传：永久保留（不设 expirationTtl）
  const put1 = await worker.fetch(new Request(apiUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Avatar-Token": ownerTok },
    body: JSON.stringify({ avatar: samplePng })
  }), env);
  assert.equal(put1.status, 200);
  assert.equal(kvPutCalls, 1);
  assert.equal(kvStore.get(`_avatar:${avatarId}`).ttl, 0, "云端头像必须永久保存，不设 TTL");

  // 3. 相同头像重复上传跳过 KV 写入
  const putDup = await worker.fetch(new Request(apiUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Avatar-Token": ownerTok },
    body: JSON.stringify({ avatar: samplePng })
  }), env);
  assert.equal(putDup.status, 200);
  assert.equal((await putDup.json()).unchanged, true);
  assert.equal(kvPutCalls, 1);

  // 4. 新设备登录后拉取与 ETag 304 省流
  const get1 = await worker.fetch(new Request(apiUrl), env);
  assert.equal(get1.status, 200);
  const etag = get1.headers.get("ETag");
  assert.ok(etag);
  assert.equal((await get1.json()).avatar, samplePng);
  const get304 = await worker.fetch(new Request(apiUrl, { headers: { "If-None-Match": etag } }), env);
  assert.equal(get304.status, 304);

  // 5. 错误令牌禁止覆盖或删除
  const hijackedPut = await worker.fetch(new Request(apiUrl, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Avatar-Token": fakeTok },
    body: JSON.stringify({ avatar: samplePng })
  }), env);
  assert.equal(hijackedPut.status, 403);
  const hijackedDel = await worker.fetch(new Request(apiUrl, {
    method: "DELETE",
    headers: { "X-Avatar-Token": fakeTok }
  }), env);
  assert.equal(hijackedDel.status, 403);

  // 6. 正确令牌清除后返回 404
  const delOk = await worker.fetch(new Request(apiUrl, {
    method: "DELETE",
    headers: { "X-Avatar-Token": ownerTok }
  }), env);
  assert.equal(delOk.status, 200);
  assert.equal((await worker.fetch(new Request(apiUrl), env)).status, 404);
});

test("课前 30 分钟提醒引擎：仅在 (0, 30] 分钟窗口内触发一次并支持跨天与周末下一节摘要", () => {
  const snapshot = {
    Term: "2026–2027 学年 · 第一学期",
    Clock: { Monday: "2026-08-31", Bells: {} },
    Lessons: [
      { Day: "星期一", Period: "1-2节", Name: "高等数学", Room: "明德楼 108", Weeks: "1-16周", Teacher: "李老师" },
      { Day: "星期一", Period: "6-7节", Name: "大学物理", Room: "笃行楼 202", Weeks: "2-16周(双)", Teacher: "张老师" },
      { Day: "星期五", Period: "1-2节", Name: "操作系统", Room: "实训楼 308", Weeks: "1-16周", Teacher: "周老师" }
    ]
  };

  // 第 1 周周一 2026-08-31（北京时间 UTC+8）
  // 1) 07:25（距 08:00 还有 35 分钟）-> 不触发，不打扰
  const t35 = Date.parse("2026-08-31T07:25:00+08:00");
  const notified = new Set();
  assert.equal(findDueReminders(snapshot, t35, notified, 30).length, 0);

  // 2) 07:30（距 08:00 正好 30 分钟）-> 触发 1 条通知
  const t30 = Date.parse("2026-08-31T07:30:00+08:00");
  const due1 = findDueReminders(snapshot, t30, notified, 30);
  assert.equal(due1.length, 1);
  assert.equal(due1[0].minutesLeft, 30);
  assert.match(due1[0].title, /30 分钟/);
  assert.match(due1[0].body, /高等数学/);
  assert.match(due1[0].body, /明德楼 108/);

  // 记录去重 key 后，07:45 再次检查不再重复弹窗
  notified.add(due1[0].key);
  const t15 = Date.parse("2026-08-31T07:45:00+08:00");
  assert.equal(findDueReminders(snapshot, t15, notified, 30).length, 0);

  // 3) 08:05（已开课 5 分钟）-> 不触发
  const tAfter = Date.parse("2026-08-31T08:05:00+08:00");
  assert.equal(findDueReminders(snapshot, tAfter, new Set(), 30).length, 0);

  // 4) 第 1 周为单周，13:35 不应触发双周的大学物理
  const tOffWeek = Date.parse("2026-08-31T13:35:00+08:00");
  assert.equal(findDueReminders(snapshot, tOffWeek, new Set(), 30).length, 0);

  // 5) 第 2 周周一 13:35 -> 触发双周大学物理（距 14:00 还有 25 分钟）
  const tEvenWeek = Date.parse("2026-09-07T13:35:00+08:00");
  const due2 = findDueReminders(snapshot, tEvenWeek, new Set(), 30);
  assert.equal(due2.length, 1);
  assert.equal(due2[0].lesson.Name, "大学物理");
  assert.equal(due2[0].minutesLeft, 25);

  // 6) 托盘下一节课摘要：凌晨 01:30 指向今天早八；周五晚 22:30 顺延指向下周一早八
  const dawn = findNextClassSummary(snapshot, Date.parse("2026-08-31T01:30:00+08:00"));
  assert.equal(dawn.label, "今天");
  assert.equal(dawn.start, "08:00");
  assert.equal(dawn.lesson.Name, "高等数学");

  const friNight = findNextClassSummary(snapshot, Date.parse("2026-09-04T22:30:00+08:00"));
  assert.equal(friNight.label, "下周一");
  assert.equal(friNight.lesson.Name, "高等数学");
});

test("调课/换教室差异对比引擎与标准 .ics 日历导出", async () => {
  const prev = {
    Term: "2026-2027 · 第 1 学期",
    Clock: { Monday: "2026-08-31", Bells: {} },
    Lessons: [
      { Day: "星期一", Period: "1-2节", Name: "高等数学", Room: "第一教学楼 101", Weeks: "1-16周", Teacher: "李老师" },
      { Day: "星期三", Period: "3-4节", Name: "数据库原理", Room: "综合实训楼 304", Weeks: "1-16周", Teacher: "韦老师" }
    ]
  };
  const same = JSON.parse(JSON.stringify(prev));
  assert.equal(diffTimetables(prev, same).changed, false);

  const next = {
    Term: "2026-2027 · 第 1 学期",
    Clock: { Monday: "2026-08-31", Bells: {} },
    Lessons: [
      { Day: "星期一", Period: "1-2节", Name: "高等数学", Room: "第二教学楼 208", Weeks: "1-16周", Teacher: "李老师" },
      { Day: "星期四", Period: "6-7节", Name: "数据库原理", Room: "综合实训楼 501", Weeks: "1-16周", Teacher: "韦老师" },
      { Day: "星期五", Period: "1-2节", Name: "期末考试", Room: "第一教学楼 305", Weeks: "16周", Teacher: "", IsExam: true, Note: "带学生证" }
    ]
  };
  const diff = diffTimetables(prev, next);
  assert.equal(diff.changed, true);
  assert.equal(diff.count, 3);
  assert.ok(diff.lines.some(l => l.includes("换教室") && l.includes("第二教学楼 208")));
  assert.ok(diff.lines.some(l => l.includes("调课") && l.includes("数据库原理")));
  assert.ok(diff.lines.some(l => l.includes("新增课程") && l.includes("期末考试")));

  const { buildIcsCalendar } = await import("../ui/icsExport.mjs");
  const { academicCalendar } = await import("../ui/clock.mjs");
  const cal = academicCalendar(next.Term, next.Clock, null);
  const ics = buildIcsCalendar(next.Lessons, cal, { term: next.Term });
  assert.equal(ics.eventCount, 33); // 16 + 16 + 1
  assert.match(ics.content, /BEGIN:VCALENDAR/);
  assert.match(ics.content, /TZID:Asia\/Shanghai/);
  assert.match(ics.content, /TRIGGER:-PT30M/);
  assert.match(ics.content, /SUMMARY:\[考试\] 期末考试/);
  assert.match(ics.content, /带学生证/);
});

test("自动更新防骚扰策略：严格 SemVer 比较、12 小时冷却、忽略指定版本与 Worker 0-KV 代理", async () => {
  // 1. SemVer 三段整数比较（绝不按字典序误判 0.0.10 < 0.0.2，也绝不因 v 前缀误报）
  assert.equal(compareSemver("0.0.10", "0.0.2"), 1);
  assert.equal(compareSemver("v0.0.1", "0.0.1"), 0);
  assert.equal(compareSemver("0.0.1", "0.0.2"), -1);
  assert.equal(compareSemver("1.0.0", "0.9.9"), 1);
  assert.equal(compareSemver("invalid", "0.0.1"), 0);

  // 2. 12 小时自动检查冷却期
  const t0 = Date.parse("2026-12-04T08:00:00Z");
  assert.equal(shouldRunAutoCheck(0, t0), true);
  assert.equal(shouldRunAutoCheck(t0, t0 + 11 * 3600 * 1000 + 59 * 60 * 1000), false);
  assert.equal(shouldRunAutoCheck(t0, t0 + 12 * 3600 * 1000), true);

  // 3. 忽略版本防打扰：当前 v0.0.1，远端 v0.0.2 -> 亮徽标；用户忽略 v0.0.2 -> 隐藏徽标；后续发 v0.0.3 -> 再次亮徽标
  const r02 = { version: "0.0.2", notes: "修复与优化" };
  assert.equal(evaluateUpdateState("0.0.1", { version: "0.0.1" }, "").showBadge, false);
  assert.equal(evaluateUpdateState("0.0.1", r02, "").showBadge, true);
  assert.equal(evaluateUpdateState("0.0.1", r02, "0.0.2").showBadge, false);
  assert.equal(evaluateUpdateState("0.0.1", { version: "0.0.3" }, "0.0.2").showBadge, true);

  // 4. Worker /api/update 端到端验证：0 次 KV 读写
  const workerMod = await import("../server/worker.js");
  const worker = workerMod.default;
  let kvTouches = 0;
  const env = {
    SCHEDULES: {
      async get() { kvTouches++; return null; },
      async getWithMetadata() { kvTouches++; return { value: null, metadata: null }; },
      async put() { kvTouches++; }
    }
  };
  const origFetch = globalThis.fetch;
  let cnbReady = true;
  globalThis.fetch = async (urlStr, opts = {}) => {
    const u = String(urlStr);
    if (u.startsWith("https://cnb.cool/comfyui27/gz-class/-/releases/download/")) {
      assert.equal(opts.method, "HEAD");
      return new Response(null, { status: cnbReady ? 302 : 404 });
    }
    if (u.startsWith("https://github.com/violet27chen/gz-class/releases/download/")) {
      return new Response("MZfake-exe", { status: 200, headers: { "Content-Length": "10" } });
    }
    assert.match(u, /api\.github\.com\/repos\/violet27chen\/gz-class\/releases\/latest/);
    return new Response(JSON.stringify({
      tag_name: "v0.0.2",
      name: "v0.0.2",
      published_at: "2026-12-05T00:00:00Z",
      body: "功能更新",
      html_url: "https://github.com/violet27chen/gz-class/releases/tag/v0.0.2",
      assets: [
        { name: "guangzhi-schedule-v0.0.2-android.apk", size: 512000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/app.apk" },
        { name: "guangzhi-schedule-v0.0.2-win-x64-setup.exe", size: 112000000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/setup.exe" },
        { name: "guangzhi-schedule-v0.0.2-win-x64.msi", size: 118000000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/setup.msi" },
        { name: "guangzhi-schedule-v0.0.2-win-x64-portable.exe", size: 110000000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/portable.exe" },
        { name: "guangzhi-schedule-v0.0.2-mac-arm64.dmg", size: 105000000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/mac-arm64.dmg" },
        { name: "guangzhi-schedule-v0.0.2-mac-x64.dmg", size: 108000000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/mac-x64.dmg" },
        { name: "guangzhi-schedule-v0.0.2-linux-x64.deb", size: 95000000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/linux-x64.deb" },
        { name: "guangzhi-schedule-v0.0.2-linux-x64.rpm", size: 96000000, browser_download_url: "https://github.com/violet27chen/gz-class/releases/download/v0.0.2/linux-x64.rpm" }
      ]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const res = await worker.fetch(new Request("https://class.violet27chen.com/api/update"), env);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.version, "0.0.2");
    assert.match(data.android.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/android/);
    assert.match(data.windows.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/windows\?v=/);
    assert.match(data.windows.cnbUrl, /^https:\/\/cnb\.cool\/comfyui27\/gz-class\/-\/releases\/download\/v0\.0\.2\//);
    assert.match(data.windows.directUrl, /portable\.exe$/);
    assert.match(data.windowsSetup.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/windows-setup\?v=/);
    assert.match(data.windowsSetup.directUrl, /setup\.exe$/);
    assert.match(data.windowsMsi.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/windows-msi\?v=/);
    assert.match(data.windowsMsi.directUrl, /setup\.msi$/);
    assert.match(data.macArm64.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/mac-arm64\?v=/);
    assert.match(data.macX64.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/mac-x64\?v=/);
    assert.match(data.linuxDeb.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/linux-deb\?v=/);
    assert.match(data.linuxRpm.url, /^https:\/\/class\.violet27chen\.com\/api\/download\/linux-rpm\?v=/);
    assert.equal(kvTouches, 0, "/api/update 必须 0 次触碰 KV 存储");

    // 验证 CNB 国内直链就绪时 302 跳转直连腾讯云加速，不可用时无缝回退 GitHub 转发
    cnbReady = true;
    const dlCnb = await worker.fetch(new Request("https://class.violet27chen.com/api/download/windows"), env);
    assert.equal(dlCnb.status, 302);
    assert.equal(dlCnb.headers.get("X-Download-Mirror"), "cnb");
    assert.match(dlCnb.headers.get("Location") || "", /^https:\/\/cnb\.cool\/comfyui27\/gz-class\/-\/releases\/download\/v0\.0\.2\//);

    cnbReady = false;
    const dlGh = await worker.fetch(new Request("https://class.violet27chen.com/api/download/windows"), env);
    assert.equal(dlGh.status, 200);
    assert.equal(await dlGh.text(), "MZfake-exe");

    // 5. Windows 安装模式判定、便携版目标解析与自动替换脚本校验（绝不误覆盖开发态 electron.exe）
    assert.equal(detectWindowsInstallMode("C:\\repo\\node_modules\\electron\\dist\\electron.exe", {}), "dev");
    assert.equal(detectWindowsInstallMode("C:\\tmp\\app.exe", { PORTABLE_EXECUTABLE_FILE: "D:\\Tools\\广职课表.exe" }), "portable");
    assert.equal(detectWindowsInstallMode("C:\\Users\\demo\\AppData\\Local\\Programs\\guangzhi-schedule\\广职课表.exe", {}), "nsis");
    assert.equal(resolvePortableTarget("C:\\repo\\node_modules\\electron\\dist\\electron.exe", {}), null);
    assert.equal(resolvePortableTarget("C:\\tmp\\app.exe", { PORTABLE_EXECUTABLE_FILE: "D:\\Tools\\广职课表.exe" }), "D:\\Tools\\广职课表.exe");
    const ps1 = buildWindowsReplaceScript({ pid: 12345, targetExe: "D:\\Tools\\广职课表.exe", stagedExe: "C:\\Temp\\new.exe" });
    assert.match(ps1, /\$targetPid = 12345/);
    assert.match(ps1, /Move-Item -LiteralPath \$staged -Destination \$target -Force/);
    assert.match(ps1, /Start-Process -FilePath \$target/);

    // 6. 双源并行竞速：当 Cloudflare Worker 超时或不可达时，由国内 CNB 源直出版本与更新说明
    const mockRaceFetch = async (url) => {
      const u = String(url);
      if (u.includes("class.violet27chen.com/api/update")) {
        throw new Error("ETIMEDOUT");
      }
      if (u.endsWith("/-/releases/latest")) {
        return new Response("", { status: 307, headers: { Location: "/comfyui27/gz-class/-/releases/tag/v0.0.4" } });
      }
      if (u.endsWith("/SHA256SUMS.txt")) {
        return new Response([
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  guangzhi-schedule-v0.0.4-win-x64-setup.exe",
          "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  guangzhi-schedule-v0.0.4-win-x64-portable.exe",
          "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc  guangzhi-schedule-v0.0.4-android.apk"
        ].join("\n"), { status: 200 });
      }
      if (u.endsWith("/CHANGELOG.md")) {
        return new Response("# 更新日志\n\n## v0.0.4\n\n- 新增 14 套元素主题与双源极速更新\n\n## v0.0.3\n\n旧版本内容\n", { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };
    const raced = await fetchLatestUpdate({ fetchImpl: mockRaceFetch, timeoutMs: 4000 });
    assert.equal(raced.ok, true);
    assert.equal(raced.source, "cnb");
    assert.equal(raced.version, "0.0.4");
    assert.match(raced.notes, /新增 14 套元素主题与双源极速更新/);
    assert.doesNotMatch(raced.notes, /旧版本内容/);
    assert.match(raced.windowsSetup.url, /^https:\/\/cnb\.cool\/comfyui27\/gz-class\/-\/releases\/download\/v0\.0\.4\/guangzhi-schedule-v0\.0\.4-win-x64-setup\.exe$/);
    assert.match(raced.android.url, /^https:\/\/cnb\.cool\/comfyui27\/gz-class\/-\/releases\/download\/v0\.0\.4\/guangzhi-schedule-v0\.0\.4-android\.apk$/);

    // 7. 验证默认 CNB 负载包含 fnos .fpk 并由 evaluateUpdateState 透传
    const fnosMeta = await fetchLatestUpdate({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.includes("class.violet27chen.com/api/update")) throw new Error("offline");
        if (u.endsWith("/-/releases/latest")) return new Response("", { status: 307, headers: { Location: "/comfyui27/gz-class/-/releases/tag/v0.0.10" } });
        if (u.endsWith("/SHA256SUMS.txt")) return new Response("dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd  guangzhi-schedule-v0.0.10-fnos-all.fpk\n", { status: 200 });
        return new Response("", { status: 404 });
      },
      timeoutMs: 4000
    });
    assert.match(fnosMeta.fnos?.url || "", /guangzhi-schedule-v0\.0\.10-fnos-all\.fpk$/);
    const fnosEv = evaluateUpdateState("0.0.9", fnosMeta, "");
    assert.equal(fnosEv.hasUpdate, true);
    assert.equal(fnosEv.fnos?.name, "guangzhi-schedule-v0.0.10-fnos-all.fpk");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Cloudflare Worker AI Agent：状态查询、无 Key 内置课表/空课/导航兜底与大模型多轮工具调用", async () => {
  const workerMod = await import("../server/worker.js");
  const worker = workerMod.default;
  const sampleCtx = {
    now: { date: "2026-12-07", time: "07:30", day: 0, week: 15 },
    term: "2026–2027 学年 · 第一学期",
    student: { className: "26大数据技术4班" },
    bells: {
      1: { Start: "08:00", End: "08:40" },
      2: { Start: "08:45", End: "09:25" },
      6: { Start: "14:00", End: "14:40" },
      7: { Start: "14:45", End: "15:25" }
    },
    lessons: [
      { Name: "思政课4", Day: "星期一", Period: "1-2节", Room: "2-3T", Floor: "5楼阶梯", Weeks: "1-16周", Teacher: "王老师" },
      { Name: "程序设计基础", Day: "星期一", Period: "6-7节", Room: "产教融合楼813", Weeks: "1-16周", Teacher: "李老师" }
    ]
  };

  // 1. /api/ai/status 未配 Key 时返回 builtin 模式
  const st0 = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/status"), {});
  assert.equal(st0.status, 200);
  const st0Json = await st0.json();
  assert.equal(st0Json.ok, true);
  assert.equal(st0Json.configured, false);

  // 2. 无 AI_API_KEY 内置课表 Agent 兜底：查今天课程 + 查空课 + 导航
  const rSchedule = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "今天有什么课？" }], context: sampleCtx })
  }), {});
  assert.equal(rSchedule.status, 200);
  const jSchedule = await rSchedule.json();
  assert.equal(jSchedule.ok, true);
  assert.equal(jSchedule.mode, "builtin");
  assert.match(jSchedule.reply, /思政课4/);
  assert.match(jSchedule.reply, /程序设计基础/);

  const rFree = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "今天有哪些空课？" }], context: sampleCtx })
  }), {});
  const jFree = await rFree.json();
  assert.equal(jFree.ok, true);
  assert.match(jFree.reply, /3-4节/);
  assert.doesNotMatch(jFree.reply, /1-2节/);

  const rNav = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "导航去下节课" }], context: sampleCtx })
  }), {});
  const jNav = await rNav.json();
  assert.equal(jNav.ok, true);
  assert.equal(jNav.actions[0]?.type, "navigate");
  assert.equal(jNav.actions[0]?.room, "2-3T");

  // 2.5 验证共同空课查询（既支持已导入的 compareFriend，也支持直接在对话里贴共享短链读 KV）
  const ctxWithFriend = {
    ...sampleCtx,
    compareFriend: {
      name: "室友小王",
      lessons: [
        { Name: "大学英语", Day: "星期一", Period: "3-4节", Room: "1-202", Weeks: "1-16周" }
      ]
    }
  };
  const rCommon = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "我和室友今天什么时候有共同空课？" }], context: ctxWithFriend })
  }), {});
  const jCommon = await rCommon.json();
  assert.equal(jCommon.ok, true);
  assert.match(jCommon.reply, /室友小王/);
  assert.match(jCommon.reply, /8-9节/);
  assert.doesNotMatch(jCommon.reply, /1-2节/);
  assert.doesNotMatch(jCommon.reply, /3-4节/);
  assert.equal(jCommon.actions[0]?.type, "open_compare");

  // 2.6 验证无需发链接，直接发“舍友/名字”即可按昵称自动识别对应好友找共同空课
  const ctxMultiFriends = {
    ...sampleCtx,
    compareFriends: [
      {
        name: "舍友小王",
        nickname: "舍友",
        lessons: [{ Name: "大学英语", Day: "星期一", Period: "3-4节", Room: "1-202", Weeks: "1-16周" }]
      },
      {
        name: "小红",
        nickname: "小红",
        lessons: [{ Name: "高数", Day: "星期一", Period: "8-9节", Room: "2-101", Weeks: "1-16周" }]
      }
    ]
  };
  const rByName = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "我和小红今天哪节有空" }], context: ctxMultiFriends })
  }), {});
  const jByName = await rByName.json();
  assert.equal(jByName.ok, true);
  assert.match(jByName.reply, /小红/);
  assert.match(jByName.reply, /3-4节/);
  assert.doesNotMatch(jByName.reply, /8-9节/);

  // 2.7 验证晚上 20:15 询问「今天还有什么课」时绝不返回已结束的早课/下午课
  const eveningCtx = {
    ...sampleCtx,
    now: { date: "2026-06-15", time: "20:15", day: 0, week: 15 }
  };
  const rEvening = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "今天还有什么课？" }], context: eveningCtx })
  }), {});
  const jEvening = await rEvening.json();
  assert.equal(jEvening.ok, true);
  assert.match(jEvening.reply, /没有剩余课程/);
  assert.doesNotMatch(jEvening.reply, /思政课4/);
  assert.doesNotMatch(jEvening.reply, /Python 数据分析/);

  // 3. 配置 AI_API_KEY 后：验证 OpenAI 兼容多轮 Tool Calling（查课表 + 导航 + 加考试）
  const origFetch = globalThis.fetch;
  let llmRound = 0;
  globalThis.fetch = async (urlStr, opts = {}) => {
    assert.match(String(urlStr), /\/chat\/completions$/);
    const reqBody = JSON.parse(opts.body);
    llmRound++;
    if (llmRound === 1) {
      assert.ok(Array.isArray(reqBody.tools) && reqBody.tools.length >= 6);
      return new Response(JSON.stringify({
        choices: [{
          message: {
            role: "assistant",
            content: "",
            tool_calls: [
              { id: "c1", type: "function", function: { name: "query_schedule", arguments: JSON.stringify({ day: "today", week: "current" }) } },
              { id: "c2", type: "function", function: { name: "open_campus_navigation", arguments: JSON.stringify({ room: "2-3T", label: "导航去 2-3T" }) } },
              { id: "c3", type: "function", function: { name: "add_schedule_item", arguments: JSON.stringify({ name: "高数期末考", day: 5, period: "10-11节", weeks: "15周", room: "产教融合楼813", isExam: true }) } }
            ]
          }
        }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const toolMsgs = reqBody.messages.filter((m) => m.role === "tool");
    assert.equal(toolMsgs.length, 3);
    assert.match(toolMsgs[0].content, /思政课4/);
    return new Response(JSON.stringify({
      choices: [{
        message: { role: "assistant", content: "今天上午 1-2 节有**思政课4**（2-3T），已为你准备好导航并添加了周五晚上的高数期末考。" }
      }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const rLlm = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "查今天课表，帮我导航去第一节课并加周五晚上高数期末考" }], context: sampleCtx })
    }), { AI_API_KEY: "sk-test-demo", AI_BASE_URL: "https://mock.llm/v1", AI_MODEL: "deepseek-chat" });
    assert.equal(rLlm.status, 200);
    const jLlm = await rLlm.json();
    assert.equal(jLlm.ok, true);
    assert.equal(jLlm.mode, "llm");
    assert.equal(llmRound, 2);
    assert.equal(jLlm.actions.length, 2);
    assert.equal(jLlm.actions[0].type, "navigate");
    assert.equal(jLlm.actions[1].type, "add_custom");
    assert.equal(jLlm.actions[1].item.IsExam, true);
    assert.equal(jLlm.actions[1].item.Day, "星期五");
    assert.ok(jLlm.toolsUsed.includes("已查课表"));

    // 3.5 验证按具体日期 date + 粗略休息时段（中午休息）添加日程：自动算准单周与星期、不编造老师
    let breakRound = 0;
    globalThis.fetch = async () => {
      breakRound++;
      if (breakRound === 1) {
        return new Response(JSON.stringify({
          choices: [{
            message: {
              role: "assistant",
              content: "",
              tool_calls: [
                { id: "b1", type: "function", function: { name: "add_schedule_item", arguments: JSON.stringify({ name: "班会", date: "2026-06-16", period: "中午休息", teacher: "未知" }) } }
              ]
            }
          }]
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        choices: [{ message: { role: "assistant", content: "已添加班会到第 15 周周二中午休息。" } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const rBrk = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "把明天中午开班会加到课表" }], context: sampleCtx })
    }), { AI_API_KEY: "sk-test-demo", AI_BASE_URL: "https://mock.llm/v1", AI_MODEL: "deepseek-chat" });
    const jBrk = await rBrk.json();
    const added = jBrk.actions.find((a) => a.type === "add_custom")?.item;
    assert.ok(added);
    assert.equal(added.Day, "星期二");
    assert.equal(added.Weeks, "15周");
    assert.equal(added.Period, "中午休息");
    assert.equal(added.Starts, "12:00");
    assert.equal(added.Ends, "12:40");
    assert.equal(added.Teacher, "");

    // 4. 验证 stream: true 的 SSE 流式输出（含跨分片 tool_calls 拼接 + 逐 token 透传）
    let sseRound = 0;
    globalThis.fetch = async (urlStr, opts = {}) => {
      const reqBody = JSON.parse(opts.body);
      assert.equal(reqBody.stream, true);
      sseRound++;
      const enc = new TextEncoder();
      if (sseRound === 1) {
        const chunks = [
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "tc_s1", type: "function", function: { name: "query_sch", arguments: '{"day":' } }] } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "edule", arguments: '"today","week":"current"}' } }] } }] })}\n\n`,
          "data: [DONE]\n\n"
        ];
        return new Response(new ReadableStream({
          start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); }
        }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
      }
      const chunks = [
        `data: ${JSON.stringify({ choices: [{ delta: { content: "今天上午有" } }] })}\n\n`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: "**思政课4**" } }] })}\n\n`,
        "data: [DONE]\n\n"
      ];
      return new Response(new ReadableStream({
        start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); }
      }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    };

    const rSse = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "流式查今天课表" }], context: sampleCtx, stream: true })
    }), { AI_API_KEY: "sk-test-demo", AI_BASE_URL: "https://mock.llm/v1", AI_MODEL: "deepseek-chat" });
    assert.equal(rSse.status, 200);
    assert.match(rSse.headers.get("Content-Type") || "", /text\/event-stream/);
    const sseBody = await rSse.text();
    const events = sseBody.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5).trim()));
    const deltas = events.filter((e) => e.type === "delta").map((e) => e.text).join("");
    const doneEv = events.find((e) => e.type === "done");
    assert.equal(sseRound, 2);
    assert.equal(deltas, "今天上午有**思政课4**");
    assert.ok(doneEv && doneEv.toolsUsed.includes("已查课表"));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("学习通客户端：AES 凭据加密、课程列表解析、章节任务点进度、课堂/作业任务排序与课程资料解析", async () => {
  const { encryptAes, parseCourseListPayload, parseChapterTree, parseActiveTasks, parseMaterials, parseMaterialsHtml, parseTaskHtml, extractGroupsFromPayload } = require("./chaoxingClient.cjs");
  assert.ok(encryptAes("13800138000").length > 10);

  const courses = parseCourseListPayload({
    result: 1,
    channelList: [
      {
        cpi: "998811",
        content: {
          id: "223344",
          course: {
            data: [{ id: "112233", name: "程序设计基础", teacherfactor: "玄扬", imageurl: "" }]
          }
        }
      }
    ]
  });
  assert.equal(courses.length, 1);
  assert.equal(courses[0].courseId, "112233");
  assert.equal(courses[0].classId, "223344");
  assert.equal(courses[0].cpi, "998811");

  const { chapters, summary } = parseChapterTree(
    {
      data: [{
        course: {
          data: [{
            knowledge: {
              data: [
                { id: "1", parentnodeid: "0", name: "第一章 概述", label: "1", layer: 1, indexOrder: 1 },
                { id: "2", parentnodeid: "1", name: "1.1 环境搭建", label: "1.1", layer: 2, indexOrder: 1 },
                { id: "3", parentnodeid: "1", name: "1.2 变量与类型", label: "1.2", layer: 2, indexOrder: 2 }
              ]
            }
          }]
        }
      }]
    },
    {
      "2": { totalcount: 2, unfinishcount: 0 },
      "3": { totalcount: 2, unfinishcount: 1 }
    }
  );
  assert.equal(chapters.length, 3);
  assert.equal(summary.totalJobs, 4);
  assert.equal(summary.finishedJobs, 3);
  assert.equal(summary.percent, 75);
  assert.equal(summary.completedChapters, 1);

  const tasks = parseActiveTasks(
    {
      data: {
        activeList: [
          { id: 10, nameOne: "已结束签到", activeType: 2, status: 2, startTime: 1700000000000 },
          { id: 11, nameOne: "第15周随堂签到", activeType: 2, status: 1, startTime: 1700005000000 }
        ]
      }
    },
    {
      data: {
        list: [
          { id: 20, title: "实验三作业", statusName: "未交", endTime: "12/10 23:59" }
        ]
      }
    }
  );
  assert.equal(tasks.length, 3);
  assert.equal(tasks[0].status, "active");
  assert.equal(tasks[2].status, "done");

  const mats = parseMaterials({
    data: [
      { id: "f1", name: "第1章课件.pptx", suffix: "pptx", size: 2048000, downloadUrl: "https://pan-yz.chaoxing.com/file/1" },
      { id: "d1", name: "实验指导书", type: 0 }
    ]
  });
  assert.equal(mats.length, 2);
  assert.equal(mats[0].ext, "PPTX");
  assert.equal(mats[0].sizeText, "2.0MB");
  assert.equal(mats[0].url, "https://pan-yz.chaoxing.com/file/1");
  assert.equal(mats[1].isFolder, true);
  assert.equal(mats[1].ext, "FOLDER");

  const htmlMats = parseMaterialsHtml(
    `<ul class="file-list">
      <li class="dataBody_name_stu"><dl><dt onclick="toOpen('%E4%B8%93%E9%A2%98%E4%B8%83%EF%BC%9A%E5%8F%91%E5%B1%95%E4%B9%8B%E7%BE%8E','afolder',1386462116,'','','',2,1,'159890704','2b49e94291b3765fcff84303192dfdf1','','0','',1)"><a href="javascript:" title="专题七：发展之美">专题七：发展之美</a></dt></dl></li>
      <li dataid="8802" objectid="abcdef1234567890"><a title="Java实验指导书.docx">Java实验指导书.docx</a><span>1.8 MB</span><span>2026-09-03 10:20</span></li>
    </ul>`,
    { courseId: "112233", classId: "223344", cpi: "998811" }
  );
  assert.equal(htmlMats.length, 2);
  assert.equal(htmlMats[0].isFolder, true);
  assert.equal(htmlMats[0].dataId, "1386462116");
  assert.equal(htmlMats[0].enc, "2b49e94291b3765fcff84303192dfdf1");
  assert.equal(htmlMats[0].sizeText, "");
  assert.equal(htmlMats[0].name, "专题七：发展之美");
  assert.equal(htmlMats[1].ext, "DOCX");
  assert.equal(htmlMats[1].sizeText, "1.8MB");
  assert.match(htmlMats[1].url, /downloadData\?dataId=8802/);

  const td = parseTaskHtml(`<div class="mark_name"><h3>实验三：Java 面向对象</h3><p>请提交实验报告，不少于 800 字。</p><span objectid="f123456789abcdef" name="实验三模板.docx"></span></div>`);
  assert.ok(td.content.includes("Java 面向对象"));
  assert.ok(td.content.includes("不少于 800 字"));
  assert.equal(td.attachments.length, 1);
  assert.equal(td.attachments[0].name, "实验三模板.docx");
  assert.equal(td.attachments[0].ext, "DOCX");

  const groups = extractGroupsFromPayload({
    data: {
      groupList: [
        {
          groupName: "第一组",
          statusName: "已提交",
          score: 95,
          memberList: [
            { name: "张三", isLeader: 1 },
            { name: "李四", isLeader: 0 },
            { name: "王五", isLeader: 0 }
          ]
        }
      ]
    }
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, "第一组");
  assert.equal(groups[0].leader, "张三");
  assert.deepEqual(groups[0].members, ["张三", "李四", "王五"]);
  assert.equal(groups[0].score, "95");
});

test("AI 服务端托管模式：大模型自主判断混合调用服务端与客户端工具并多轮回传", async () => {
  const { handleAiChat } = await import("../server/lib/ai.js");
  const origFetch = global.fetch;
  let upstreamCalls = 0;
  let capturedToolNames = [];

  const makeSseResponse = (chunks) => {
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (const c of chunks) {
          controller.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`));
        }
        controller.enqueue(enc.encode("data: [DONE]\n\n"));
        controller.close();
      }
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" }
    });
  };

  global.fetch = async (url, init) => {
    upstreamCalls++;
    const body = JSON.parse(init.body);
    if (upstreamCalls === 1) {
      capturedToolNames = (body.tools || []).map((t) => t.function?.name);
      return makeSseResponse([
        {
          choices: [{
            delta: {
              tool_calls: [
                { index: 0, id: "call_srv_1", type: "function", function: { name: "query_schedule", arguments: "{\"day\":\"today\"}" } },
                { index: 1, id: "call_cli_1", type: "function", function: { name: "get_chaoxing_course_detail", arguments: "{\"courseName\":\"思政课4\"}" } }
              ]
            }
          }]
        }
      ]);
    }
    // Round 2: verify both server tool result and client tool result are in messages
    const toolMsgs = body.messages.filter((m) => m.role === "tool");
    assert.equal(toolMsgs.length, 2);
    assert.ok(toolMsgs.some((m) => m.tool_call_id === "call_srv_1"));
    assert.ok(toolMsgs.some((m) => m.tool_call_id === "call_cli_1" && m.content.includes("专题四")));
    return makeSseResponse([
      { choices: [{ delta: { content: "今天对应" } }] },
      { choices: [{ delta: { content: "专题四：向海图强" } }] }
    ]);
  };

  try {
    const env = { AI_API_KEY: "test-key", AI_BASE_URL: "https://mock.llm/v1", AI_MODEL: "mock-model" };
    const ctx = {
      now: { date: "2026-12-07", time: "10:00", day: 0, week: 15 },
      lessons: [{ Day: "星期一", Period: "1-2节", Name: "思政课4", Room: "2-3T", Weeks: "1-16周", Teacher: "刘洋" }],
      chaoxing: { loggedIn: true, courses: [{ name: "思政课4", teacher: "刘洋" }] }
    };

    const req1 = new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "帮我找今天的素材研讨包" }],
        context: ctx,
        stream: true,
        clientTools: true
      })
    });
    const res1 = await handleAiChat(req1, env);
    assert.equal(res1.status, 200);
    const sse1 = await res1.text();
    const events1 = sse1
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => JSON.parse(l.slice(5).trim()));

    assert.ok(capturedToolNames.includes("get_chaoxing_course_detail"));
    assert.ok(capturedToolNames.includes("list_chaoxing_folder"));
    assert.ok(capturedToolNames.includes("generate_or_edit_docx"));

    const handoff = events1.find((e) => e.type === "client_tools");
    assert.ok(handoff, "Expected client_tools handoff event");
    assert.equal(handoff.serverResults.length, 1);
    assert.equal(handoff.serverResults[0].tool_call_id, "call_srv_1");
    assert.equal(handoff.clientCalls.length, 1);
    assert.equal(handoff.clientCalls[0].name, "get_chaoxing_course_detail");

    // Round 2: send client tool result back
    const req2 = new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "user", content: "帮我找今天的素材研讨包" },
          handoff.assistantMessage,
          ...handoff.serverResults,
          { role: "tool", tool_call_id: "call_cli_1", content: JSON.stringify({ ok: true, tasks: [{ title: "专题四 向海图强", time: "12/7 09:15" }] }) }
        ],
        context: ctx,
        stream: true,
        clientTools: true
      })
    });
    const res2 = await handleAiChat(req2, env);
    assert.equal(res2.status, 200);
    const sse2 = await res2.text();
    const events2 = sse2
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => JSON.parse(l.slice(5).trim()));
    const text = events2.filter((e) => e.type === "delta").map((e) => e.text).join("");
    assert.equal(text, "今天对应专题四：向海图强");
    assert.ok(events2.some((e) => e.type === "done"));
  } finally {
    global.fetch = origFetch;
  }
});

test("AI 流式防卡死：先输出一段文本再深度思考并调用工具 + [DONE] 长连接不关闭仍立即续跑", async () => {
  const { handleAiChat } = await import("../server/lib/ai.js");
  const origFetch = global.fetch;
  let calls = 0;

  // 故意不调用 controller.close()，模拟上游网关发完 [DONE] 后保持 keep-alive 长连接不关
  const makeKeepAliveSse = (chunks) => {
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (const c of chunks) {
          controller.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`));
        }
        controller.enqueue(enc.encode("data: [DONE]\n\n"));
        // 故意不 close！如果未在 [DONE] 处立即 break + cancel，就会永久卡死
      }
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" }
    });
  };

  global.fetch = async (url, init) => {
    calls++;
    const body = JSON.parse(init.body);
    if (calls === 1) {
      return makeKeepAliveSse([
        { choices: [{ delta: { content: "好的，我先帮你查一下。" } }] },
        { choices: [{ delta: { reasoning_content: "用户问今天有什么课，我需要调用 query_schedule。" } }] },
        { choices: [{ delta: { tool_calls: [{ id: "call_k1", type: "function", function: { name: "query_schedule", arguments: "{\"day\":" } }] } }] },
        { choices: [{ delta: { tool_calls: [{ function: { arguments: "\"today\"}" } }] } }] }
      ]);
    }
    const aMsg = body.messages.find((m) => m.role === "assistant" && Array.isArray(m.tool_calls));
    assert.ok(aMsg, "Round 2 should include assistant tool_calls message");
    assert.ok(aMsg.reasoning_content.includes("query_schedule"), "reasoning_content should be preserved");
    assert.equal(aMsg.tool_calls[0].function.arguments, "{\"day\":\"today\"}");
    return makeKeepAliveSse([
      { choices: [{ delta: { content: "今天只有思政课4。" } }] }
    ]);
  };

  try {
    const env = { AI_API_KEY: "test-key", AI_BASE_URL: "https://mock.llm/v1", AI_MODEL: "mock-reasoner" };
    const ctx = {
      now: { date: "2026-12-07", time: "10:00", day: 0, week: 15 },
      lessons: [{ Day: "星期一", Period: "1-2节", Name: "思政课4", Room: "2-3T", Weeks: "1-16周", Teacher: "刘洋" }]
    };
    const req = new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: "今天有什么课" }],
        context: ctx,
        stream: true,
        clientTools: true
      })
    });
    const res = await handleAiChat(req, env);
    assert.equal(res.status, 200);
    const raw = await res.text();
    const evs = raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5).trim()));
    const text = evs.filter((e) => e.type === "delta").map((e) => e.text).join("");
    assert.equal(text, "好的，我先帮你查一下。\n\n今天只有思政课4。");
    assert.ok(evs.some((e) => e.type === "status" && e.text.includes("深度思考")));
    assert.ok(evs.some((e) => e.type === "done"));
    assert.equal(calls, 2);
  } finally {
    global.fetch = origFetch;
  }
});

test("学期配置：日期规范化、手动/自动解析、选项学习与校历覆盖", () => {
  const tc = require("./termConfig.cjs");
  assert.equal(tc.mondayOf("2026-09-02"), "2026-08-31");
  assert.equal(tc.mondayOf("2026-08-31"), "2026-08-31");
  assert.equal(tc.normalizeDate("2026年2月30日"), "");
  assert.equal(tc.defaultEndDate("2026-08-31"), "2027-01-17");

  const cfg = tc.cleanTermConfig({
    mode: "auto",
    list: [
      { xnm: "2026", xqm: "1", name: "第一学期", startDate: "2026-08-31", endDate: "2027-01-24" },
      { xnm: "2026", xqm: "2", name: "第二学期", startDate: "2027-02-22", endDate: "2027-07-11" },
      { xnm: "2026", xqm: "1", name: "重复项", startDate: "2026-09-01" },
      { xnm: "", xqm: "2", startDate: "2027-02-22" }
    ]
  });
  assert.equal(cfg.list.length, 2);
  assert.equal(cfg.list[0].startDate, "2026-08-31");
  assert.equal(tc.resolveTerm(cfg, "2026-12-08").term.name, "第一学期");
  assert.equal(tc.resolveTerm(cfg, "2027-03-01").term.name, "第二学期");
  // 假期延续上一学期，直到下一学期实际开学
  assert.equal(tc.resolveTerm(cfg, "2027-01-25").term.name, "第一学期");
  assert.equal(tc.resolveTerm(cfg, "2027-01-25").source, "auto");
  assert.equal(tc.resolveTerm(cfg, "2027-02-20").term.name, "第一学期");
  assert.equal(tc.resolveTerm(cfg, "2027-02-20").source, "auto");
  assert.equal(tc.resolveTerm(cfg, "2027-02-22").term.name, "第二学期");
  assert.equal(tc.resolveTerm(cfg, "2027-02-22").source, "auto");
  // 新学期课表未发布且教务未切换时，沿用上一学期，不提前跳到空课表
  const onlyFirst = tc.cleanTermConfig({ mode: "auto", list: [{ xnm: "2026", xqm: "1", name: "第一学期", startDate: "2026-08-31", endDate: "2027-01-24" }] });
  const hold = tc.resolveTerm(onlyFirst, "2027-08-05");
  assert.equal(hold.term.key, "2026|1");
  assert.equal(hold.source, "hold");
  // 新学期课表已有缓存数据 → 自动切到新学期
  const published = tc.resolveTerm(onlyFirst, "2027-08-05", { published: new Set(["2027|1"]) });
  assert.equal(published.term.key, "2027|1");
  assert.equal(published.source, "time");
  // 教务已切到新学期 → 跟随教务
  const portalSwitched = tc.resolveTerm(onlyFirst, "2027-08-05", { portalDefaultKey: "2027|1" });
  assert.equal(portalSwitched.term.key, "2027|1");
  // 教务指向的学期已有课表数据且与月份推断不同 → 跟随教务已发布的学期
  const springPublished = tc.resolveTerm(onlyFirst, "2027-02-20", { portalDefaultKey: "2026|2", published: ["2026|2"] });
  assert.equal(springPublished.term.key, "2026|2");
  assert.equal(springPublished.source, "portal");
  // 教务仍指向旧学期且旧学期有课表 → 假期保持旧学期
  const portalOld = tc.resolveTerm(cfg, "2027-08-05", { portalDefaultKey: "2026|2", published: ["2026|1", "2026|2"] });
  assert.equal(portalOld.term.key, "2026|2");
  assert.equal(portalOld.source, "hold");
  // 已知新学期真实开学日期还没到，即使有缓存也不提前跳
  const withFuture = tc.cleanTermConfig({ mode: "auto", list: [
    { xnm: "2026", xqm: "2", name: "第二学期", startDate: "2027-02-22" },
    { xnm: "2027", xqm: "1", name: "第一学期", startDate: "2027-08-30" }
  ] });
  const beforeStart = tc.resolveTerm(withFuture, "2027-08-20", { published: ["2027|1"] });
  assert.equal(beforeStart.term.key, "2026|2");
  assert.equal(beforeStart.source, "auto");
  const afterStart = tc.resolveTerm(withFuture, "2027-08-30");
  assert.equal(afterStart.term.key, "2027|1");
  assert.equal(afterStart.source, "auto");
  // 手动模式优先于日期
  const manual = tc.cleanTermConfig({ ...cfg, mode: "manual", manualKey: "2026|1" });
  assert.equal(tc.resolveTerm(manual, "2027-03-01").term.key, "2026|1");
  assert.equal(tc.resolveTerm(manual, "2027-03-01").source, "manual");
  // 未配置日期时按今天日期推断学期，不沿用教务默认学期
  const guessedDec = tc.resolveTerm({ mode: "auto", list: [{ xnm: "2026", xqm: "2" }] }, "2026-12-23");
  assert.equal(guessedDec.term.key, "2026|1");
  assert.equal(guessedDec.source, "time");
  assert.equal(tc.guessTermForDate({}, "2026-12-23").key, "2026|1");
  assert.equal(tc.guessTermForDate({}, "2027-01-10").key, "2026|1");
  assert.equal(tc.guessTermForDate({}, "2027-02-20").key, "2026|1");
  assert.equal(tc.guessTermForDate({}, "2027-03-01").key, "2026|2");
  assert.equal(tc.guessTermForDate({}, "2027-07-31").key, "2026|2");
  // 第二学期 7 月结束，第一学期从 8 月开始
  assert.equal(tc.guessTermForDate({}, "2027-08-01").key, "2027|1");
  assert.equal(tc.guessTermForDate({}, "2027-08-15").key, "2027|1");
  assert.equal(tc.guessTermForDate({}, "2027-08-31").key, "2027|1");
  assert.equal(tc.guessTermForDate({}, "2026-08-01").key, "2026|1");
  assert.equal(tc.guessTermForDate({}, "2027-02-28").key, "2026|1");
  assert.equal(tc.guessTermForDate({}, "2027-09-01").key, "2027|1");
  // 任意未来年份都按日期动态换算，不写死年份
  assert.equal(tc.guessTermForDate({}, "2032-10-15").key, "2032|1");
  assert.equal(tc.guessTermForDate({}, "2033-02-28").key, "2032|1");
  assert.equal(tc.guessTermForDate({}, "2033-04-01").key, "2032|2");
  assert.equal(tc.guessTermForDate({}, "2033-07-31").key, "2032|2");
  assert.equal(tc.guessTermForDate({}, "2033-08-01").key, "2033|1");
  assert.equal(tc.guessTermForDate({}, "2033-09-01").key, "2033|1");
  const labeled = tc.guessTermForDate({
    years: [{ value: "2026", label: "2026–2027 学年" }],
    termOptions: [{ value: "1", label: "第一学期" }, { value: "2", label: "第二学期" }]
  }, "2026-12-23");
  assert.equal(labeled.key, "2026|1");
  assert.equal(labeled.name, "2026–2027 学年 · 第一学期");
  // 校方教务的学期代码不是 1/2，而是 3/12/16，标签是 1/2/3：按学期序号映射，不能直接拿 1/2 当代码
  const portalCfg = {
    years: [{ value: "2026", label: "2026-2027" }],
    termOptions: [{ value: "3", label: "1" }, { value: "12", label: "2" }, { value: "16", label: "3" }]
  };
  assert.equal(tc.semesterOrder({ value: "3", label: "1" }), 1);
  assert.equal(tc.semesterOrder({ value: "12", label: "2" }), 2);
  assert.equal(tc.semesterOrder({ value: "1", label: "第一学期" }), 1);
  const realFirst = tc.guessTermForDate(portalCfg, "2026-12-23");
  assert.equal(realFirst.key, "2026|3");
  assert.equal(realFirst.termLabel, "1");
  assert.equal(realFirst.name, "2026-2027 · 1");
  const realSecond = tc.guessTermForDate(portalCfg, "2027-04-01");
  assert.equal(realSecond.key, "2026|12");
  assert.equal(realSecond.termLabel, "2");
  // 十二月按真实代码自动匹配到第一学期，而不是教务当前的第二学期
  const autoDec = tc.resolveTerm({ mode: "auto", list: [], ...portalCfg }, "2026-12-23");
  assert.equal(autoDec.term.key, "2026|3");
  assert.equal(autoDec.source, "time");
  // 教务默认已切到第二学期但课表未发布时，仍按当前日期显示第一学期
  const autoDecWithPortal = tc.resolveTerm({ mode: "auto", list: [], ...portalCfg }, "2026-12-28", {
    portalDefaultKey: "2026|12",
    published: new Set()
  });
  assert.equal(autoDecWithPortal.term.key, "2026|3");
  assert.equal(autoDecWithPortal.source, "time");
  // 历史版本把教务默认学期校历误写成第二学期开始日期的旧配置，加载时自动清除错误日期
  const pollutedCfg = tc.cleanTermConfig({
    mode: "auto",
    ...portalCfg,
    list: [{ xnm: "2026", xqm: "12", name: "2026-2027 · 2", startDate: "2026-09-07", endDate: "2027-01-24" }]
  });
  assert.equal(pollutedCfg.list[0].startDate, "");
  const pollutedResolved = tc.resolveTerm(pollutedCfg, "2026-12-28", {
    portalDefaultKey: "2026|12",
    published: new Set()
  });
  assert.equal(pollutedResolved.term.key, "2026|3");
  // 正常的第二学期开始日期（2 月底）不受影响
  const normalSpring = tc.cleanTermConfig({
    mode: "auto",
    ...portalCfg,
    list: [{ xnm: "2026", xqm: "12", name: "2026-2027 · 2", startDate: "2027-02-22" }]
  });
  assert.equal(normalSpring.list[0].startDate, "2027-02-22");

  const learned = tc.mergeOptions(cfg, {
    years: [{ value: "2026", label: "2026–2027 学年" }, { value: "2027", label: "2027–2028 学年" }],
    terms: [{ value: "1", label: "第一学期" }, { value: "2", label: "第二学期" }]
  });
  assert.deepEqual(learned.years.map(o => o.value), ["2026", "2027"]);
  assert.deepEqual(learned.termOptions.map(o => o.value), ["1", "2"]);

  // 首次抓取到的学期缺少日期时自动补上开始日期（按周一）和默认结束日期
  const seeded = tc.seedTermFromSnapshot(learned, {
    TermKey: "2027|1",
    TermXnm: "2027",
    TermXqm: "1",
    Term: "2027–2028 学年 · 第一学期",
    Clock: { Monday: "2027-08-30", Bells: {} }
  });
  const added = seeded.list.find(t => t.key === "2027|1");
  assert.ok(added);
  assert.equal(added.startDate, "2027-08-30");
  assert.equal(added.endDate, tc.defaultEndDate("2027-08-30"));

  // 配置的开始日期覆盖教务校历，移除配置后恢复教务原始日期
  const snap = { Clock: { Monday: "2026-09-07", Bells: {} } };
  tc.applyTermToSnapshot(snap, { startDate: "2026-08-31" });
  assert.equal(snap.OfficialMonday, "2026-09-07");
  assert.equal(snap.Clock.Monday, "2026-08-31");
  tc.applyTermToSnapshot(snap, { startDate: "" });
  assert.equal(snap.Clock.Monday, "2026-09-07");
});

test("官方 AI 上游地址仅从服务端 Secret 读取：根地址自动补 /v1，且不向客户端或错误信息泄露", async () => {
  const workerMod = await import("../server/worker.js");
  const worker = workerMod.default;
  const secretHost = "gateway.internal.test";
  const env = { AI_API_KEY: "test-key", AI_BASE_URL: `https://${secretHost}/` };
  const origFetch = globalThis.fetch;
  try {
    // 状态接口只返回模型信息，不包含上游地址
    const stRes = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/status"), env);
    const stText = await stRes.text();
    assert.equal(JSON.parse(stText).configured, true);
    assert.ok(!stText.includes(secretHost), "status must not expose the upstream host");

    let seenUrl = "";
    globalThis.fetch = async (url) => {
      seenUrl = String(url);
      return new Response(JSON.stringify({
        choices: [{ message: { role: "assistant", content: "你好，我是课表助手。" } }]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const chatRes = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "你好" }] })
    }), env);
    const chatText = await chatRes.text();
    assert.equal(chatRes.status, 200);
    assert.equal(seenUrl, `https://${secretHost}/v1/chat/completions`);
    assert.ok(!chatText.includes(secretHost), "chat response must not expose the upstream host");

    // 上游异常时只提示 HTTP 状态，不回显地址
    globalThis.fetch = async () => new Response(JSON.stringify({ error: `upstream ${secretHost} rejected` }), { status: 401 });
    const failRes = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "你好" }] })
    }), env);
    const failText = await failRes.text();
    assert.equal(failRes.status, 502);
    assert.ok(!failText.includes(secretHost), "error response must not expose the upstream host");

    // 已配置 Key 但缺失上游地址时给出通用提示，不带出任何地址
    const missingEnv = { AI_API_KEY: "test-key" };
    const missingStatus = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/status"), missingEnv);
    const missingJson = await missingStatus.json();
    assert.equal(missingJson.configured, false);
    assert.match(missingJson.configurationError, /未配置官方 AI 接口地址/);
    const missingChat = await worker.fetch(new Request("https://class.violet27chen.com/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: "你好" }] })
    }), missingEnv);
    assert.equal(missingChat.status, 500);
    assert.match((await missingChat.json()).error, /未配置官方 AI 接口地址/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
