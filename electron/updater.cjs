"use strict";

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

module.exports = {
  UPDATE_API_URL,
  AUTO_CHECK_INTERVAL_MS,
  parseSemver,
  compareSemver,
  shouldRunAutoCheck,
  evaluateUpdateState,
  fetchLatestUpdate
};
