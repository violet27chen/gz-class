// 自动更新元数据拉取（GitHub API + Web/Atom 兜底）与 CNB 国内高速 302 分流
import { CNB_REPO, CORS_HEADERS, DOMAIN, GITHUB_REPO, getEdgeCache, json } from "./common.js";

function updateMetaCacheRequest() {
  return new Request(`${DOMAIN}/__edge_cache/update/latest`, { method: "GET" });
}

async function fetchWithTimeout(url, opts = {}, ms = 4500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function stripHtmlTags(html) {
  return String(html || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h[1-6]|div)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchLatestViaWebFallback() {
  const latestRes = await fetchWithTimeout(`https://github.com/${GITHUB_REPO}/releases/latest`, {
    redirect: "manual",
    headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
  }, 4500);
  const loc = latestRes.headers.get("location") || "";
  const tagMatch = loc.match(/\/releases\/tag\/([^/?#]+)/);
  if (!tagMatch) {
    return { ok: true, version: "", tag: "", publishedAt: "", notes: "", htmlUrl: `https://github.com/${GITHUB_REPO}/releases`, android: null, windows: null };
  }
  const tag = decodeURIComponent(tagMatch[1]);
  const version = tag.replace(/^[vV]/, "");

  const [assetsRes, atomRes] = await Promise.all([
    fetchWithTimeout(`https://github.com/${GITHUB_REPO}/releases/expanded_assets/${encodeURIComponent(tag)}`, {
      headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
    }, 4500).catch(() => ({ ok: false })),
    fetchWithTimeout(`https://github.com/${GITHUB_REPO}/releases.atom`, {
      headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
    }, 4500).catch(() => ({ ok: false }))
  ]);

  let apkUrl = "", exePortableUrl = "", exeSetupUrl = "", exeAnyUrl = "", msiUrl = "";
  let exeArm64PortableUrl = "", exeArm64SetupUrl = "", exeIa32PortableUrl = "";
  let macArm64Url = "", macX64Url = "", macArm64ZipUrl = "", macX64ZipUrl = "";
  let linuxDebUrl = "", linuxArm64DebUrl = "", linuxRpmUrl = "", linuxArm64RpmUrl = "";
  let linuxAppImageUrl = "", linuxArm64AppImageUrl = "";
  let fnosUrl = "";
  if (assetsRes.ok) {
    const html = await assetsRes.text();
    const re = new RegExp(`href="(\\/${GITHUB_REPO.replace("/", "\\/")}\\/releases\\/download\\/[^"]+)"`, "g");
    for (const m of html.matchAll(re)) {
      const full = `https://github.com${m[1]}`;
      const low = full.toLowerCase();
      const isArm64 = /arm64|aarch64/i.test(low);
      const isIa32 = /ia32|win32|x86(?!_64)/i.test(low);
      if (!apkUrl && low.endsWith(".apk")) apkUrl = full;
      if (!msiUrl && low.endsWith(".msi")) msiUrl = full;
      if (low.endsWith(".exe")) {
        if (isArm64) {
          if (/setup|installer/i.test(low)) { if (!exeArm64SetupUrl) exeArm64SetupUrl = full; }
          else if (!exeArm64PortableUrl || /portable/i.test(low)) exeArm64PortableUrl = full;
        } else if (isIa32) {
          if (!exeIa32PortableUrl || /portable/i.test(low)) exeIa32PortableUrl = full;
        } else {
          if (!exeAnyUrl) exeAnyUrl = full;
          if (/setup|installer/i.test(low)) {
            if (!exeSetupUrl) exeSetupUrl = full;
          } else if (/portable/i.test(low) || !exePortableUrl) {
            if (!exePortableUrl || /portable/i.test(low)) exePortableUrl = full;
          }
        }
      }
      if (low.endsWith(".dmg")) {
        if (isArm64 && !macArm64Url) macArm64Url = full;
        else if (/x64|x86_64|intel/i.test(low) && !macX64Url) macX64Url = full;
        else if (!macArm64Url) macArm64Url = full;
      }
      if (low.endsWith(".zip") && /mac|darwin/i.test(low)) {
        if (isArm64 && !macArm64ZipUrl) macArm64ZipUrl = full;
        else if (/x64|x86_64|intel/i.test(low) && !macX64ZipUrl) macX64ZipUrl = full;
      }
      if (low.endsWith(".deb")) {
        if (isArm64) { if (!linuxArm64DebUrl) linuxArm64DebUrl = full; }
        else if (!linuxDebUrl) linuxDebUrl = full;
      }
      if (low.endsWith(".rpm")) {
        if (isArm64) { if (!linuxArm64RpmUrl) linuxArm64RpmUrl = full; }
        else if (!linuxRpmUrl) linuxRpmUrl = full;
      }
      if (low.endsWith(".appimage")) {
        if (isArm64) { if (!linuxArm64AppImageUrl) linuxArm64AppImageUrl = full; }
        else if (!linuxAppImageUrl) linuxAppImageUrl = full;
      }
      if (low.endsWith("-fnos-all.fpk")) fnosUrl = full;
    }
  }
  const exeUrl = exePortableUrl || exeAnyUrl;

  let notes = "", publishedAt = "";
  if (atomRes.ok) {
    const xml = await atomRes.text();
    const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/);
    if (entryMatch) {
      const entry = entryMatch[1];
      const upd = entry.match(/<updated>([^<]+)<\/updated>/);
      if (upd) publishedAt = upd[1].trim();
      const body = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/);
      if (body) notes = stripHtmlTags(body[1]).slice(0, 4000);
    }
  }

  const mkFallback = (name, slug, directUrl) => directUrl ? {
    name,
    size: 0,
    url: `${DOMAIN}/api/download/${slug}?v=${encodeURIComponent(version)}`,
    directUrl
  } : null;

  return {
    ok: true,
    version,
    tag,
    name: `广职课表 ${tag}`,
    publishedAt,
    notes,
    htmlUrl: `https://github.com/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`,
    android: mkFallback(`广职课表-${tag}.apk`, "android", apkUrl),
    windows: mkFallback(`guangzhi-schedule-${tag}-win-x64-portable.exe`, "windows", exeUrl),
    windowsSetup: mkFallback(`guangzhi-schedule-${tag}-win-x64-setup.exe`, "windows-setup", exeSetupUrl),
    windowsMsi: mkFallback(`guangzhi-schedule-${tag}-win-x64.msi`, "windows-msi", msiUrl),
    windowsArm64: mkFallback(`guangzhi-schedule-${tag}-win-arm64-portable.exe`, "windows-arm64", exeArm64PortableUrl),
    windowsArm64Setup: mkFallback(`guangzhi-schedule-${tag}-win-arm64-setup.exe`, "windows-arm64-setup", exeArm64SetupUrl),
    windowsIa32: mkFallback(`guangzhi-schedule-${tag}-win-ia32-portable.exe`, "windows-ia32", exeIa32PortableUrl),
    macArm64: mkFallback(`guangzhi-schedule-${tag}-mac-arm64.dmg`, "mac-arm64", macArm64Url),
    macX64: mkFallback(`guangzhi-schedule-${tag}-mac-x64.dmg`, "mac-x64", macX64Url),
    macArm64Zip: mkFallback(`guangzhi-schedule-${tag}-mac-arm64.zip`, "mac-arm64-zip", macArm64ZipUrl),
    macX64Zip: mkFallback(`guangzhi-schedule-${tag}-mac-x64.zip`, "mac-x64-zip", macX64ZipUrl),
    linuxDeb: mkFallback(`guangzhi-schedule-${tag}-linux-x64.deb`, "linux-deb", linuxDebUrl),
    linuxArm64Deb: mkFallback(`guangzhi-schedule-${tag}-linux-arm64.deb`, "linux-arm64-deb", linuxArm64DebUrl),
    linuxRpm: mkFallback(`guangzhi-schedule-${tag}-linux-x64.rpm`, "linux-rpm", linuxRpmUrl),
    linuxArm64Rpm: mkFallback(`guangzhi-schedule-${tag}-linux-arm64.rpm`, "linux-arm64-rpm", linuxArm64RpmUrl),
    linuxAppImage: mkFallback(`guangzhi-schedule-${tag}-linux-x64.AppImage`, "linux-appimage", linuxAppImageUrl),
    linuxArm64AppImage: mkFallback(`guangzhi-schedule-${tag}-linux-arm64.AppImage`, "linux-arm64-appimage", linuxArm64AppImageUrl),
    fnos: mkFallback(`guangzhi-schedule-${tag}-fnos-all.fpk`, "fnos", fnosUrl)
  };
}

async function fetchLatestReleaseMeta(env, forceRefresh = false) {
  const cache = getEdgeCache();
  const cacheKey = updateMetaCacheRequest();
  if (cache && !forceRefresh) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return await hit.json();
    } catch {}
  }

  let payload = null;
  const headers = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "guangzhi-schedule-worker/1.0"
  };
  if (env && env.GITHUB_TOKEN) {
    headers["Authorization"] = `Bearer ${String(env.GITHUB_TOKEN).trim()}`;
  }

  try {
    const res = await fetchWithTimeout(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, { headers }, 4500);
    if (res.status === 404) {
      payload = { ok: true, version: "", tag: "", publishedAt: "", notes: "", htmlUrl: `https://github.com/${GITHUB_REPO}/releases`, android: null, windows: null };
    } else if (res.ok) {
      const rel = await res.json();
      const tag = String(rel?.tag_name || "").trim();
      const version = tag.replace(/^[vV]/, "");
      const assets = Array.isArray(rel?.assets) ? rel.assets : [];
      const isArm64Name = (n) => /arm64|aarch64/i.test(n);
      const isIa32Name = (n) => /ia32|win32|x86(?!_64)/i.test(n);
      const isX64OrDefault = (n) => !isArm64Name(n) && !isIa32Name(n);
      const apkAsset = assets.find(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".apk")) || null;
      const exeAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".exe"));
      const x64ExeAssets = exeAssets.filter(a => isX64OrDefault(a.name));
      const arm64ExeAssets = exeAssets.filter(a => isArm64Name(a.name));
      const ia32ExeAssets = exeAssets.filter(a => isIa32Name(a.name));
      const msiAsset = assets.find(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".msi")) || null;
      const exeSetupAsset = x64ExeAssets.find(a => /setup|installer/i.test(a.name)) || exeAssets.find(a => /setup|installer/i.test(a.name)) || null;
      const exeAsset = x64ExeAssets.find(a => /portable/i.test(a.name))
        || x64ExeAssets.find(a => !/setup|installer/i.test(a.name))
        || x64ExeAssets[0]
        || exeAssets[0]
        || null;
      const exeArm64SetupAsset = arm64ExeAssets.find(a => /setup|installer/i.test(a.name)) || null;
      const exeArm64Asset = arm64ExeAssets.find(a => /portable/i.test(a.name)) || arm64ExeAssets.find(a => !/setup|installer/i.test(a.name)) || null;
      const exeIa32Asset = ia32ExeAssets.find(a => /portable/i.test(a.name)) || ia32ExeAssets[0] || null;
      const dmgAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".dmg"));
      const macArm64Asset = dmgAssets.find(a => isArm64Name(a.name)) || dmgAssets[0] || null;
      const macX64Asset = dmgAssets.find(a => /x64|x86_64|intel/i.test(a.name)) || null;
      const macZipAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".zip") && /mac|darwin/i.test(a.name));
      const macArm64ZipAsset = macZipAssets.find(a => isArm64Name(a.name)) || null;
      const macX64ZipAsset = macZipAssets.find(a => /x64|x86_64|intel/i.test(a.name)) || null;
      const debAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".deb"));
      const linuxDebAsset = debAssets.find(a => isX64OrDefault(a.name)) || debAssets[0] || null;
      const linuxArm64DebAsset = debAssets.find(a => isArm64Name(a.name)) || null;
      const rpmAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".rpm"));
      const linuxRpmAsset = rpmAssets.find(a => isX64OrDefault(a.name)) || rpmAssets[0] || null;
      const linuxArm64RpmAsset = rpmAssets.find(a => isArm64Name(a.name)) || null;
      const appImageAssets = assets.filter(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith(".appimage"));
      const linuxAppImageAsset = appImageAssets.find(a => isX64OrDefault(a.name)) || appImageAssets[0] || null;
      const linuxArm64AppImageAsset = appImageAssets.find(a => isArm64Name(a.name)) || null;
      const fnosAsset = assets.find(a => typeof a?.name === "string" && a.name.toLowerCase().endsWith("-fnos-all.fpk")) || null;
      const checksumAsset = assets.find(a => typeof a?.name === "string" && /^sha256sums/i.test(a.name)) || null;
      const wrapAsset = (a, slug) => a ? {
        name: a.name,
        size: Number(a.size || 0),
        url: `${DOMAIN}/api/download/${slug}?v=${encodeURIComponent(version)}`,
        cnbUrl: tag && a.name ? `https://cnb.cool/${CNB_REPO}/-/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(a.name)}` : "",
        directUrl: String(a.browser_download_url || "")
      } : null;
      payload = {
        ok: true,
        version,
        tag,
        name: String(rel?.name || tag),
        publishedAt: String(rel?.published_at || ""),
        notes: String(rel?.body || "").slice(0, 4000),
        htmlUrl: String(rel?.html_url || `https://github.com/${GITHUB_REPO}/releases`),
        checksumsUrl: checksumAsset ? String(checksumAsset.browser_download_url || "") : "",
        android: wrapAsset(apkAsset, "android"),
        windows: wrapAsset(exeAsset, "windows"),
        windowsSetup: wrapAsset(exeSetupAsset, "windows-setup"),
        windowsMsi: wrapAsset(msiAsset, "windows-msi"),
        windowsArm64: wrapAsset(exeArm64Asset, "windows-arm64"),
        windowsArm64Setup: wrapAsset(exeArm64SetupAsset, "windows-arm64-setup"),
        windowsIa32: wrapAsset(exeIa32Asset, "windows-ia32"),
        macArm64: wrapAsset(macArm64Asset, "mac-arm64"),
        macX64: wrapAsset(macX64Asset, "mac-x64"),
        macArm64Zip: wrapAsset(macArm64ZipAsset, "mac-arm64-zip"),
        macX64Zip: wrapAsset(macX64ZipAsset, "mac-x64-zip"),
        linuxDeb: wrapAsset(linuxDebAsset, "linux-deb"),
        linuxArm64Deb: wrapAsset(linuxArm64DebAsset, "linux-arm64-deb"),
        linuxRpm: wrapAsset(linuxRpmAsset, "linux-rpm"),
        linuxArm64Rpm: wrapAsset(linuxArm64RpmAsset, "linux-arm64-rpm"),
        linuxAppImage: wrapAsset(linuxAppImageAsset, "linux-appimage"),
        linuxArm64AppImage: wrapAsset(linuxArm64AppImageAsset, "linux-arm64-appimage"),
        fnos: wrapAsset(fnosAsset, "fnos")
      };
    }
  } catch {}

  // Cloudflare 共享出口 IP 若命中 GitHub API 403 限流，无缝切换至无限流的 Releases Web/Atom 通道
  if (!payload) {
    payload = await fetchLatestViaWebFallback();
  }

  if (cache && payload && payload.version) {
    try {
      await cache.put(cacheKey, new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=900" }
      }));
    } catch {}
  }
  return payload;
}

export async function handleUpdateCheck(url, env) {
  const forceRefresh = url.searchParams.get("refresh") === "1";
  const meta = await fetchLatestReleaseMeta(env, forceRefresh);
  return json(meta, 200, { "Cache-Control": forceRefresh ? "no-store" : "public, max-age=300" });
}

export const DOWNLOAD_PLATFORMS = {
  "android": { field: "android", mime: "application/vnd.android.package-archive", ext: "android.apk", friendly: (v) => `广职课表-${v}.apk` },
  "windows": { field: "windows", mime: "application/octet-stream", ext: "win-x64-portable.exe", friendly: (v) => `广职课表-${v}-win-x64-Portable.exe` },
  "windows-setup": { field: "windowsSetup", fallback: "windows", mime: "application/octet-stream", ext: "win-x64-setup.exe", friendly: (v) => `广职课表-${v}-win-x64-Setup.exe` },
  "windows-msi": { field: "windowsMsi", fallback: "windowsSetup", mime: "application/x-msi", ext: "win-x64.msi", friendly: (v) => `广职课表-${v}-win-x64.msi` },
  "windows-arm64": { field: "windowsArm64", fallback: "windows", mime: "application/octet-stream", ext: "win-arm64-portable.exe", friendly: (v) => `广职课表-${v}-win-arm64-Portable.exe` },
  "windows-arm64-setup": { field: "windowsArm64Setup", fallback: "windowsArm64", mime: "application/octet-stream", ext: "win-arm64-setup.exe", friendly: (v) => `广职课表-${v}-win-arm64-Setup.exe` },
  "mac-arm64": { field: "macArm64", mime: "application/x-apple-diskimage", ext: "mac-arm64.dmg", friendly: (v) => `广职课表-${v}-mac-arm64.dmg` },
  "mac-x64": { field: "macX64", mime: "application/x-apple-diskimage", ext: "mac-x64.dmg", friendly: (v) => `广职课表-${v}-mac-x64.dmg` },
  "mac-arm64-zip": { field: "macArm64Zip", fallback: "macArm64", mime: "application/zip", ext: "mac-arm64.zip", friendly: (v) => `广职课表-${v}-mac-arm64.zip` },
  "mac-x64-zip": { field: "macX64Zip", fallback: "macX64", mime: "application/zip", ext: "mac-x64.zip", friendly: (v) => `广职课表-${v}-mac-x64.zip` },
  "linux-deb": { field: "linuxDeb", mime: "application/vnd.debian.binary-package", ext: "linux-x64.deb", friendly: (v) => `guangzhi-schedule-${v}-linux-x64.deb` },
  "linux-arm64-deb": { field: "linuxArm64Deb", mime: "application/vnd.debian.binary-package", ext: "linux-arm64.deb", friendly: (v) => `guangzhi-schedule-${v}-linux-arm64.deb` },
  "linux-rpm": { field: "linuxRpm", mime: "application/x-rpm", ext: "linux-x64.rpm", friendly: (v) => `guangzhi-schedule-${v}-linux-x64.rpm` },
  "linux-arm64-rpm": { field: "linuxArm64Rpm", mime: "application/x-rpm", ext: "linux-arm64.rpm", friendly: (v) => `guangzhi-schedule-${v}-linux-arm64.rpm` },
  "linux-appimage": { field: "linuxAppImage", mime: "application/octet-stream", ext: "linux-x64.AppImage", friendly: (v) => `guangzhi-schedule-${v}-linux-x64.AppImage` },
  "linux-arm64-appimage": { field: "linuxArm64AppImage", mime: "application/octet-stream", ext: "linux-arm64.AppImage", friendly: (v) => `guangzhi-schedule-${v}-linux-arm64.AppImage` },
  "fnos": { field: "fnos", mime: "application/octet-stream", ext: "fnos-all.fpk", friendly: (v) => `guangzhi-schedule-${v}-fnos-all.fpk` }
};

async function isCnbAssetReady(cnbUrl) {
  if (!cnbUrl || !cnbUrl.startsWith(`https://cnb.cool/${CNB_REPO}/-/releases/download/`)) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(cnbUrl, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "guangzhi-schedule-worker/1.0" },
      signal: ctrl.signal
    });
    return res.status === 200 || (res.status >= 301 && res.status <= 308);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function handleReleaseDownload(platform, method, env) {
  const spec = DOWNLOAD_PLATFORMS[platform];
  if (!spec) return json({ ok: false, error: "不支持的平台" }, 404);
  const meta = await fetchLatestReleaseMeta(env);
  const asset = meta[spec.field] || (spec.fallback ? meta[spec.fallback] : null);
  if (!asset || !asset.directUrl) {
    return json({ ok: false, error: "暂未找到对应平台的安装包" }, 404);
  }
  // 优先走 CNB 腾讯云国内高速直链（302 跳转直连国内 COS 节点，跑满校园网带宽且不耗 Worker 出口流量）
  if (asset.cnbUrl && await isCnbAssetReady(asset.cnbUrl)) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: asset.cnbUrl,
        "Cache-Control": "public, max-age=600",
        "X-Download-Mirror": "cnb",
        ...CORS_HEADERS
      }
    });
  }
  // 严格白名单：CNB 尚未同步时回退转发本仓库 GitHub Releases 附件
  const expectedPrefix = `https://github.com/${GITHUB_REPO}/releases/download/`;
  if (!asset.directUrl.startsWith(expectedPrefix)) {
    return json({ ok: false, error: "非法下载地址" }, 403);
  }
  const upstream = await fetch(asset.directUrl, {
    method: method === "HEAD" ? "HEAD" : "GET",
    redirect: "follow",
    headers: { "User-Agent": "guangzhi-schedule-worker/1.0" }
  });
  if (!upstream.ok) {
    return json({ ok: false, error: `下载源暂不可用（HTTP ${upstream.status}）` }, 502);
  }
  const verSuffix = meta.tag || (meta.version ? `v${meta.version}` : "latest");
  const asciiName = `guangzhi-schedule-${verSuffix}-${spec.ext}`;
  const friendlyName = spec.friendly(verSuffix);
  const headers = new Headers(CORS_HEADERS);
  headers.set("Content-Type", spec.mime);
  headers.set("Content-Disposition", `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(friendlyName)}`);
  headers.set("Cache-Control", "public, max-age=3600");
  const len = upstream.headers.get("content-length") || (asset.size > 0 ? String(asset.size) : "");
  if (len) headers.set("Content-Length", len);
  return new Response(method === "HEAD" ? null : upstream.body, { status: 200, headers });
}
