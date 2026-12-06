"use strict";

const fs = require("node:fs");
const path = require("node:path");

const API_BASE = "https://api.cnb.cool";
const CNB_TOKEN = String(process.env.CNB_TOKEN || "").trim();
const CNB_REPO = String(process.env.CNB_REPO || "comfyui27/gz-class").trim().replace(/^\/+|\/+$/g, "");
const TAG = String(process.env.TAG || process.argv[2] || "").trim();
const TARGET_COMMITISH = String(process.env.TARGET_COMMITISH || process.env.GITHUB_SHA || "main").trim();
const RELEASE_NAME = String(process.env.RELEASE_NAME || `广职课表 ${TAG}`).trim();
const PRERELEASE = String(process.env.PRERELEASE || "").toLowerCase() === "true";
const BODY_FILE = String(process.env.BODY_FILE || "release-notes.md").trim();
const ASSETS_DIR = String(process.env.ASSETS_DIR || "release-assets").trim();

function apiHeaders(extra = {}) {
  return {
    Accept: "application/vnd.cnb.api+json",
    Authorization: `Bearer ${CNB_TOKEN}`,
    "User-Agent": "guangzhi-schedule-cnb-sync/1.0",
    ...extra
  };
}

async function apiJson(method, endpoint, body = null) {
  const url = endpoint.startsWith("http") ? endpoint : `${API_BASE}/${CNB_REPO}${endpoint}`;
  const headers = apiHeaders(body !== null ? { "Content-Type": "application/json" } : {});
  const res = await fetch(url, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, ok: res.ok, data, text };
}

async function ensureRelease(tag, name, bodyText) {
  const getRes = await apiJson("GET", `/-/releases/tags/${encodeURIComponent(tag)}`);
  if (getRes.ok && getRes.data && getRes.data.id) {
    const id = getRes.data.id;
    console.log(`[CNB] Found existing release id=${id} for tag ${tag}, updating metadata...`);
    const patchRes = await apiJson("PATCH", `/-/releases/${encodeURIComponent(id)}`, {
      name,
      body: bodyText,
      prerelease: PRERELEASE
    });
    if (!patchRes.ok) {
      throw new Error(`CNB PATCH release failed (HTTP ${patchRes.status}): ${patchRes.text.slice(0, 300)}`);
    }
    return id;
  }

  console.log(`[CNB] Creating release for tag ${tag}...`);
  const payload = {
    tag_name: tag,
    target_commitish: TARGET_COMMITISH,
    name,
    body: bodyText,
    draft: false,
    prerelease: PRERELEASE,
    make_latest: PRERELEASE ? "false" : "true"
  };
  let createRes = await apiJson("POST", "/-/releases", payload);
  if (!createRes.ok && createRes.status === 400) {
    // Fallback in case make_latest field type differs across CNB API versions
    delete payload.make_latest;
    createRes = await apiJson("POST", "/-/releases", payload);
  }
  if (!createRes.ok || !createRes.data || !createRes.data.id) {
    throw new Error(`CNB POST release failed (HTTP ${createRes.status}): ${createRes.text.slice(0, 300)}`);
  }
  return createRes.data.id;
}

async function uploadAssetOnce(releaseId, filePath) {
  const assetName = path.basename(filePath);
  const stat = fs.statSync(filePath);
  const size = stat.size;
  const t0 = Date.now();
  console.log(`[CNB] Uploading ${assetName} (${(size / 1024 / 1024).toFixed(2)} MB)...`);

  const urlRes = await apiJson("POST", `/-/releases/${encodeURIComponent(releaseId)}/asset-upload-url`, {
    asset_name: assetName,
    size,
    overwrite: true
  });
  if (!urlRes.ok || !urlRes.data || !urlRes.data.upload_url) {
    throw new Error(`CNB asset-upload-url failed for ${assetName} (HTTP ${urlRes.status}): ${urlRes.text.slice(0, 300)}`);
  }

  const { upload_url: uploadUrl, verify_url: verifyUrl } = urlRes.data;

  // Step 2: PUT binary to pre-signed COS upload URL WITHOUT Authorization header
  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(size)
    },
    body: fs.createReadStream(filePath),
    duplex: "half"
  });
  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => "");
    throw new Error(`CNB PUT upload failed for ${assetName} (HTTP ${putRes.status}): ${errText.slice(0, 300)}`);
  }

  // Step 3: Confirm & persist permanently (ttl=0) WITH Authorization header
  if (verifyUrl) {
    const sep = verifyUrl.includes("?") ? "&" : "?";
    const fullVerify = verifyUrl.startsWith("http")
      ? `${verifyUrl}${sep}ttl=0`
      : `${API_BASE}${verifyUrl}${sep}ttl=0`;
    const confirmRes = await fetch(fullVerify, {
      method: "POST",
      headers: apiHeaders()
    });
    if (!confirmRes.ok) {
      const errText = await confirmRes.text().catch(() => "");
      throw new Error(`CNB verify upload failed for ${assetName} (HTTP ${confirmRes.status}): ${errText.slice(0, 300)}`);
    }
  }
  const sec = Math.max(0.1, (Date.now() - t0) / 1000);
  const mbps = (size / 1024 / 1024 / sec).toFixed(2);
  console.log(`[CNB] Uploaded & verified: ${assetName} (${sec.toFixed(1)}s, ${mbps} MB/s)`);
}

async function uploadAsset(releaseId, filePath) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await uploadAssetOnce(releaseId, filePath);
      return;
    } catch (err) {
      if (attempt >= maxAttempts) throw err;
      console.warn(`[CNB] Retry ${attempt}/${maxAttempts - 1} for ${path.basename(filePath)}: ${err?.message || err}`);
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}

async function runPool(items, concurrency, workerFn) {
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      await workerFn(items[idx]);
    }
  });
  await Promise.all(workers);
}

async function main() {
  if (!CNB_TOKEN) {
    console.log("[CNB] CNB_TOKEN secret is not configured; skipping CNB Release sync.");
    return;
  }
  if (!TAG) {
    throw new Error("TAG is required for CNB Release sync.");
  }

  const bodyText = BODY_FILE && fs.existsSync(BODY_FILE)
    ? fs.readFileSync(BODY_FILE, "utf8").trim()
    : `广职课表 ${TAG}`;

  const releaseId = await ensureRelease(TAG, RELEASE_NAME, bodyText);
  const absDir = path.resolve(ASSETS_DIR);
  if (!fs.existsSync(absDir)) {
    throw new Error(`Assets directory not found: ${absDir}`);
  }

  // 大文件优先调度 + 4 路并发上传，最大化跨国链路吞吐并缩短尾部耗时
  const files = fs.readdirSync(absDir)
    .map((f) => path.join(absDir, f))
    .filter((p) => fs.statSync(p).isFile())
    .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);

  const concurrency = Math.max(1, Math.min(10, Number(process.env.CNB_UPLOAD_CONCURRENCY) || 8));
  const tStart = Date.now();
  await runPool(files, concurrency, (f) => uploadAsset(releaseId, f));
  const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);
  console.log(`[CNB] Sync complete in ${totalSec}s (${files.length} files, ${concurrency}x parallel): https://cnb.cool/${CNB_REPO}/-/releases/tag/${encodeURIComponent(TAG)}`);
}

main().catch((err) => {
  console.error("[CNB] Release sync error:", err?.message || err);
  process.exit(1);
});
