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

async function uploadAsset(releaseId, filePath) {
  const assetName = path.basename(filePath);
  const stat = fs.statSync(filePath);
  const size = stat.size;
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
  console.log(`[CNB] Uploaded & verified: ${assetName}`);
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

  const files = fs.readdirSync(absDir)
    .map((f) => path.join(absDir, f))
    .filter((p) => fs.statSync(p).isFile())
    .sort();

  for (const f of files) {
    await uploadAsset(releaseId, f);
  }
  console.log(`[CNB] Sync complete: https://cnb.cool/${CNB_REPO}/-/releases/tag/${encodeURIComponent(TAG)}`);
}

main().catch((err) => {
  console.error("[CNB] Release sync error:", err?.message || err);
  process.exit(1);
});
