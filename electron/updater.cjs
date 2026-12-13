"use strict";

const fs = require("node:fs");
const path = require("node:path");

const UPDATE_API_URL = "https://class.violet27chen.com/api/update";
const CNB_REPO = "comfyui27/gz-class";
const GITHUB_REPO = "violet27chen/gz-class";
const CNB_LATEST_URL = `https://cnb.cool/${CNB_REPO}/-/releases/latest`;
const AUTO_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000; // 自动静默检查最短间隔：12 小时

function parseSemver(raw) {
  const clean = String(raw || "").trim().replace(/^[vV]/, "").split("-")[0];
  const parts = clean.split(".");
  if (!parts.length || !/^\d+$/.test(parts[0])) return null;
  const nums = [0, 0, 0];
  for (let i = 0; i < 3 && i < parts.length; i++) {
    if (!/^\d+$/.test(parts[i])) return null;
    nums[i] = parseInt(parts[i], 10);
  }
  return nums;
}

// 严格 SemVer 三段整数比较：a > b 返回 1，a < b 返回 -1，相等或无效返回 0
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function shouldRunAutoCheck(lastAutoCheckAt, nowMs = Date.now(), intervalMs = AUTO_CHECK_INTERVAL_MS) {
  const prev = Number(lastAutoCheckAt || 0);
  if (!Number.isFinite(prev) || prev <= 0) return true;
  return (nowMs - prev) >= intervalMs;
}

// 决定是否应该展示更新徽标：严格满足 latest > current 且未被用户忽略该版本
function evaluateUpdateState(currentVersion, remote, ignoredVersion = "") {
  const cur = String(currentVersion || "").trim().replace(/^[vV]/, "");
  const latest = String(remote?.version || "").trim().replace(/^[vV]/, "");
  const hasNew = Boolean(latest && compareSemver(latest, cur) > 0);
  const ignored = Boolean(hasNew && ignoredVersion && compareSemver(latest, ignoredVersion) === 0);
  return {
    currentVersion: cur,
    latestVersion: latest,
    hasUpdate: hasNew,
    showBadge: hasNew && !ignored,
    ignored,
    notes: String(remote?.notes || ""),
    publishedAt: String(remote?.publishedAt || ""),
    htmlUrl: String(remote?.htmlUrl || ""),
    windows: remote?.windows || null,
    windowsSetup: remote?.windowsSetup || null,
    windowsArm64: remote?.windowsArm64 || null,
    windowsArm64Setup: remote?.windowsArm64Setup || null,
    windowsIa32: remote?.windowsIa32 || null,
    macArm64: remote?.macArm64 || null,
    macX64: remote?.macX64 || null,
    macArm64Zip: remote?.macArm64Zip || null,
    macX64Zip: remote?.macX64Zip || null,
    linuxDeb: remote?.linuxDeb || null,
    linuxArm64Deb: remote?.linuxArm64Deb || null,
    linuxRpm: remote?.linuxRpm || null,
    linuxArm64Rpm: remote?.linuxArm64Rpm || null,
    linuxAppImage: remote?.linuxAppImage || null,
    linuxArm64AppImage: remote?.linuxArm64AppImage || null,
    fnos: remote?.fnos || null,
    android: remote?.android || null
  };
}

function extractChangelogForTag(markdown, tag) {
  const text = String(markdown || "").replace(/\r\n/g, "\n");
  const ver = String(tag || "").trim().replace(/^[vV]/, "");
  if (!text || !ver) return "";
  const escaped = ver.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headRe = new RegExp(`^##\\s+v?${escaped}(?:\\b|\\s|$)`, "i");
  const lines = text.split("\n");
  let collecting = false;
  const out = [];
  for (const line of lines) {
    if (!collecting) {
      if (headRe.test(line)) collecting = true;
    } else {
      if (/^##\s+/.test(line)) break;
      out.push(line);
    }
  }
  return out.join("\n").trim().slice(0, 4000);
}

function parseSha256SumsAssetNames(text) {
  const names = [];
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^[0-9a-fA-F]{32,128}\s+\*?(.+)$/);
    if (m && m[1]) names.push(m[1].trim());
  }
  return names;
}

function buildCnbReleasePayload(tag, assetNames = [], notes = "") {
  const cleanTag = String(tag || "").trim();
  const version = cleanTag.replace(/^[vV]/, "");
  const names = Array.isArray(assetNames) && assetNames.length ? assetNames : [
    `guangzhi-schedule-${cleanTag}-android.apk`,
    `guangzhi-schedule-${cleanTag}-win-x64-portable.exe`,
    `guangzhi-schedule-${cleanTag}-win-x64-setup.exe`,
    `guangzhi-schedule-${cleanTag}-win-x64.msi`,
    `guangzhi-schedule-${cleanTag}-win-arm64-portable.exe`,
    `guangzhi-schedule-${cleanTag}-win-arm64-setup.exe`,
    `guangzhi-schedule-${cleanTag}-win-ia32-portable.exe`,
    `guangzhi-schedule-${cleanTag}-mac-arm64.dmg`,
    `guangzhi-schedule-${cleanTag}-mac-x64.dmg`,
    `guangzhi-schedule-${cleanTag}-mac-arm64.zip`,
    `guangzhi-schedule-${cleanTag}-mac-x64.zip`,
    `guangzhi-schedule-${cleanTag}-linux-x64.deb`,
    `guangzhi-schedule-${cleanTag}-linux-arm64.deb`,
    `guangzhi-schedule-${cleanTag}-linux-x64.rpm`,
    `guangzhi-schedule-${cleanTag}-linux-arm64.rpm`,
    `guangzhi-schedule-${cleanTag}-linux-x64.AppImage`,
    `guangzhi-schedule-${cleanTag}-linux-arm64.AppImage`,
    `guangzhi-schedule-${cleanTag}-fnos-all.fpk`
  ];
  const isArm64 = (l) => /arm64|aarch64/.test(l);
  const isIa32 = (l) => /ia32|win32|x86(?!_64)/.test(l);
  const isX64OrDefault = (l) => !isArm64(l) && !isIa32(l);
  const find = (fn) => names.find((n) => typeof n === "string" && fn(n.toLowerCase())) || "";
  const apk = find((l) => l.endsWith(".apk"));
  const msi = find((l) => l.endsWith(".msi"));
  const exeSetup = find((l) => l.endsWith(".exe") && isX64OrDefault(l) && /setup|installer/.test(l))
    || find((l) => l.endsWith(".exe") && /setup|installer/.test(l));
  const exePortable = find((l) => l.endsWith(".exe") && isX64OrDefault(l) && /portable/.test(l))
    || find((l) => l.endsWith(".exe") && isX64OrDefault(l) && !/setup|installer/.test(l))
    || find((l) => l.endsWith(".exe") && /portable/.test(l))
    || find((l) => l.endsWith(".exe"));
  const exeArm64Setup = find((l) => l.endsWith(".exe") && isArm64(l) && /setup|installer/.test(l));
  const exeArm64Portable = find((l) => l.endsWith(".exe") && isArm64(l) && /portable/.test(l))
    || find((l) => l.endsWith(".exe") && isArm64(l) && !/setup|installer/.test(l));
  const exeIa32Portable = find((l) => l.endsWith(".exe") && isIa32(l) && /portable/.test(l))
    || find((l) => l.endsWith(".exe") && isIa32(l));
  const macArm64 = find((l) => l.endsWith(".dmg") && isArm64(l)) || find((l) => l.endsWith(".dmg"));
  const macX64 = find((l) => l.endsWith(".dmg") && /x64|x86_64|intel/.test(l));
  const macArm64Zip = find((l) => l.endsWith(".zip") && /mac|darwin/.test(l) && isArm64(l));
  const macX64Zip = find((l) => l.endsWith(".zip") && /mac|darwin/.test(l) && /x64|x86_64|intel/.test(l));
  const linuxDeb = find((l) => l.endsWith(".deb") && isX64OrDefault(l)) || find((l) => l.endsWith(".deb"));
  const linuxArm64Deb = find((l) => l.endsWith(".deb") && isArm64(l));
  const linuxRpm = find((l) => l.endsWith(".rpm") && isX64OrDefault(l)) || find((l) => l.endsWith(".rpm"));
  const linuxArm64Rpm = find((l) => l.endsWith(".rpm") && isArm64(l));
  const linuxAppImage = find((l) => l.endsWith(".appimage") && isX64OrDefault(l)) || find((l) => l.endsWith(".appimage"));
  const linuxArm64AppImage = find((l) => l.endsWith(".appimage") && isArm64(l));
  const fnos = find((l) => l.endsWith("-fnos-all.fpk")) || find((l) => l.endsWith(".fpk"));

  const wrap = (fileName) => fileName ? {
    name: fileName,
    size: 0,
    url: `https://cnb.cool/${CNB_REPO}/-/releases/download/${encodeURIComponent(cleanTag)}/${encodeURIComponent(fileName)}`,
    cnbUrl: `https://cnb.cool/${CNB_REPO}/-/releases/download/${encodeURIComponent(cleanTag)}/${encodeURIComponent(fileName)}`,
    directUrl: `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(cleanTag)}/${encodeURIComponent(fileName)}`
  } : null;

  return {
    ok: true,
    source: "cnb",
    version,
    tag: cleanTag,
    name: `广职课表 ${cleanTag}`,
    publishedAt: "",
    notes: String(notes || ""),
    htmlUrl: `https://cnb.cool/${CNB_REPO}/-/releases/tag/${encodeURIComponent(cleanTag)}`,
    android: wrap(apk),
    windows: wrap(exePortable),
    windowsSetup: wrap(exeSetup),
    windowsMsi: wrap(msi),
    windowsArm64: wrap(exeArm64Portable),
    windowsArm64Setup: wrap(exeArm64Setup),
    windowsIa32: wrap(exeIa32Portable),
    macArm64: wrap(macArm64),
    macX64: wrap(macX64),
    macArm64Zip: wrap(macArm64Zip),
    macX64Zip: wrap(macX64Zip),
    linuxDeb: wrap(linuxDeb),
    linuxArm64Deb: wrap(linuxArm64Deb),
    linuxRpm: wrap(linuxRpm),
    linuxArm64Rpm: wrap(linuxArm64Rpm),
    linuxAppImage: wrap(linuxAppImage),
    linuxArm64AppImage: wrap(linuxArm64AppImage),
    fnos: wrap(fnos)
  };
}

async function fetchTextWithTimeout(fetchImpl, url, ms = 4500, parentSignal = null) {
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort();
  if (parentSignal) {
    if (parentSignal.aborted) ctrl.abort();
    else parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": "guangzhi-schedule-updater/1.0" },
      signal: ctrl.signal
    });
    if (!res.ok) return "";
    return await res.text();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener("abort", onParentAbort);
  }
}

async function fetchLatestUpdateFromCnb(fetchImpl = fetch, signal = null) {
  const latestRes = await fetchImpl(CNB_LATEST_URL, {
    method: "GET",
    redirect: "manual",
    headers: { "User-Agent": "guangzhi-schedule-updater/1.0" },
    signal
  });
  let tag = "";
  const loc = latestRes.headers?.get?.("location") || "";
  const locMatch = loc.match(/\/releases\/tag\/([^/?#]+)/);
  if (locMatch) {
    tag = decodeURIComponent(locMatch[1]);
  } else if (latestRes.url) {
    const urlMatch = String(latestRes.url).match(/\/releases\/tag\/([^/?#]+)/);
    if (urlMatch) tag = decodeURIComponent(urlMatch[1]);
  }
  if (!tag) {
    throw new Error(`国内 CNB 源暂未返回版本标签（HTTP ${latestRes.status || 0}）`);
  }
  const encTag = encodeURIComponent(tag);
  const [sumsText, changelogText] = await Promise.all([
    fetchTextWithTimeout(fetchImpl, `https://cnb.cool/${CNB_REPO}/-/releases/download/${encTag}/SHA256SUMS.txt`, 4500, signal),
    fetchTextWithTimeout(fetchImpl, `https://cnb.cool/${CNB_REPO}/-/git/raw/${encTag}/CHANGELOG.md`, 4500, signal)
  ]);
  const assetNames = parseSha256SumsAssetNames(sumsText);
  const notes = extractChangelogForTag(changelogText, tag);
  return buildCnbReleasePayload(tag, assetNames, notes);
}

async function fetchLatestUpdateFromWorker(fetchImpl = fetch, signal = null) {
  const res = await fetchImpl(UPDATE_API_URL, {
    method: "GET",
    headers: { Accept: "application/json", "User-Agent": "guangzhi-schedule-updater/1.0" },
    signal
  });
  if (!res.ok) throw new Error(`检查更新服务返回 HTTP ${res.status}`);
  const data = await res.json();
  if (!data || !data.ok) throw new Error(data?.error || "暂未获取到发布版本信息");
  return data;
}

async function fetchLatestUpdate(transportOrOpts = null) {
  if (typeof transportOrOpts === "function") {
    const r = await transportOrOpts(UPDATE_API_URL, { method: "GET", headers: { Accept: "application/json" } });
    if (!r || r.status < 200 || r.status >= 300) {
      throw new Error(`检查更新失败（HTTP ${r ? r.status : 0}）`);
    }
    const data = JSON.parse(await r.text());
    if (!data || !data.ok) throw new Error(data?.error || "暂未获取到发布版本信息");
    return data;
  }

  const opts = (transportOrOpts && typeof transportOrOpts === "object") ? transportOrOpts : {};
  const fetchImpl = typeof opts.fetchImpl === "function" ? opts.fetchImpl : fetch;
  const timeoutMs = Math.max(3000, Number(opts.timeoutMs) || 12000);

  // 双源竞速：腾讯云 CNB 国内源与 Cloudflare Worker 并行请求，谁先返回有效版本直接采纳并取消慢通道
  const ctrlCnb = new AbortController();
  const ctrlWorker = new AbortController();
  const timer = setTimeout(() => {
    ctrlCnb.abort();
    ctrlWorker.abort();
  }, timeoutMs);

  const raceCnb = fetchLatestUpdateFromCnb(fetchImpl, ctrlCnb.signal).then((d) => {
    ctrlWorker.abort();
    return d;
  });
  const raceWorker = fetchLatestUpdateFromWorker(fetchImpl, ctrlWorker.signal).then((d) => {
    ctrlCnb.abort();
    return d;
  });

  try {
    return await Promise.any([raceCnb, raceWorker]);
  } catch (aggErr) {
    const errs = Array.isArray(aggErr?.errors) ? aggErr.errors : [aggErr];
    const allAborted = errs.every((e) => e?.name === "AbortError" || /abort|timeout/i.test(String(e?.message || "")));
    if (allAborted) {
      throw new Error("检查更新超时，请确认网络连接正常后重试");
    }
    throw new Error("无法连接更新服务（国内 CNB 与主通道均不可达），请检查网络后重试");
  } finally {
    clearTimeout(timer);
  }
}

function isAllowedUpdateAssetUrl(url) {
  const u = String(url || "").trim();
  return u.startsWith("https://class.violet27chen.com/")
    || u.startsWith("https://cnb.cool/comfyui27/gz-class/")
    || u.startsWith("https://github.com/violet27chen/gz-class/");
}

function detectWindowsInstallMode(execPath = process.execPath, env = process.env) {
  const portable = String(env?.PORTABLE_EXECUTABLE_FILE || "").trim();
  if (portable && /\.exe$/i.test(portable)) return "portable";
  const cur = String(execPath || "").trim();
  if (!cur || !/\.exe$/i.test(cur)) return "dev";
  const base = path.win32.basename(cur).toLowerCase();
  if (base === "electron.exe" || base === "node.exe") return "dev";
  return "nsis";
}

function resolvePortableTarget(execPath = process.execPath, env = process.env) {
  const portable = String(env?.PORTABLE_EXECUTABLE_FILE || "").trim();
  if (portable && /\.exe$/i.test(portable)) return portable;
  const cur = String(execPath || "").trim();
  if (!cur || !/\.exe$/i.test(cur)) return null;
  const base = path.win32.basename(cur).toLowerCase();
  if (base === "electron.exe" || base === "node.exe") return null;
  return cur;
}

function escapePsSingle(s) {
  return String(s || "").replace(/'/g, "''");
}

function buildWindowsReplaceScript({ pid, targetExe, stagedExe }) {
  const p = Number(pid) || 0;
  const tgt = escapePsSingle(targetExe);
  const src = escapePsSingle(stagedExe);
  return [
    "$ErrorActionPreference = 'Stop'",
    `$targetPid = ${p}`,
    `$target = '${tgt}'`,
    `$staged = '${src}'`,
    "$backup = $target + '.old'",
    "for ($i = 0; $i -lt 80; $i++) {",
    "  if ($targetPid -le 0) { break }",
    "  $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue",
    "  if (-not $proc) { break }",
    "  Start-Sleep -Milliseconds 250",
    "}",
    "Start-Sleep -Milliseconds 600",
    "$replaced = $false",
    "for ($try = 0; $try -lt 30; $try++) {",
    "  try {",
    "    if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }",
    "    if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination $backup -Force }",
    "    Move-Item -LiteralPath $staged -Destination $target -Force",
    "    $replaced = $true",
    "    break",
    "  } catch {",
    "    if ((-not (Test-Path -LiteralPath $target)) -and (Test-Path -LiteralPath $backup)) {",
    "      Move-Item -LiteralPath $backup -Destination $target -Force -ErrorAction SilentlyContinue",
    "    }",
    "    Start-Sleep -Milliseconds 500",
    "  }",
    "}",
    "if ($replaced) {",
    "  if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }",
    "  Start-Process -FilePath $target",
    "}",
    "Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue",
    ""
  ].join("\r\n");
}

async function downloadUpdateBinary(url, destPath, { onProgress, minBytes = 1024 * 1024, expectedHeader = "MZ", fetchImpl = fetch } = {}) {
  if (!isAllowedUpdateAssetUrl(url)) {
    throw new Error("非法更新下载地址");
  }
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 5 * 60 * 1000);
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      headers: { "User-Agent": "guangzhi-schedule-updater/1.0" },
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`下载安装包失败（HTTP ${res.status}）`);
    const total = Number(res.headers.get("content-length") || 0);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const tmpPath = destPath + ".part";
    const out = fs.createWriteStream(tmpPath);
    let downloaded = 0;
    let headerChecked = !expectedHeader;
    let firstChunk = Buffer.alloc(0);
    try {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        if (!headerChecked) {
          firstChunk = Buffer.concat([firstChunk, buf]);
          if (firstChunk.length >= expectedHeader.length) {
            if (firstChunk.subarray(0, expectedHeader.length).toString("ascii") !== expectedHeader) {
              throw new Error("下载内容不是有效的 Windows 安装程序，请稍后重试");
            }
            headerChecked = true;
          }
        }
        downloaded += buf.length;
        await new Promise((resolve, reject) => {
          if (!out.write(buf)) out.once("drain", resolve);
          else resolve();
          out.once("error", reject);
        });
        if (onProgress) onProgress({ downloaded, total });
      }
      await new Promise((resolve, reject) => {
        out.on("finish", resolve);
        out.on("error", reject);
        out.end();
      });
    } catch (e) {
      try { out.destroy(); } catch {}
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
      throw e;
    }
    if (downloaded < minBytes) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
      throw new Error("安装包下载不完整，请重试");
    }
    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    fs.renameSync(tmpPath, destPath);
    return { path: destPath, size: downloaded };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = {
  UPDATE_API_URL,
  CNB_LATEST_URL,
  AUTO_CHECK_INTERVAL_MS,
  parseSemver,
  compareSemver,
  shouldRunAutoCheck,
  evaluateUpdateState,
  extractChangelogForTag,
  parseSha256SumsAssetNames,
  fetchLatestUpdateFromCnb,
  fetchLatestUpdate,
  isAllowedUpdateAssetUrl,
  detectWindowsInstallMode,
  resolvePortableTarget,
  buildWindowsReplaceScript,
  downloadUpdateBinary
};
