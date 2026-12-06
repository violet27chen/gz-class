"use strict";

const fs = require("node:fs");
const path = require("node:path");

const UPDATE_API_URL = "https://class.violet27chen.com/api/update";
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
    macArm64: remote?.macArm64 || null,
    macX64: remote?.macX64 || null,
    linuxDeb: remote?.linuxDeb || null,
    linuxRpm: remote?.linuxRpm || null,
    android: remote?.android || null
  };
}

async function fetchLatestUpdate(transport = null) {
  if (typeof transport === "function") {
    const r = await transport(UPDATE_API_URL, { method: "GET", headers: { Accept: "application/json" } });
    if (!r || r.status < 200 || r.status >= 300) {
      throw new Error(`检查更新失败（HTTP ${r ? r.status : 0}）`);
    }
    const data = JSON.parse(await r.text());
    if (!data || !data.ok) throw new Error(data?.error || "暂未获取到发布版本信息");
    return data;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(UPDATE_API_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`检查更新服务返回 HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !data.ok) throw new Error(data?.error || "暂未获取到发布版本信息");
    return data;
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

async function downloadUpdateBinary(url, destPath, { onProgress, minBytes = 1024 * 1024, expectedHeader = "MZ" } = {}) {
  if (!isAllowedUpdateAssetUrl(url)) {
    throw new Error("非法更新下载地址");
  }
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 5 * 60 * 1000);
  try {
    const res = await fetch(url, {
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
  AUTO_CHECK_INTERVAL_MS,
  parseSemver,
  compareSemver,
  shouldRunAutoCheck,
  evaluateUpdateState,
  fetchLatestUpdate,
  isAllowedUpdateAssetUrl,
  detectWindowsInstallMode,
  resolvePortableTarget,
  buildWindowsReplaceScript,
  downloadUpdateBinary
};
