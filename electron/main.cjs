"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, Tray, powerMonitor, safeStorage, shell } = require("electron");
const { SecureStore } = require("./store.cjs");
const { SchoolClient, SignInRequired, NetworkError } = require("./schoolClient.cjs");
const { createShareKey, createShareToken, buildSharedPayload, publishShared, deleteShared, fetchShared } = require("./shareClient.cjs");
const { findDueReminders, findNextClassSummary, beijingNow, diffTimetables, recordSchoolChanges } = require("./notifier.cjs");
const {
  beijingDate, cleanTermConfig, resolveTerm, mergeOptions, seedTermFromSnapshot,
  applyTermToSnapshot, mondayOf, defaultEndDate, guessTermMonday
} = require("./termConfig.cjs");
const {
  shouldRunAutoCheck, evaluateUpdateState, fetchLatestUpdate,
  detectWindowsInstallMode, resolvePortableTarget, buildWindowsReplaceScript, downloadUpdateBinary
} = require("./updater.cjs");
const { createChaoxingClient } = require("./chaoxingClient.cjs");

app.setAppUserModelId("com.guangzhi.schedule");

const testDir = process.env.GZSCHEDULE_TEST_DIR || "";
const baseUrl = process.env.GZSCHEDULE_BASE_URL || "http://172.20.1.12";
const pollMs = Math.max(500, Number(process.env.GZSCHEDULE_TEST_INTERVAL) || 3600000);
const headlessTest = process.env.GZSCHEDULE_HEADLESS === "1";
const startHidden = process.argv.includes("--hidden");

if (!testDir) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    process.exit(0);
  }
}

let win = null;
let tray = null;
let store = null;
let client = null;
let timer = null;
let reminderTimer = null;
let isQuitting = false;
let dataDir = "";

let notifyConfig = { enabled: true, closeToTray: true, closeAction: "ask", autoStart: false, desktopWidget: false };
let widgetWin = null;
let widgetTimer = null;
let notifiedSet = new Set();
let updateConfig = { lastAutoCheckAt: 0, ignoredVersion: "", cachedRemote: null };
let termConfig = cleanTermConfig({});
let termCache = {};
let autoTermCheckedDay = "";
let cxStoreCache = null; // { byAccount: { [acct]: { phone, password, uid, cookies, courses, updatedAt } } }
let cxClient = null;
let cxClientAcct = "";

function getCxFetch() {
  return typeof net?.fetch === "function" ? net.fetch.bind(net) : globalThis.fetch;
}

function currentCxAccountKey() {
  return String(client?.savedUsername || saved?.Student?.Id || "local").trim() || "local";
}

function loadCxStore() {
  if (cxStoreCache !== null) return cxStoreCache;
  try {
    const raw = store?.readJson("chaoxing.bin");
    if (raw && typeof raw === "object") {
      if (raw.byAccount && typeof raw.byAccount === "object") {
        cxStoreCache = raw;
      } else if (raw.cookies) {
        cxStoreCache = { byAccount: { [currentCxAccountKey()]: raw } };
      } else {
        cxStoreCache = { byAccount: {} };
      }
    } else {
      cxStoreCache = { byAccount: {} };
    }
  } catch {
    cxStoreCache = { byAccount: {} };
  }
  return cxStoreCache;
}

function loadCxSession() {
  const acct = currentCxAccountKey();
  const s = loadCxStore().byAccount[acct] || null;
  if (s?.cookies && (!cxClient || cxClientAcct !== acct)) {
    cxClient = createChaoxingClient({ fetchImpl: getCxFetch(), initialCookies: s.cookies });
    cxClientAcct = acct;
  } else if (!s?.cookies && cxClientAcct === acct) {
    cxClient = null;
    cxClientAcct = "";
  }
  return s;
}

function saveCxSession(next) {
  const acct = currentCxAccountKey();
  const map = loadCxStore();
  if (next) {
    map.byAccount[acct] = next;
  } else {
    delete map.byAccount[acct];
    if (cxClientAcct === acct) {
      cxClient = null;
      cxClientAcct = "";
    }
  }
  cxStoreCache = map;
  try {
    if (Object.keys(map.byAccount).length) store?.writeJson("chaoxing.bin", map);
    else store?.remove("chaoxing.bin");
  } catch {}
}

function publicCxState() {
  const acct = currentCxAccountKey();
  const s = loadCxSession();
  if (!s || !s.cookies) return { loggedIn: false, accountKey: acct, phone: "", uid: "", courses: [], updatedAt: 0 };
  return {
    loggedIn: true,
    accountKey: acct,
    phone: s.phone || "",
    uid: s.uid || "",
    courses: Array.isArray(s.courses) ? s.courses : [],
    updatedAt: Number(s.updatedAt || 0)
  };
}

async function ensureCxClient() {
  const acct = currentCxAccountKey();
  const s = loadCxSession();
  if (!s || !s.cookies) throw new Error("请先登录学习通账号");
  if (!cxClient || cxClientAcct !== acct) {
    cxClient = createChaoxingClient({ fetchImpl: getCxFetch(), initialCookies: s.cookies });
    cxClientAcct = acct;
  }
  return cxClient;
}

async function withCxAutoRelogin(fn) {
  const c = await ensureCxClient();
  try {
    return await fn(c);
  } catch (err) {
    const msg = String(err?.message || "");
    const s = loadCxSession();
    if (/失效|重新登录|401|403/.test(msg) && s?.phone && s?.password) {
      const fresh = createChaoxingClient({ fetchImpl: getCxFetch() });
      const res = await fresh.login({ phone: s.phone, password: s.password });
      cxClient = fresh;
      cxClientAcct = currentCxAccountKey();
      saveCxSession({ ...s, uid: res.uid, cookies: res.cookies });
      return await fn(fresh);
    }
    throw err;
  }
}

async function syncCxCoursesInBg() {
  if (!publicCxState().loggedIn) return;
  try {
    const courses = await withCxAutoRelogin((c) => c.getCourses());
    const s = loadCxSession();
    if (s) {
      saveCxSession({ ...s, cookies: cxClient.getCookies(), courses, updatedAt: Date.now() });
      publish();
    }
  } catch {}
}
let updateChecking = false;
let manualUpdatePending = false;
let updateDialogNonce = 0;
let updateLastResult = null;
let updateInstall = { state: "idle", progress: 0, downloaded: 0, total: 0, message: "" };
let updateDownloading = false;

let saved = null;
let busy = false;
let autoSyncPaused = false;
let needsLogin = false;
let authBusy = false;
let credentialsRejected = false;
let schoolAuthRevision = 0;
let loginNonce = 0;
let status = "正在读取本地缓存并检测网络…";
let authError = "";
let captchaImage = "";

let intranet = { state: "checking", latencyMs: 0, message: "正在检测校园内网连通性…" };
let credState = { state: "none", message: "尚未登录教务账号" };
let toast = null;
let toastSeq = 0;

let shareConfig = {
  mode: "account", // "account" | "shared"
  publishEnabled: false,
  publishKey: "",
  publishToken: "",
  publishUrl: "",
  publishUpdatedAt: "",
  publishError: "",
  publishHash: "",
  hideName: true,
  subscribeUrl: "",
  subscribeUpdatedAt: "",
  sharedBy: "",
  className: ""
};
let shareBusy = false;
let shareError = "";
let lastSharedAutoSyncMs = 0;

function sharePayloadDigest(payload) {
  const canonical = JSON.stringify({
    term: String(payload?.term || ""),
    className: String(payload?.className || ""),
    sharedBy: String(payload?.sharedBy || ""),
    lessons: Array.isArray(payload?.lessons) ? payload.lessons : [],
    clock: payload?.clock || { Monday: null, Bells: {} },
    appearance: payload?.appearance || null
  });
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 24);
}

function emitToast(kind, message) {
  toastSeq++;
  toast = { id: toastSeq, kind, message: String(message || "") };
}

function formatUpdated(iso) {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + 8 * 3600 * 1000);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function savePlainCache(file, obj) {
  try {
    const dest = path.join(dataDir, file);
    const tmp = dest + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(obj), "utf8");
    fs.renameSync(tmp, dest);
  } catch {}
}

function readPlainCache(file) {
  try {
    const dest = path.join(dataDir, file);
    if (!fs.existsSync(dest)) return null;
    return JSON.parse(fs.readFileSync(dest, "utf8"));
  } catch {
    return null;
  }
}

function removePlainCache(file) {
  try {
    const dest = path.join(dataDir, file);
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
  } catch {}
}

function persistTimetable(snap) {
  try { store.writeJson("timetable.bin", snap); } catch {}
  // Also keep a non-sensitive cache file so offline schedule ALWAYS renders even if OS key state changes
  const { SchoolChanges: _localChanges, ...offlineSnapshot } = snap;
  savePlainCache("timetable.cache.json", offlineSnapshot);
}

function loadTimetable() {
  return store.readJson("timetable.bin") || readPlainCache("timetable.cache.json") || null;
}

function loadTermConfig() {
  const loaded = readPlainCache("term.config.json");
  if (loaded && typeof loaded === "object") termConfig = cleanTermConfig(loaded);
}

function persistTermConfig() {
  savePlainCache("term.config.json", termConfig);
}

function loadTermCache() {
  const loaded = readPlainCache("timetable.terms.json");
  const out = {};
  if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) {
    for (const [key, snap] of Object.entries(loaded)) {
      if (snap && typeof snap === "object" && Array.isArray(snap.Lessons)) out[key] = snap;
    }
  }
  termCache = out;
}

function persistTermCache() {
  savePlainCache("timetable.terms.json", termCache);
}

function clearTermCache() {
  termCache = {};
  removePlainCache("timetable.terms.json");
}

function publishedTermKeys() {
  const keys = new Set();
  for (const [key, snap] of Object.entries(termCache)) {
    if (snap && Array.isArray(snap.Lessons) && snap.Lessons.length) keys.add(key);
  }
  if (saved && saved.TermKey && Array.isArray(saved.Lessons) && saved.Lessons.length) keys.add(String(saved.TermKey));
  return keys;
}

function activeTermResolution(today = beijingDate()) {
  return resolveTerm(termConfig, today, {
    portalDefaultKey: String(saved?.DefaultTermKey || ""),
    published: publishedTermKeys()
  });
}

function termEntryForKey(key) {
  return termConfig.list.find(t => t.key === key) || null;
}

function publicTermConfig() {
  const res = activeTermResolution();
  const key = res?.term?.key || "";
  const active = key ? (termEntryForKey(key) || res.term) : null;
  return {
    mode: termConfig.mode,
    manualKey: termConfig.manualKey,
    list: termConfig.list,
    years: termConfig.years,
    termOptions: termConfig.termOptions,
    activeKey: key,
    activeName: active?.name || "",
    activeSource: res?.source || "",
    activeStartDate: active?.startDate || "",
    activeEndDate: active?.endDate || "",
    currentKey: String(saved?.TermKey || ""),
    currentName: saved?.Term || "",
    today: beijingDate()
  };
}

function activateResolvedTerm({ allowSync = true } = {}) {
  const res = activeTermResolution();
  let desiredKey = res?.term?.key || "";
  let termEntry = res?.term || null;
  if (!desiredKey) {
    // No configured date match: fall back to the portal's own default selection.
    desiredKey = String(saved?.DefaultTermKey || "");
    if (desiredKey) {
      const [xnm = "", xqm = ""] = desiredKey.split("|");
      termEntry = termEntryForKey(desiredKey) || { key: desiredKey, xnm, xqm, name: saved?.Term || "", startDate: "", endDate: "" };
    }
  }
  if (!desiredKey) return false;
  const currentKey = String(saved?.TermKey || "");
  if (desiredKey === currentKey) {
    if (saved) {
      applyTermToSnapshot(saved, termEntry);
      termCache[desiredKey] = saved;
      persistTimetable(saved);
      persistTermCache();
    }
    return false;
  }
  const cached = termCache[desiredKey];
  if (cached) {
    saved = JSON.parse(JSON.stringify(cached));
    applyTermToSnapshot(saved, termEntry);
    termCache[desiredKey] = saved;
    persistTimetable(saved);
    persistTermCache();
    status = `已切换到 ${saved.Term || termEntry.name}，正在校验最新课表…`;
    checkReminders();
    refreshDesktopWidget();
    updateTrayTooltip();
    publish();
  } else {
    saved = null;
    store.remove("timetable.bin");
    removePlainCache("timetable.cache.json");
    status = `正在切换到 ${termEntry.name || "所选学期"} 并拉取课表…`;
    updateTrayTooltip();
    refreshDesktopWidget();
    publish();
  }
  if (allowSync && client?.hasCredentials && !busy && !authBusy && shareConfig.mode !== "shared") {
    Promise.resolve().then(() => sync(false)).catch(() => {});
  }
  return true;
}

function updateTermConfig(payload) {
  if (!payload || typeof payload !== "object") return;
  const next = cleanTermConfig({
    mode: payload.mode ?? termConfig.mode,
    manualKey: payload.manualKey ?? termConfig.manualKey,
    list: payload.list !== undefined ? payload.list : termConfig.list
  });
  next.years = termConfig.years;
  next.termOptions = termConfig.termOptions;
  next.learnedAt = termConfig.learnedAt;
  termConfig = next;
  persistTermConfig();
  const switched = activateResolvedTerm({ allowSync: true });
  if (!switched) publish();
}

function checkAutoTermBoundary() {
  const day = beijingDate();
  if (day === autoTermCheckedDay) return;
  autoTermCheckedDay = day;
  if (shareConfig.mode === "shared" || termConfig.mode !== "auto") return;
  const res = activeTermResolution(day);
  if (!res?.term?.key) return;
  if (String(saved?.TermKey || "") === res.term.key) return;
  const switched = activateResolvedTerm({ allowSync: false });
  if (switched && !busy && !authBusy && client?.hasCredentials && !needsLogin) {
    sync(true).catch(() => {});
  }
}

function persistShareConfig() {
  savePlainCache("share.config.json", shareConfig);
}

function loadShareConfig() {
  const loaded = readPlainCache("share.config.json");
  if (loaded && typeof loaded === "object") {
    shareConfig = { ...shareConfig, ...loaded };
  }
}

function applyAutoStart(enabled) {
  if (headlessTest || testDir) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: ["--hidden"]
    });
  } catch {}
}

function readSystemAutoStart() {
  if (headlessTest || testDir) return false;
  try {
    return Boolean(app.getLoginItemSettings({ path: process.execPath, args: ["--hidden"] })?.openAtLogin);
  } catch {
    return false;
  }
}

function loadNotifyConfig() {
  const loaded = readPlainCache("notify.config.json");
  const sysAuto = readSystemAutoStart();
  if (loaded && typeof loaded === "object") {
    const validAction = ["ask", "tray", "quit"].includes(loaded.closeAction)
      ? loaded.closeAction
      : "ask";
    notifyConfig = {
      enabled: loaded.enabled !== false,
      closeToTray: loaded.closeToTray !== false,
      closeAction: validAction,
      autoStart: typeof loaded.autoStart === "boolean" ? loaded.autoStart : sysAuto,
      desktopWidget: Boolean(loaded.desktopWidget)
    };
  } else {
    notifyConfig.autoStart = sysAuto;
  }
  const seen = readPlainCache("notified.cache.json");
  const today = beijingNow().date;
  if (Array.isArray(seen)) {
    notifiedSet = new Set(seen.filter(k => typeof k === "string" && k.startsWith(today + "|")));
  }
}

function persistNotifyConfig() {
  savePlainCache("notify.config.json", notifyConfig);
}

function persistNotified() {
  const today = beijingNow().date;
  const recent = [...notifiedSet].filter(k => k.startsWith(today + "|"));
  notifiedSet = new Set(recent);
  savePlainCache("notified.cache.json", recent);
}

function loadUpdateConfig() {
  const loaded = readPlainCache("update.config.json");
  if (loaded && typeof loaded === "object") {
    updateConfig = {
      lastAutoCheckAt: Number(loaded.lastAutoCheckAt || 0),
      ignoredVersion: String(loaded.ignoredVersion || ""),
      cachedRemote: loaded.cachedRemote && typeof loaded.cachedRemote === "object" ? loaded.cachedRemote : null
    };
  }
}

function persistUpdateConfig() {
  savePlainCache("update.config.json", updateConfig);
}

function buildUpdateState() {
  const cur = app.getVersion ? app.getVersion() : "0.1.3";
  const ev = evaluateUpdateState(cur, updateConfig.cachedRemote, updateConfig.ignoredVersion);
  const plat = process.platform === "darwin" ? "macos" : (process.platform === "linux" ? "linux" : "windows");
  const installMode = plat === "windows" ? detectWindowsInstallMode(process.execPath, process.env) : plat;
  let pkgAsset = null;
  if (plat === "windows") {
    if (process.arch === "arm64") {
      pkgAsset = (installMode === "nsis" && (ev.windowsArm64Setup || ev.windowsSetup))
        ? (ev.windowsArm64Setup || ev.windowsSetup)
        : (ev.windowsArm64 || ev.windows);
    } else if (process.arch === "ia32") {
      pkgAsset = ev.windowsIa32 || ev.windows;
    } else {
      pkgAsset = (installMode === "nsis" && ev.windowsSetup) ? ev.windowsSetup : ev.windows;
    }
  } else if (plat === "macos") {
    pkgAsset = process.arch === "arm64" ? (ev.macArm64 || ev.macX64) : (ev.macX64 || ev.macArm64);
  } else if (plat === "linux") {
    pkgAsset = process.arch === "arm64"
      ? (ev.linuxArm64Deb || ev.linuxArm64AppImage || ev.linuxArm64Rpm || ev.linuxDeb || null)
      : (ev.linuxDeb || ev.linuxAppImage || ev.linuxRpm || null);
  }
  return {
    ...ev,
    platform: plat,
    installMode,
    checking: updateChecking,
    dialogNonce: updateDialogNonce,
    lastResult: updateLastResult,
    downloadUrl: (pkgAsset && (pkgAsset.url || pkgAsset.directUrl)) || ev.htmlUrl || "",
    directDownloadUrl: (pkgAsset && pkgAsset.directUrl) || "",
    assetSize: pkgAsset ? Number(pkgAsset.size || 0) : 0,
    installState: updateInstall.state,
    installProgress: updateInstall.progress,
    downloadedBytes: updateInstall.downloaded,
    totalBytes: updateInstall.total,
    installMessage: updateInstall.message
  };
}

async function installUpdateNow() {
  if (headlessTest || testDir) return;
  if (updateDownloading) return;
  const st = buildUpdateState();
  if (!st.hasUpdate || !st.downloadUrl) {
    updateInstall = { state: "error", progress: 0, downloaded: 0, total: 0, message: "未找到可用的更新安装包。" };
    publish();
    return;
  }
  if (process.platform !== "win32") {
    const targetUrl = st.downloadUrl || st.htmlUrl;
    if (targetUrl && isAllowedUpdateUrl(targetUrl)) {
      shell.openExternal(String(targetUrl));
      emitToast("info", "已打开新版本安装包下载链接，下载完成后安装覆盖即可。");
      publish();
    }
    return;
  }
  const installMode = st.installMode || detectWindowsInstallMode(process.execPath, process.env);
  const setupAssetForArch = process.arch === "arm64"
    ? (st.windowsArm64Setup || st.windowsSetup)
    : (process.arch === "ia32" ? null : st.windowsSetup);
  const useSetupInstaller = Boolean(installMode === "nsis" && setupAssetForArch);
  const targetExe = resolvePortableTarget(process.execPath, process.env);
  if (installMode === "dev" || (!useSetupInstaller && !targetExe)) {
    updateInstall = {
      state: "error",
      progress: 0,
      downloaded: 0,
      total: 0,
      message: "当前为开发预览模式，仅正式安装版或便携版支持应用内自动更新；可点下方「浏览器下载」。"
    };
    publish();
    return;
  }

  updateDownloading = true;
  const expectedTotal = Number(st.assetSize || 0);
  updateInstall = { state: "downloading", progress: expectedTotal > 0 ? 0 : -1, downloaded: 0, total: expectedTotal, message: "正在连接更新源下载新版本…" };
  publish();

  const stageDir = path.join(os.tmpdir(), "guangzhi-schedule-update");
  const stagedExe = path.join(
    stageDir,
    useSetupInstaller
      ? `guangzhi-schedule-${st.latestVersion || "latest"}-setup.exe`
      : `guangzhi-schedule-${st.latestVersion || "latest"}-portable.exe`
  );
  let lastEmitAt = 0;

  const electronFetch = (url, opts) => (net && typeof net.fetch === "function" ? net.fetch(url, opts) : fetch(url, opts));

  const tryDownload = async (url) => {
    return downloadUpdateBinary(url, stagedExe, {
      minBytes: 10 * 1024 * 1024,
      expectedHeader: "MZ",
      fetchImpl: electronFetch,
      onProgress: ({ downloaded, total }) => {
        const effTotal = total > 0 ? total : expectedTotal;
        const pct = effTotal > 0 ? Math.min(99, Math.round((downloaded / effTotal) * 100)) : -1;
        const nowMs = Date.now();
        if (nowMs - lastEmitAt >= 180 || pct === 99) {
          lastEmitAt = nowMs;
          updateInstall = {
            state: "downloading",
            progress: pct,
            downloaded,
            total: effTotal,
            message: pct >= 0 ? `正在下载新版本（${pct}%）…` : "正在下载新版本…"
          };
          publish();
        }
      }
    });
  };

  try {
    try {
      await tryDownload(st.downloadUrl);
    } catch (primaryErr) {
      if (st.directDownloadUrl && st.directDownloadUrl !== st.downloadUrl) {
        updateInstall = { state: "downloading", progress: -1, downloaded: 0, total: expectedTotal, message: "主加速通道波动，正在自动切换 GitHub 备用源…" };
        publish();
        await tryDownload(st.directDownloadUrl);
      } else {
        throw primaryErr;
      }
    }

    if (useSetupInstaller) {
      updateInstall = { state: "restarting", progress: 100, downloaded: expectedTotal, total: expectedTotal, message: "安装程序校验完成，即将自动退出并启动新版安装向导…" };
      publish();

      const child = spawn(stagedExe, [], {
        detached: true,
        stdio: "ignore"
      });
      child.unref();
    } else {
      updateInstall = { state: "restarting", progress: 100, downloaded: expectedTotal, total: expectedTotal, message: "下载校验完成，即将自动退出、替换旧版本并重启…" };
      publish();

      const scriptPath = path.join(stageDir, `apply-update-${Date.now()}.ps1`);
      const scriptBody = buildWindowsReplaceScript({ pid: process.pid, targetExe, stagedExe });
      fs.writeFileSync(scriptPath, "\uFEFF" + scriptBody, "utf8");

      const child = spawn("powershell.exe", [
        "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", scriptPath
      ], {
        detached: true,
        stdio: "ignore",
        windowsHide: true
      });
      child.unref();
    }

    setTimeout(() => {
      isQuitting = true;
      if (timer) clearInterval(timer);
      if (reminderTimer) clearInterval(reminderTimer);
      if (tray) { try { tray.destroy(); } catch {} tray = null; }
      app.quit();
    }, 750);
  } catch (err) {
    updateDownloading = false;
    updateInstall = {
      state: "error",
      progress: 0,
      downloaded: 0,
      total: expectedTotal,
      message: err?.message || "下载更新失败，请重试或改用浏览器下载。"
    };
    publish();
  }
}

async function runUpdateCheck(manual = false) {
  if (headlessTest || testDir) return;
  if (manual) {
    manualUpdatePending = true;
    updateLastResult = null;
  }
  if (updateChecking) {
    if (manual) publish();
    return;
  }
  const now = Date.now();
  if (!manual && !shouldRunAutoCheck(updateConfig.lastAutoCheckAt, now)) return;
  updateChecking = true;
  if (!manual) {
    updateConfig.lastAutoCheckAt = now;
    persistUpdateConfig();
  }
  if (manual) publish();
  try {
    const electronFetch = (url, opts) => (net && typeof net.fetch === "function" ? net.fetch(url, opts) : fetch(url, opts));
    const remote = await fetchLatestUpdate({ fetchImpl: electronFetch, timeoutMs: 12000 });
    updateConfig.cachedRemote = remote;
    updateConfig.lastAutoCheckAt = Date.now();
    persistUpdateConfig();
    const st = buildUpdateState();
    const isManual = manual || manualUpdatePending;
    manualUpdatePending = false;
    if (isManual) {
      updateDialogNonce++;
      updateLastResult = st.hasUpdate
        ? { status: "available", message: "", nonce: updateDialogNonce }
        : { status: "up_to_date", message: "", nonce: updateDialogNonce };
    }
  } catch (err) {
    const isManual = manual || manualUpdatePending;
    manualUpdatePending = false;
    if (isManual) {
      updateDialogNonce++;
      updateLastResult = { status: "error", message: err?.message || "无法连接更新服务", nonce: updateDialogNonce };
    }
  } finally {
    updateChecking = false;
    manualUpdatePending = false;
    publish();
  }
}

function isAllowedUpdateUrl(url) {
  const u = String(url || "").trim();
  if (
    u.startsWith("https://class.violet27chen.com/")
    || u.startsWith("https://cnb.cool/comfyui27/gz-class/")
    || u.startsWith("https://github.com/violet27chen/gz-class/")
  ) return true;
  try {
    const parsed = new URL(u);
    const host = parsed.hostname.toLowerCase();
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && (
      host === "chaoxing.com" || host.endsWith(".chaoxing.com")
      || host === "cldisk.com" || host.endsWith(".cldisk.com")
    );
  } catch {
    return false;
  }
}

function showMainWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function updateTrayTooltip() {
  if (!tray) return;
  try {
    const next = schoolSessionAuthenticated() ? findNextClassSummary(saved) : null;
    tray.setToolTip(next ? `广职课表 · 下节课：${next.text}` : "广职课表");
  } catch {}
}

function fireOsNotification(title, body) {
  if (headlessTest) return false;
  if (!Notification.isSupported()) return false;
  try {
    const iconPath = path.join(__dirname, "..", "assets", "icon.png");
    const n = new Notification({
      title,
      body,
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      silent: false
    });
    n.on("click", () => showMainWindow());
    n.show();
    return true;
  } catch {
    return false;
  }
}

function checkReminders() {
  updateTrayTooltip();
  if (!notifyConfig.enabled || !saved) return;
  const due = findDueReminders(saved, Date.now(), notifiedSet, 30);
  if (!due.length) return;
  for (const item of due) {
    notifiedSet.add(item.key);
    fireOsNotification(item.title, item.body);
  }
  persistNotified();
}

function getSavedAppIconPath() {
  return path.join(app.getPath("userData"), "app-icon.png");
}

function getActiveAppIconImage() {
  try {
    const customPath = getSavedAppIconPath();
    if (fs.existsSync(customPath)) {
      const img = nativeImage.createFromPath(customPath);
      if (img && !img.isEmpty()) return img;
    }
  } catch {}
  const fallbackFile = process.platform === "win32" ? "icon.ico" : "icon.png";
  const fallbackPath = path.join(__dirname, "..", "assets", fallbackFile);
  if (fs.existsSync(fallbackPath)) {
    const img = nativeImage.createFromPath(fallbackPath);
    if (img && !img.isEmpty()) return img;
  }
  return null;
}

function applyDesktopAppIcon(img) {
  if (!img || img.isEmpty()) return;
  try {
    if (win && !win.isDestroyed() && process.platform !== "darwin") {
      win.setIcon(img);
    }
  } catch {}
  try {
    if (tray) {
      const sz = process.platform === "darwin" ? 18 : 32;
      tray.setImage(img.resize({ width: sz, height: sz }));
    }
  } catch {}
  try {
    if (process.platform === "darwin" && app.dock && typeof app.dock.setIcon === "function") {
      app.dock.setIcon(img);
    }
  } catch {}
}

function buildDesktopWidgetHtml(snapshot) {
  const esc = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));
  const dNow = new Date(Date.now() + 8 * 3600000);
  const todayIso = dNow.toISOString().slice(0, 10);
  const nowHm = dNow.toISOString().slice(11, 16);
  const dow = (dNow.getUTCDay() + 6) % 7;
  const dayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const items = [];
  let title = `广职课表 · ${dayNames[dow]}`;
  if (snapshot && Array.isArray(snapshot.Lessons)) {
    const mon = snapshot?.Clock?.Monday || guessTermMonday(snapshot?.Term || "");
    const w = mon ? Math.floor((Date.parse(todayIso + "T00:00:00Z") - Date.parse(mon + "T00:00:00Z")) / 86400000 / 7) + 1 : 0;
    if (w > 0) title = `广职课表 · ${dayNames[dow]} 第${w}周`;
    const bells = snapshot?.Clock?.Bells || {};
    const defBells = {
      1: ["08:00", "08:40"], 2: ["08:45", "09:25"], 3: ["09:45", "10:25"], 4: ["10:30", "11:10"], 5: ["11:20", "12:00"],
      6: ["14:00", "14:40"], 7: ["14:45", "15:25"], 8: ["15:45", "16:25"], 9: ["16:30", "17:10"],
      10: ["19:00", "19:40"], 11: ["19:45", "20:25"], 12: ["20:35", "21:15"], 13: ["21:20", "22:00"]
    };
    for (const l of snapshot.Lessons) {
      if (!l || parseWeekday(l.Day) !== dow) continue;
      if (w > 0 && !occursInWeek(l.Weeks, w)) continue;
      const ps = parsePeriods(l.Period);
      const b1 = ps.length ? (bells[ps[0]] || defBells[ps[0]]) : null;
      const b2 = ps.length ? (bells[ps[ps.length - 1]] || defBells[ps[ps.length - 1]]) : null;
      const start = l.Starts || b1?.Start || (Array.isArray(b1) ? b1[0] : "") || "";
      const end = l.Ends || b2?.End || (Array.isArray(b2) ? b2[1] : "") || "";
      items.push({ start, end, name: l.Name || "课程", room: l.Room || "地点待定", done: Boolean(end && nowHm >= end), live: Boolean(start && end && nowHm >= start && nowHm < end) });
    }
    items.sort((a, b) => (a.start || "99:99").localeCompare(b.start || "99:99"));
  }
  const rowsHtml = items.length
    ? items.slice(0, 6).map((it) => `<div class="row${it.live ? " live" : it.done ? " done" : ""}"><div class="tm">${esc(it.start || "--:--")}</div><div class="info"><b>${esc(it.name)}</b><span>${esc(it.room)}${it.end ? " · " + esc(it.start + "–" + it.end) : ""}</span></div></div>`).join("")
    : `<div class="empty">今日无课，安心自习或休息～</div>`;
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0;font-family:"Microsoft YaHei UI","PingFang SC",sans-serif;}
    html,body{width:100%;height:100%;background:transparent;overflow:hidden;user-select:none;}
    .card{width:100%;height:100%;border-radius:16px;padding:12px;background:rgba(18,22,34,0.80);backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,0.16);color:#F8FAFC;display:flex;flex-direction:column;gap:8px;}
    .hd{display:flex;align-items:center;justify-content:space-between;-webkit-app-region:drag;cursor:move;}
    .hd strong{font-size:12.5px;letter-spacing:0.2px;}
    .hd span{font-size:11px;color:#93C5FD;font-variant-numeric:tabular-nums;}
    .list{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;}
    .row{display:flex;gap:8px;padding:7px 8px;border-radius:10px;background:rgba(255,255,255,0.08);align-items:center;}
    .row.live{background:rgba(59,130,246,0.28);border:1px solid rgba(96,165,250,0.55);}
    .row.done{opacity:0.48;}
    .tm{font-size:11.5px;font-weight:700;color:#60A5FA;width:38px;flex:none;font-variant-numeric:tabular-nums;}
    .info{min-width:0;display:flex;flex-direction:column;gap:2px;}
    .info b{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .info span{font-size:10.5px;color:#CBD5E1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .empty{flex:1;display:flex;align-items:center;justify-content:center;font-size:12px;color:#CBD5E1;}
  </style></head><body><div class="card"><div class="hd"><strong>${esc(title)}</strong><span>${esc(nowHm)}</span></div><div class="list">${rowsHtml}</div></div></body></html>`;
}

function refreshDesktopWidget() {
  if (!widgetWin || widgetWin.isDestroyed()) return;
  try {
    const html = buildDesktopWidgetHtml(schoolSessionAuthenticated() ? saved : null);
    widgetWin.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  } catch {}
}

function toggleDesktopWidget(enable) {
  const want = Boolean(enable);
  notifyConfig.desktopWidget = want;
  persistNotifyConfig();
  if (!want) {
    if (widgetTimer) { clearInterval(widgetTimer); widgetTimer = null; }
    if (widgetWin && !widgetWin.isDestroyed()) { try { widgetWin.close(); } catch {} }
    widgetWin = null;
    publish();
    return;
  }
  if (headlessTest) return;
  if (!widgetWin || widgetWin.isDestroyed()) {
    widgetWin = new BrowserWindow({
      width: 280,
      height: 310,
      minWidth: 220,
      minHeight: 180,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      hasShadow: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false }
    });
    widgetWin.on("closed", () => {
      widgetWin = null;
      if (widgetTimer) { clearInterval(widgetTimer); widgetTimer = null; }
    });
    refreshDesktopWidget();
    if (widgetTimer) clearInterval(widgetTimer);
    widgetTimer = setInterval(refreshDesktopWidget, 60000);
  } else {
    refreshDesktopWidget();
    widgetWin.show();
  }
  publish();
}

function setupTray() {
  if (headlessTest || tray) return;
  const activeImg = getActiveAppIconImage();
  const iconFile = process.platform === "win32" ? "icon.ico" : "icon.png";
  const iconPath = path.join(__dirname, "..", "assets", iconFile);
  if (!activeImg && !fs.existsSync(iconPath)) return;
  try {
    let trayImg = activeImg || iconPath;
    if (activeImg && !activeImg.isEmpty()) {
      const sz = process.platform === "darwin" ? 18 : 32;
      trayImg = activeImg.resize({ width: sz, height: sz });
    } else if (process.platform === "darwin") {
      trayImg = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
    }
    tray = new Tray(trayImg);
    tray.setToolTip("广职课表");
    const menu = Menu.buildFromTemplate([
      { label: "打开广职课表", click: () => showMainWindow() },
      { label: "立即同步课表", click: () => sync().catch(() => {}) },
      { label: "桌面悬浮小课表", type: "checkbox", checked: Boolean(notifyConfig.desktopWidget), click: (item) => toggleDesktopWidget(item.checked) },
      { label: "发送测试通知", click: () => sendTestNotification() },
      { type: "separator" },
      { label: "退出广职课表", click: () => { isQuitting = true; app.quit(); } }
    ]);
    tray.setContextMenu(menu);
    tray.on("click", () => showMainWindow());
    updateTrayTooltip();
  } catch {}
}

function sendTestNotification() {
  const next = findNextClassSummary(saved);
  const title = next ? `测试提醒 · 下节课（${next.label} ${next.start}）` : "广职课表 · 通知测试";
  const body = next
    ? `${next.lesson.Name}\n时间：${next.start}${next.end ? "–" + next.end : ""}\n地点：${next.lesson.Room || "地点待定"}\n实际提醒仅在上课前 30 分钟内弹出一次。`
    : "系统通知工作正常。正式提醒仅在每节课开始前 30 分钟内弹出一次，不打扰其余时间。";
  const ok = fireOsNotification(title, body);
  emitToast(ok ? "ok" : "warn", ok ? "已发送系统测试通知，请查看系统右下角通知栏。" : "当前系统环境不支持或已关闭应用通知权限。");
  publish();
}

function notifyIfTimetableChanged(prevSnap, nextSnap, diff = diffTimetables(prevSnap, nextSnap)) {
  if (!diff.changed) return;
  emitToast("warn", `${diff.title}：${diff.lines[0]}${diff.count > 1 ? ` 等 ${diff.count} 处` : ""}`);
  if (notifyConfig.enabled) {
    fireOsNotification(diff.title, diff.summary);
  }
}

function schoolSessionAuthenticated() {
  return shareConfig.mode !== "shared" && Boolean(client?.hasCredentials) && !credentialsRejected && !needsLogin && credState.state === "verified";
}

function buildState() {
  const isShared = shareConfig.mode === "shared" && Boolean(shareConfig.subscribeUrl);
  const schoolAuthenticated = schoolSessionAuthenticated();
  return {
    snapshot: schoolAuthenticated && !saved?.Student?.IsShared ? saved : null,
    schoolAuthenticated,
    supportsSchoolChanges: true,
    loading: busy,
    login: !isShared && needsLogin,
    status,
    updated: saved ? formatUpdated(saved.Saved) : "",
    account: client ? client.savedUsername : "",
    student: schoolAuthenticated && !saved?.Student?.IsShared ? (saved?.Student || null) : null,
    hasCredentials: client ? client.hasCredentials : false,
    intranet: isShared
      ? { state: "shared", latencyMs: 0, message: "公网共享模式 · 无需连接校园内网" }
      : intranet,
    credState: isShared
      ? { state: "shared", message: `已免登录订阅：${shareConfig.sharedBy || shareConfig.className || "共享课表"}` }
      : credState,
    share: {
      mode: isShared ? "shared" : "account",
      publishEnabled: Boolean(shareConfig.publishEnabled && shareConfig.publishUrl),
      publishUrl: shareConfig.publishUrl || "",
      publishUpdatedAt: formatUpdated(shareConfig.publishUpdatedAt),
      publishError: shareConfig.publishError || "",
      hideName: shareConfig.hideName !== false,
      appearance: shareConfig.appearance || null,
      subscribeUrl: shareConfig.subscribeUrl || "",
      subscribeUpdatedAt: formatUpdated(shareConfig.subscribeUpdatedAt),
      sharedBy: shareConfig.sharedBy || "",
      className: shareConfig.className || "",
      busy: shareBusy,
      error: shareError
    },
    toast,
    notify: {
      enabled: notifyConfig.enabled,
      closeToTray: notifyConfig.closeToTray,
      closeAction: notifyConfig.closeAction || "ask",
      autoStart: notifyConfig.autoStart,
      desktopWidget: Boolean(widgetWin && !widgetWin.isDestroyed()),
      platform: "desktop"
    },
    update: buildUpdateState(),
    chaoxing: publicCxState(),
    termConfig: publicTermConfig(),
    auth: {
      busy: authBusy,
      error: authError,
      captcha: captchaImage,
      nonce: loginNonce
    }
  };
}

function publish() {
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.send("gz:state", buildState());
  } catch {}
}

async function checkIntranetNow() {
  if (!client || shareConfig.mode === "shared") {
    publish();
    return;
  }
  intranet = { state: "checking", latencyMs: 0, message: "正在检测校园内网连通性…" };
  publish();
  try {
    const res = await client.probeIntranet(3500);
    intranet = res.ok
      ? { state: "ok", latencyMs: res.latencyMs, message: res.message }
      : { state: "offline", latencyMs: res.latencyMs, message: res.message };
  } catch (err) {
    intranet = { state: "offline", latencyMs: 0, message: "内网检测失败：" + (err?.message || "网络异常") };
  }
  publish();
}

async function fetchWithAutoRelogin(current, revision, termTarget = null) {
  const ensureCurrent = () => { if (revision !== schoolAuthRevision) throw new Error("教务会话已更新"); };
  try {
    const data = await current.fetchTimetable(termTarget || undefined);
    ensureCurrent();
    intranet = { state: "ok", latencyMs: intranet.latencyMs || 1, message: "校园内网已连通" };
    credState = { state: "verified", message: "账号密码验证通过" };
    return data;
  } catch (err) {
    ensureCurrent();
    if (!(err instanceof SignInRequired)) throw err;
    if (!current.hasCredentials || credentialsRejected) throw err;
  }
  const login = await current.relogin();
  ensureCurrent();
  intranet = { state: "ok", latencyMs: intranet.latencyMs || 1, message: "校园内网已连通" };
  if (login.status === "ok") {
    credState = { state: "verified", message: "账号密码验证通过" };
    try { current.persistSession(); } catch {}
    return await current.fetchTimetable(termTarget || undefined);
  }
  credentialsRejected = true;
  credState = login.status === "needCaptcha"
    ? { state: "captcha", message: login.message || "教务系统要求输入验证码" }
    : { state: "invalid", message: login.message || "账号或密码不正确，请重新登录" };
  const reason = login.message
    ? `${login.message} 请在软件内重新登录。`
    : "已保存的教务账号验证未通过，请重新登录。";
  throw new SignInRequired(reason, true);
}

async function pushSharedUpdateIfNeeded(snapshot) {
  if (shareConfig.mode !== "account" || !shareConfig.publishEnabled || !shareConfig.publishKey) return;
  try {
    const payload = buildSharedPayload(snapshot, { hideName: shareConfig.hideName, appearance:shareConfig.appearance });
    const digest = sharePayloadDigest(payload);
    // 课表内容未变化时不重复推送，避免无谓消耗 Cloudflare KV 免费写入额度
    if (digest && digest === shareConfig.publishHash && shareConfig.publishUrl) return;
    const res = await publishShared(shareConfig.publishKey, payload, { token: shareConfig.publishToken });
    shareConfig.publishUrl = res.url;
    shareConfig.publishUpdatedAt = res.updatedAt;
    shareConfig.publishHash = digest;
    shareConfig.publishError = "";
    persistShareConfig();
  } catch (err) {
    shareConfig.publishError = "公网共享推送失败：" + (err?.message || "公网不可达");
    persistShareConfig();
  }
}

async function syncShared() {
  if (busy || shareBusy) return;
  busy = true;
  status = "正在从公网共享链接拉取最新课表…";
  publish();
  try {
    const res = await fetchShared(shareConfig.subscribeUrl);
    lastSharedAutoSyncMs = Date.now();
    const prevSnap = saved;
    persistTimetable(res.snapshot);
    saved = res.snapshot;
    notifyIfTimetableChanged(prevSnap, saved);
    checkReminders();
    shareConfig.subscribeUpdatedAt = res.updatedAt;
    shareConfig.sharedBy = res.sharedBy;
    shareConfig.className = res.className;
    shareError = "";
    persistShareConfig();
    status = "已从公网共享课表同步 · 每 1 小时自动检查更新";
  } catch (err) {
    const msg = err?.message || "公网共享链接拉取失败";
    shareError = msg;
    status = saved
      ? `共享课表拉取失败（${msg}），当前显示本地离线缓存。`
      : `共享课表拉取失败：${msg}`;
  } finally {
    busy = false;
    publish();
  }
}

async function sync(isAuto = false) {
  if (busy || authBusy || !client) return;
  if (isAuto && autoSyncPaused) return;
  if (!isAuto) autoSyncPaused = false;
    if (shareConfig.mode === "shared" && shareConfig.subscribeUrl) {
      if (isAuto && Date.now() - lastSharedAutoSyncMs < 60 * 60 * 1000) return;
      await syncShared();
      return;
    }
  if (!client.hasCredentials) { needsLogin = true; publish(); return; }
  const revision = schoolAuthRevision;
  const current = client;
  busy = true;
  status = "正在连接校园内网获取课表…";
  publish();
  try {
    const resolution = activeTermResolution();
    let targetTerm = resolution?.term || null;
    let requestedKey = targetTerm ? `${targetTerm.xnm}|${targetTerm.xqm}` : "";
    let next = await fetchWithAutoRelogin(current, revision, targetTerm ? { xnm: targetTerm.xnm, xqm: targetTerm.xqm } : null);
    if (revision !== schoolAuthRevision) return;
    if (next.TermOptions && typeof next.TermOptions === "object") {
      const merged = mergeOptions(termConfig, next.TermOptions);
      if (JSON.stringify(merged) !== JSON.stringify(termConfig)) {
        termConfig = merged;
        persistTermConfig();
      }
      // Learning the portal's real semester codes (e.g. 3/12 instead of 1/2) may change the
      // target; refetch once when the resolved semester differs from what came back.
      const published = publishedTermKeys();
      if (next.TermKey && Array.isArray(next.Lessons) && next.Lessons.length) published.add(String(next.TermKey));
      const retry = resolveTerm(termConfig, beijingDate(), {
        portalDefaultKey: String(next.DefaultTermKey || saved?.DefaultTermKey || ""),
        published
      });
      const retryKey = retry?.term ? `${retry.term.xnm}|${retry.term.xqm}` : "";
      if (retryKey && retryKey !== requestedKey && retryKey !== String(next.TermKey || "")) {
        targetTerm = retry.term;
        requestedKey = retryKey;
        next = await fetchWithAutoRelogin(current, revision, { xnm: targetTerm.xnm, xqm: targetTerm.xqm });
        if (revision !== schoolAuthRevision) return;
        if (next.TermOptions && typeof next.TermOptions === "object") {
          const mergedAgain = mergeOptions(termConfig, next.TermOptions);
          if (JSON.stringify(mergedAgain) !== JSON.stringify(termConfig)) {
            termConfig = mergedAgain;
            persistTermConfig();
          }
        }
      }
    }
    const prevSnap = saved;
    // Only learn dates from the term we actually requested. Seeding the portal's
    // default term during a fallback would record its calendar under the wrong
    // semester and lock auto-matching to an unpublished timetable.
    if (next.TermKey && next.TermKey === requestedKey) {
      const beforeSeed = JSON.stringify(termConfig);
      termConfig = seedTermFromSnapshot(termConfig, next);
      if (JSON.stringify(termConfig) !== beforeSeed) persistTermConfig();
    }
    if (saved && next.Term === saved.Term && saved.Clock) {
      if (!next.Clock.Monday && saved.Clock.Monday) next.Clock.Monday = saved.Clock.Monday;
      if (saved.Clock.Bells) {
        for (const [k, v] of Object.entries(saved.Clock.Bells)) {
          if (!next.Clock.Bells[k]) next.Clock.Bells[k] = v;
          else if (v) {
            if (!next.Clock.Bells[k].Group && v.Group) next.Clock.Bells[k].Group = v.Group;
            if (!next.Clock.Bells[k].Part && v.Part) next.Clock.Bells[k].Part = v.Part;
          }
        }
      }
    }
    const matchedTerm = next.TermKey ? termEntryForKey(next.TermKey) : null;
    if (matchedTerm) applyTermToSnapshot(next, matchedTerm);
    if (requestedKey && next.TermKey && next.TermKey !== requestedKey && prevSnap?.TermKey !== next.TermKey) {
      const wanted = targetTerm?.name || requestedKey;
      emitToast("warn", `教务系统未提供 ${wanted}，已加载默认学期课表。`);
    } else if (matchedTerm && next.TermKey === requestedKey && Array.isArray(next.Lessons) && next.Lessons.length === 0 && prevSnap?.TermKey !== next.TermKey) {
      emitToast("info", `${matchedTerm.name} 暂未发布课表，教务返回了空课表。`);
    }
    const diff = diffTimetables(prevSnap, next);
    next.SchoolChanges = recordSchoolChanges(prevSnap, next, diff);
    persistTimetable(next);
    saved = next;
    if (next.TermKey) {
      termCache[next.TermKey] = next;
      persistTermCache();
    }
    needsLogin = false;
    notifyIfTimetableChanged(prevSnap, saved, diff);
    checkReminders();
    status = "已同步 · 每 1 小时自动检查调课";
    try { client.persistSession(); } catch { status = "课表已更新，但会话缓存写入失败。"; }
    await pushSharedUpdateIfNeeded(next);
    if (revision === schoolAuthRevision) syncCxCoursesInBg().catch(() => {});
  } catch (err) {
    if (revision !== schoolAuthRevision) return;
    if (err instanceof SignInRequired) {
      needsLogin = true;
      intranet = { state: "ok", latencyMs: intranet.latencyMs || 1, message: "校园内网已连通" };
      if (!err.credentialsRejected) {
        credState = client.hasCredentials
          ? { state: "invalid", message: "登录状态已失效，请重新登录" }
          : { state: "none", message: "尚未登录教务账号" };
      }
      status = err.message || "校园内网已连通，请登录教务账号。";
    } else if (err instanceof NetworkError) {
      intranet = {
        state: "offline",
        latencyMs: 0,
        message: err.code === "TIMEOUT" ? "连接校园内网超时（172.20.1.12 无响应）" : "未连接到校园内网（无法访问 172.20.1.12）"
      };
      status = saved
        ? "未连接校园内网 · 当前显示本地离线缓存课表，连网后自动同步。"
        : "未连接校园内网 · 请先连接校园 Wi-Fi，再登录教务账号。";
    } else {
      const msg = err && err.message ? err.message : "同步过程发生未知错误";
      status = saved ? `同步失败（${msg}），仍显示本地缓存课表。` : `同步失败：${msg}`;
      emitToast("error", msg);
    }
  } finally {
    if (revision === schoolAuthRevision) {
      busy = false;
      refreshDesktopWidget();
      updateTrayTooltip();
      publish();
    }
  }
}

async function loginAndSync(payload) {
  if (authBusy || !client) return;
  const username = String(payload?.username || "").trim();
  const password = String(payload?.password || "");
  const captcha = String(payload?.captcha || "").trim();
  // An in-flight sync should not be able to write into the next login’s cookie jar.
  if (busy) client = new SchoolClient(store, { baseUrl });
  const current = client;
  const revision = ++schoolAuthRevision;
  busy = false;

  authBusy = true;
  authError = "";
  publish();
  try {
    const result = await current.login(username, password, captcha, true);
    if (revision !== schoolAuthRevision) return;
    intranet = { state: "ok", latencyMs: intranet.latencyMs || 1, message: "校园内网已连通" };
    if (result.status === "ok") {
      if (current.savedUsername.toLowerCase() !== username.toLowerCase() || saved?.Student?.IsShared) {
        saved = null;
        clearTermCache();
        store.remove("timetable.bin");
        removePlainCache("timetable.cache.json");
      }
      current.saveCredentials(username, password);
      try { client.persistSession(); } catch {}
      shareConfig.mode = "account";
      persistShareConfig();
      credentialsRejected = false;
      needsLogin = false;
      credState = { state: "verified", message: "账号密码验证通过" };
      authError = "";
      captchaImage = "";
      authBusy = false;
      loginNonce++;
      emitToast("ok", "教务账号验证成功，正在同步最新课表。");
      publish();
      await sync();
      return;
    }
    authError = result.message || "账号或密码不正确，请检查后重试。";
    captchaImage = result.status === "needCaptcha" ? (result.captchaImage || "") : "";
    credState = result.status === "needCaptcha"
      ? { state: "captcha", message: authError }
      : { state: "invalid", message: authError };
  } catch (err) {
    if (revision !== schoolAuthRevision) return;
    if (err instanceof NetworkError) {
      intranet = { state: "offline", latencyMs: 0, message: "未连接到校园内网（无法访问 172.20.1.12）" };
      authError = err.code === "TIMEOUT" ? "连接校园内网超时，请确认已连校园 Wi-Fi 后重试。" : "无法连接校园内网（172.20.1.12），请确认已连校园网。";
    } else {
      authError = err && err.message ? err.message : "登录时出现异常，请稍后重试。";
    }
  } finally {
    if (revision === schoolAuthRevision && authBusy) {
      authBusy = false;
      publish();
    }
  }
}

async function startShare(payload) {
  if (shareBusy) return;
  if (!saved || !Array.isArray(saved.Lessons) || saved.Lessons.length === 0) {
    shareError = "当前还没有课表数据可共享，请先登录教务同步一次课表。";
    publish();
    return;
  }
  shareBusy = true;
  shareError = "";
  publish();
  try {
    const hideName = payload && typeof payload.hideName === "boolean" ? payload.hideName : shareConfig.hideName;
    const key = shareConfig.publishKey || createShareKey();
    const token = shareConfig.publishToken || createShareToken();
    const appearance=payload?.appearance||shareConfig.appearance;
    const data = buildSharedPayload(saved, { hideName, appearance });
    const digest = sharePayloadDigest(data);
    const res = await publishShared(key, data, { token });
    shareConfig.publishEnabled = true;
    shareConfig.publishKey = res.key;
    shareConfig.publishToken = token;
    shareConfig.publishUrl = res.url;
    shareConfig.publishUpdatedAt = res.updatedAt;
    shareConfig.publishHash = digest;
    shareConfig.publishError = "";
    shareConfig.hideName = hideName;
    shareConfig.appearance = appearance;
    persistShareConfig();
    emitToast("ok", "公网共享课表已开启！复制链接发给同班同学即可免登录同步。");
  } catch (err) {
    shareError = err?.message || "开启公网共享失败，请检查公网连接。";
    emitToast("error", shareError);
  } finally {
    shareBusy = false;
    publish();
  }
}

async function stopShare() {
  if (shareBusy) return;
  shareBusy = true;
  shareError = "";
  publish();
  try {
    if (shareConfig.publishKey) await deleteShared(shareConfig.publishKey, { token: shareConfig.publishToken });
    shareConfig.publishEnabled = false;
    shareConfig.publishKey = "";
    shareConfig.publishToken = "";
    shareConfig.publishUrl = "";
    shareConfig.publishUpdatedAt = "";
    shareConfig.publishHash = "";
    shareConfig.publishError = "";
    persistShareConfig();
    emitToast("info", "已停止共享并清除公网共享数据。");
  } catch (err) {
    shareError = err?.message || "停止共享时出错。";
  } finally {
    shareBusy = false;
    publish();
  }
}

async function subscribeShare(payload) {
  if (shareBusy) return;
  const rawUrl = String(payload?.url || "").trim();
  shareBusy = true;
  shareError = "";
  publish();
  try {
    const res = await fetchShared(rawUrl);
    persistTimetable(res.snapshot);
    saved = res.snapshot;
    checkReminders();
    shareConfig.mode = "shared";
    shareConfig.subscribeUrl = res.url;
    shareConfig.subscribeUpdatedAt = res.updatedAt;
    shareConfig.sharedBy = res.sharedBy;
    shareConfig.className = res.className;
    persistShareConfig();
    autoSyncPaused = false;
    needsLogin = false;
    status = "已订阅公网共享课表 · 每 1 小时自动检查更新（无需校园网）";
    emitToast("ok", `已成功订阅「${res.sharedBy}」的课表，后续将通过公网自动同步！`);
  } catch (err) {
    shareError = err?.message || "导入共享链接失败，请检查链接和公网连接。";
    emitToast("error", shareError);
  } finally {
    shareBusy = false;
    publish();
  }
}

function unsubscribeShare() {
  if (shareBusy) return;
  shareConfig.mode = "account";
  shareConfig.subscribeUrl = "";
  shareConfig.subscribeUpdatedAt = "";
  shareConfig.sharedBy = "";
  shareConfig.className = "";
  shareError = "";
  persistShareConfig();
  if (!client.hasCredentials) {
    saved = null;
    store.remove("timetable.bin");
    removePlainCache("timetable.cache.json");
    needsLogin = true;
    credState = { state: "none", message: "尚未登录教务账号" };
    status = "已退出共享订阅，可登录自己的教务账号或导入其他共享链接。";
  } else {
    status = "已切回个人教务账号模式。";
  }
  emitToast("info", "已退出共享课表订阅。");
  publish();
  if (client.hasCredentials) sync();
}

async function refreshCaptcha() {
  if (authBusy || !client) return;
  try {
    const img = await client.refreshCaptcha();
    if (img) {
      captchaImage = img;
      publish();
    } else {
      authError = "验证码刷新失败，请重试。";
      publish();
    }
  } catch {
    authError = "无法获取验证码图片，请确认校园内网连接。";
    publish();
  }
}

function clearTimetable() {
  if (busy || authBusy || !client) return;
  clearTermCache();
  store.remove("timetable.bin");
  removePlainCache("timetable.cache.json");
  removePlainCache("notified.cache.json");
  notifiedSet.clear();
  saved = null;
  autoSyncPaused = true;
  if (shareConfig.mode === "shared") {
    shareConfig.mode = "account";
    shareConfig.subscribeUrl = "";
    shareConfig.subscribeUpdatedAt = "";
    shareConfig.sharedBy = "";
    shareConfig.className = "";
    shareError = "";
    persistShareConfig();
    if (!client.hasCredentials) {
      needsLogin = true;
      credState = { state: "none", message: "尚未登录教务账号" };
    }
  }
  updateTrayTooltip();
  status = client.hasCredentials
    ? "本地课表已清空，点击右上角「同步」可随时重新拉取。"
    : "本地课表已清空，请登录教务账号或导入共享链接。";
  emitToast("info", "已清空本地课表数据。");
  publish();
}

function logout() {
  if (!client) return;
  ++schoolAuthRevision;
  authBusy = false;
  busy = false;
  if (shareConfig.publishEnabled && shareConfig.publishKey) {
    deleteShared(shareConfig.publishKey, { token: shareConfig.publishToken }).catch(() => {});
  }
  cxClient = null;
  cxClientAcct = "";
  client.clearAuth();
  client = new SchoolClient(store, { baseUrl });
  clearTermCache();
  store.remove("timetable.bin");
  removePlainCache("timetable.cache.json");
  removePlainCache("notified.cache.json");
  notifiedSet.clear();
  shareConfig.mode = "account";
  shareConfig.publishEnabled = false;
  shareConfig.publishKey = "";
  shareConfig.publishToken = "";
  shareConfig.publishUrl = "";
  shareConfig.publishUpdatedAt = "";
  shareConfig.publishError = "";
  shareConfig.subscribeUrl = "";
  shareConfig.subscribeUpdatedAt = "";
  shareConfig.sharedBy = "";
  shareConfig.className = "";
  shareError = "";
  persistShareConfig();
  saved = null;
  autoSyncPaused = false;
  needsLogin = true;
  credentialsRejected = false;
  credState = { state: "none", message: "尚未登录教务账号" };
  authError = "";
  captchaImage = "";
  loginNonce++;
  updateTrayTooltip();
  refreshDesktopWidget();
  status = "已退出登录，本机保存的账号密码与课表缓存已清除。";
  emitToast("info", "已退出登录并清除本地账号与课表缓存。");
  publish();
}

function safeRun(fn) {
  return (...args) => {
    try {
      const ret = fn(...args);
      if (ret && typeof ret.catch === "function") {
        ret.catch(err => {
          emitToast("error", "操作出现异常：" + (err?.message || "未知错误"));
          publish();
        });
      }
    } catch (err) {
      emitToast("error", "操作出现异常：" + (err?.message || "未知错误"));
      publish();
    }
  };
}

process.on("uncaughtException", err => {
  emitToast("error", "程序捕获到未处理异常：" + (err?.message || "未知错误"));
  publish();
});
process.on("unhandledRejection", err => {
  emitToast("error", "后台任务异常：" + (err?.message || String(err || "未知错误")));
  publish();
});

function createWindow() {
  if (process.platform === "darwin") {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: "广职课表",
        submenu: [
          { role: "about", label: "关于广职课表" },
          { type: "separator" },
          { role: "hide", label: "隐藏" },
          { role: "hideOthers", label: "隐藏其他" },
          { role: "unhide", label: "显示全部" },
          { type: "separator" },
          { role: "quit", label: "退出广职课表" }
        ]
      },
      {
        label: "编辑",
        submenu: [
          { role: "undo", label: "撤销" },
          { role: "redo", label: "重做" },
          { type: "separator" },
          { role: "cut", label: "剪切" },
          { role: "copy", label: "复制" },
          { role: "paste", label: "粘贴" },
          { role: "selectAll", label: "全选" }
        ]
      },
      {
        label: "窗口",
        submenu: [
          { role: "minimize", label: "最小化" },
          { role: "close", label: "关闭窗口" }
        ]
      }
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  const savedIconImg = getActiveAppIconImage();
  const iconPath = savedIconImg || path.join(__dirname, "..", "assets", process.platform === "win32" ? "icon.ico" : "icon.png");
  if (process.platform === "darwin" && savedIconImg && app.dock && typeof app.dock.setIcon === "function") {
    try { app.dock.setIcon(savedIconImg); } catch {}
  }
  win = new BrowserWindow({
    width: 1060,
    height: 740,
    minWidth: 380,
    minHeight: 480,
    title: "广职课表",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0b0d12" : "#f4f6fb",
    show: !headlessTest && !startHidden,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged
    }
  });

  win.webContents.session.setPermissionRequestHandler((_, permission, callback) => {
    callback(permission === "geolocation" || permission === "notifications");
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  const htmlPath = path.join(__dirname, "..", "ui", "bundle.html");
  win.loadFile(htmlPath);

  win.on("close", e => {
    if (isQuitting || headlessTest) return;
    const action = notifyConfig.closeAction || "ask";
    if (action === "tray") {
      e.preventDefault();
      if (!tray) setupTray();
      win.hide();
      return;
    }
    if (action === "quit") {
      isQuitting = true;
      return;
    }
    e.preventDefault();
    try {
      win.webContents.send("gz:closePrompt");
    } catch {
      isQuitting = true;
      app.quit();
    }
  });

  win.on("closed", () => {
    win = null;
  });
}

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("second-instance", () => {
  showMainWindow();
});

app.on("activate", () => {
  if (!win || win.isDestroyed()) createWindow();
  else showMainWindow();
});

app.whenReady().then(() => {
  dataDir = testDir || path.join(app.getPath("userData"), "data");
  fs.mkdirSync(dataDir, { recursive: true });
  store = new SecureStore(dataDir, safeStorage);
  client = new SchoolClient(store, { baseUrl });
  loadShareConfig();
  loadNotifyConfig();
  loadUpdateConfig();
  loadTermConfig();
  loadTermCache();
  saved = loadTimetable();
  if (shareConfig.mode === "shared") { shareConfig.mode = "account"; persistShareConfig(); }
  const startupTerm = activeTermResolution()?.term || null;
  if (startupTerm?.key) {
    const cached = termCache[startupTerm.key];
    if (cached) saved = JSON.parse(JSON.stringify(cached));
    else if (saved?.TermKey && saved.TermKey !== startupTerm.key) saved = null;
    if (saved) applyTermToSnapshot(saved, startupTerm);
  }
  const cachedStudent = String(saved?.Student?.Id || "").trim().toLowerCase();
  if (!client.hasCredentials || saved?.Student?.IsShared || (cachedStudent && cachedStudent !== client.savedUsername.toLowerCase())) saved = null;
  needsLogin = !client.hasCredentials;
  if (client.hasCredentials) {
    credState = { state: "verified", message: `已保存账号 ${client.savedUsername}` };
  }
  if (saved) {
    status = shareConfig.mode === "shared"
      ? "已加载本地缓存（公网共享模式），正在检查更新…"
      : "已加载本地缓存课表，正在连接教务系统…";
  }

  ipcMain.on("gz:ready", safeRun(async () => {
    publish();
    if (shareConfig.mode !== "shared") checkIntranetNow();
    await sync();
  }));
  ipcMain.on("gz:sync", safeRun(() => sync(false)));
  ipcMain.on("gz:online", safeRun(() => {
    if (shareConfig.mode === "shared" || (!needsLogin && !authBusy)) sync(true);
    else checkIntranetNow();
  }));
  ipcMain.on("gz:checkIntranet", safeRun(() => checkIntranetNow()));
  ipcMain.on("gz:login", safeRun((_, payload) => loginAndSync(payload)));
  ipcMain.on("gz:refreshCaptcha", safeRun(() => refreshCaptcha()));
  ipcMain.on("gz:cancelLogin", safeRun(() => {
    client.clearPendingLogin();
    authError = "";
    captchaImage = "";
    publish();
  }));
  ipcMain.on("gz:logout", safeRun(() => logout()));
  ipcMain.on("gz:clearTimetable", safeRun(() => clearTimetable()));
  ipcMain.on("gz:updateTermConfig", safeRun((_, payload) => updateTermConfig(payload)));
  ipcMain.on("gz:startShare", safeRun((_, payload) => startShare(payload)));
  ipcMain.on("gz:stopShare", safeRun(() => stopShare()));
  ipcMain.on("gz:subscribeShare", safeRun((_, payload) => subscribeShare(payload)));
  ipcMain.on("gz:unsubscribeShare", safeRun(() => unsubscribeShare()));
  ipcMain.on("gz:updateNotify", safeRun((_, payload) => {
    if (payload && typeof payload === "object") {
      if (typeof payload.enabled === "boolean") notifyConfig.enabled = payload.enabled;
      if (["ask", "tray", "quit"].includes(payload.closeAction)) {
        notifyConfig.closeAction = payload.closeAction;
        notifyConfig.closeToTray = payload.closeAction === "tray";
      } else if (typeof payload.closeToTray === "boolean") {
        notifyConfig.closeToTray = payload.closeToTray;
      }
      if (typeof payload.autoStart === "boolean") {
        notifyConfig.autoStart = payload.autoStart;
        applyAutoStart(notifyConfig.autoStart);
      }
      persistNotifyConfig();
      checkReminders();
      publish();
    }
  }));
  ipcMain.on("gz:resolveClose", safeRun((_, payload) => {
    const act = payload?.action === "tray" ? "tray" : "quit";
    if (payload?.remember) {
      notifyConfig.closeAction = act;
      notifyConfig.closeToTray = act === "tray";
      persistNotifyConfig();
      publish();
    }
    if (act === "tray") {
      if (!tray) setupTray();
      if (win && !win.isDestroyed()) win.hide();
    } else {
      isQuitting = true;
      if (timer) { clearInterval(timer); timer = null; }
      if (reminderTimer) { clearInterval(reminderTimer); reminderTimer = null; }
      if (tray) { try { tray.destroy(); } catch {} tray = null; }
      app.quit();
    }
  }));
  ipcMain.on("gz:testNotify", safeRun(() => sendTestNotification()));
  ipcMain.on("gz:checkUpdate", safeRun(() => runUpdateCheck(true)));
  ipcMain.on("gz:installUpdate", safeRun(() => installUpdateNow()));
  ipcMain.on("gz:ignoreUpdate", safeRun((_, ver) => {
    const v = String(ver || "").trim().replace(/^[vV]/, "");
    if (v) {
      updateConfig.ignoredVersion = v;
      persistUpdateConfig();
      emitToast("info", `已忽略 v${v} 版本提醒，下次发布更高版本时再通知你。`);
      publish();
    }
  }));
  ipcMain.on("gz:openUpdateUrl", safeRun((_, url) => {
    if (isAllowedUpdateUrl(url)) shell.openExternal(String(url));
  }));
  ipcMain.on("gz:openCampusHelp", safeRun(() => shell.openExternal("http://172.20.1.12/jwglxt/")));
  ipcMain.on("gz:copyText", safeRun((_, text) => {
    try { clipboard.writeText(String(text || "")); } catch {}
  }));
  ipcMain.on("gz:toggleDesktopWidget", safeRun((_, on) => { toggleDesktopWidget(Boolean(on)); }));
  ipcMain.on("gz:clearToast", safeRun(() => { toast = null; publish(); }));
  ipcMain.on("gz:setAppIcon", safeRun((_, payload) => {
    const presetId = String(payload?.presetId || "default").trim();
    const dataUrl = String(payload?.dataUrl || "").trim();
    const savePath = getSavedAppIconPath();
    if (presetId === "default" && !dataUrl) {
      try { if (fs.existsSync(savePath)) fs.unlinkSync(savePath); } catch {}
      applyDesktopAppIcon(getActiveAppIconImage());
      emitToast("ok", "已恢复默认应用图标。");
      publish();
      return;
    }
    if (dataUrl.startsWith("data:image/")) {
      try {
        const img = nativeImage.createFromDataURL(dataUrl);
        if (!img || img.isEmpty()) throw new Error("无效图标数据");
        const pngBuf = img.resize({ width: 256, height: 256 }).toPNG();
        fs.writeFileSync(savePath, pngBuf);
        applyDesktopAppIcon(nativeImage.createFromBuffer(pngBuf));
        emitToast("ok", "应用图标已即时切换（任务栏与托盘已更新）。");
        publish();
      } catch {
        emitToast("error", "应用图标切换失败，请换一张图片重试。");
        publish();
      }
    }
  }));

  ipcMain.handle("gz:cxGetState", async () => ({ ok: true, state: publicCxState() }));
  ipcMain.handle("gz:cxLogin", async (_, payload) => {
    try {
      const phone = String(payload?.phone || "").trim();
      const password = String(payload?.password || "");
      const fresh = createChaoxingClient({ fetchImpl: getCxFetch() });
      const loginRes = await fresh.login({ phone, password });
      const courses = await fresh.getCourses().catch(() => []);
      cxClient = fresh;
      cxClientAcct = currentCxAccountKey();
      saveCxSession({
        phone,
        password,
        uid: loginRes.uid,
        cookies: fresh.getCookies(),
        courses,
        updatedAt: Date.now()
      });
      publish();
      return { ok: true, state: publicCxState() };
    } catch (err) {
      return { ok: false, error: err?.message || "学习通登录失败" };
    }
  });
  ipcMain.handle("gz:cxLogout", async () => {
    saveCxSession(null);
    publish();
    return { ok: true, state: publicCxState() };
  });
  ipcMain.handle("gz:cxSyncCourses", async () => {
    try {
      const courses = await withCxAutoRelogin((c) => c.getCourses());
      const s = loadCxSession();
      if (s) {
        saveCxSession({ ...s, cookies: cxClient.getCookies(), courses, updatedAt: Date.now() });
      }
      publish();
      return { ok: true, state: publicCxState() };
    } catch (err) {
      return { ok: false, error: err?.message || "同步学习通课程失败" };
    }
  });
  ipcMain.handle("gz:cxCourseDetail", async (_, payload) => {
    try {
      const detail = await withCxAutoRelogin((c) => c.getCourseDetail(payload || {}));
      return detail;
    } catch (err) {
      return { ok: false, error: err?.message || "获取课程进度与任务失败" };
    }
  });
  ipcMain.handle("gz:cxCourseMaterials", async (_, payload) => {
    try {
      const res = await withCxAutoRelogin((c) => c.getCourseMaterials(payload || {}));
      return res;
    } catch (err) {
      return { ok: false, error: err?.message || "获取目录资料失败" };
    }
  });
  ipcMain.handle("gz:cxTaskDetail", async (_, payload) => {
    try {
      const res = await withCxAutoRelogin((c) => c.getTaskDetail(payload || {}));
      return res;
    } catch (err) {
      return { ok: false, error: err?.message || "获取任务详情失败" };
    }
  });
  ipcMain.handle("gz:cxReadFile", async (_, payload) => {
    try {
      const res = await withCxAutoRelogin((c) => c.readFileText(payload || {}));
      return res;
    } catch (err) {
      return { ok: false, error: err?.message || "读取学习通文件失败" };
    }
  });
  ipcMain.handle("gz:cxDownloadFile", async (_, payload) => {
    try {
      const res = await withCxAutoRelogin((c) => c.downloadFileBase64(payload || {}));
      return res;
    } catch (err) {
      return { ok: false, error: err?.message || "拉取学习通文件失败" };
    }
  });
  ipcMain.handle("gz:saveBinaryFile", async (_, payload) => {
    try {
      const name = String(payload?.filename || "文档.docx").replace(/[<>:"/\\|?*]+/g, "_");
      const b64 = String(payload?.base64 || "");
      if (!b64) return { ok: false, error: "文件内容为空" };
      const res = await dialog.showSaveDialog(win || undefined, {
        title: "保存 Word 文档",
        defaultPath: path.join(app.getPath("downloads"), name),
        filters: [{ name: "Word 文档", extensions: ["docx"] }, { name: "所有文件", extensions: ["*"] }]
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(res.filePath, Buffer.from(b64, "base64"));
      shell.showItemInFolder(res.filePath);
      return { ok: true, filePath: res.filePath };
    } catch (err) {
      return { ok: false, error: err?.message || "保存文件失败" };
    }
  });

  createWindow();
  setupTray();
  checkReminders();
  setTimeout(() => { runUpdateCheck(false).catch(() => {}); }, 6000);

  timer = setInterval(() => {
    if (shareConfig.mode === "shared" || (!needsLogin && !authBusy)) {
      sync(true).catch(() => {});
    }
  }, pollMs);

  reminderTimer = setInterval(() => {
    checkAutoTermBoundary();
    checkReminders();
  }, 20000);

  powerMonitor.on("resume", () => {
    checkAutoTermBoundary();
    checkReminders();
    if (shareConfig.mode === "shared" || (!needsLogin && !authBusy)) {
      sync(true).catch(() => {});
    }
  });
});

app.on("window-all-closed", () => {
  if (isQuitting || headlessTest || !tray || !notifyConfig.closeToTray || !notifyConfig.enabled) {
    if (timer) clearInterval(timer);
    if (reminderTimer) clearInterval(reminderTimer);
    if (tray) tray.destroy();
    app.quit();
  }
});
