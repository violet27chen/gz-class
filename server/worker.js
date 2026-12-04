// Cloudflare Worker (Headless API) + Cloudflare KV + AMap Security Proxy
//
// 环境变量 / Secrets：
//   SCHEDULES    -> Cloudflare KV Namespace
//   AMAP_KEY     -> 高德 Web端 (JS API) Key（通过 wrangler secret put AMAP_KEY 设置）
//   AMAP_JSCODE  -> 高德安全密钥（通过 wrangler secret put AMAP_JSCODE 设置）
//
// 接口规范：
//   GET    /health                  健康检查
//   GET    /:code                   读取共享课表 JSON（支持 ETag / If-None-Match）
//   GET    /api/share/:code         同 GET /:code
//   PUT    /api/share/:code         创建或更新共享课表（通过 X-Share-Token 校验所有者权限）
//   DELETE /api/share/:code         停止共享并从 KV 彻底删除（通过 X-Share-Token 校验）
//   GET    /_AMapService/loader.js  代理加载高德 JS API 2.0（服务端注入 AMAP_KEY）
//   GET    /_AMapService/*          高德官方安全密钥反向代理（服务端注入 AMAP_JSCODE）

const DOMAIN = "https://class.violet27chen.com";
const CODE_RE = /^[a-zA-Z0-9_-]{4,32}$/;
const MAX_BYTES = 200 * 1024;
const TTL_SECONDS = 60 * 60 * 24 * 180; // 180 天无更新自动过期清理
const FORBIDDEN_KEYS = new Set(["password", "pwd", "mm", "cookies", "cookie", "jsessionid", "xh", "xh_id"]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Share-Token, If-None-Match",
  "Access-Control-Expose-Headers": "ETag"
};

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function hasForbiddenKeys(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 5) return false;
  if (Array.isArray(obj)) return obj.some(item => hasForbiddenKeys(item, depth + 1));
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) return true;
    if (v && typeof v === "object" && hasForbiddenKeys(v, depth + 1)) return true;
  }
  return false;
}

function sanitizePayload(raw) {
  const lessons = raw.lessons.slice(0, 300).filter(l => l && typeof l === "object" && typeof l.Name === "string" && l.Name.trim()).map(l => ({
    Day: String(l.Day || ""),
    Period: String(l.Period || ""),
    Name: String(l.Name || "").trim(),
    Room: String(l.Room || ""),
    Weeks: String(l.Weeks || ""),
    Teacher: String(l.Teacher || ""),
    CampusId: String(l.CampusId || ""),
    Starts: l.Starts || null,
    Ends: l.Ends || null
  }));
  const clock = (raw.clock && typeof raw.clock === "object")
    ? { Monday: raw.clock.Monday || null, Bells: (raw.clock.Bells && typeof raw.clock.Bells === "object") ? raw.clock.Bells : {} }
    : { Monday: null, Bells: {} };
  return {
    version: 1,
    app: "guangzhi-schedule",
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt ? raw.updatedAt : new Date().toISOString(),
    term: String(raw.term || ""),
    className: String(raw.className || ""),
    sharedBy: String(raw.sharedBy || raw.className || "同班同学"),
    lessons,
    clock
  };
}

function getEdgeCache() {
  return (typeof caches !== "undefined" && caches && caches.default) ? caches.default : null;
}

function shareCacheRequest(code) {
  return new Request(`${DOMAIN}/__edge_cache/share/${encodeURIComponent(code)}`, { method: "GET" });
}

function assetCacheRequest(pathname) {
  return new Request(`${DOMAIN}/__edge_cache/asset${pathname}`, { method: "GET" });
}

async function computeContentHash(obj) {
  if (!obj || typeof obj !== "object") return "";
  const canonical = JSON.stringify({
    term: String(obj.term || ""),
    className: String(obj.className || ""),
    sharedBy: String(obj.sharedBy || ""),
    lessons: Array.isArray(obj.lessons) ? obj.lessons : [],
    clock: (obj.clock && typeof obj.clock === "object")
      ? { Monday: obj.clock.Monday || null, Bells: obj.clock.Bells || {} }
      : { Monday: null, Bells: {} }
  });
  return (await sha256Hex(canonical)).slice(0, 24);
}

async function handleRead(code, request, env) {
  const cache = getEdgeCache();
  const cacheKey = shareCacheRequest(code);
  const inm = request.headers.get("If-None-Match");

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const cachedEtag = cached.headers.get("ETag") || "";
        if (cachedEtag && inm && inm === cachedEtag) {
          return new Response(null, { status: 304, headers: { ETag: cachedEtag, "Cache-Control": "no-store", ...CORS_HEADERS } });
        }
        const headers = {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Cache": "HIT",
          ...CORS_HEADERS
        };
        if (cachedEtag) headers["ETag"] = cachedEtag;
        return new Response(cached.body, { status: 200, headers });
      }
    } catch {}
  }

  const { value, metadata } = await env.SCHEDULES.getWithMetadata(code, "text");
  if (!value) {
    return json({ ok: false, error: "共享课表不存在或已停止共享" }, 404);
  }
  const etag = metadata && metadata.etag ? `"${metadata.etag}"` : "";

  if (cache) {
    try {
      const cacheHeaders = {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=120"
      };
      if (etag) cacheHeaders["ETag"] = etag;
      await cache.put(cacheKey, new Response(value, { status: 200, headers: cacheHeaders }));
    } catch {}
  }

  if (etag && inm && inm === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "no-store", ...CORS_HEADERS } });
  }
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Cache": "MISS",
    ...CORS_HEADERS
  };
  if (etag) headers["ETag"] = etag;
  return new Response(value, { status: 200, headers });
}

async function handlePut(code, request, env) {
  const rawText = await request.text();
  if (!rawText) return json({ ok: false, error: "请求体不能为空" }, 400);
  if (new TextEncoder().encode(rawText).byteLength > MAX_BYTES) {
    return json({ ok: false, error: "课表数据超过大小限制" }, 413);
  }

  let parsed;
  try { parsed = JSON.parse(rawText); } catch {
    return json({ ok: false, error: "无效的 JSON 格式" }, 400);
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.lessons)) {
    return json({ ok: false, error: "缺少有效的课程列表字段 lessons" }, 400);
  }
  if (hasForbiddenKeys(parsed)) {
    return json({ ok: false, error: "拒绝接收包含敏感凭据字段的数据" }, 400);
  }

  const token = (request.headers.get("X-Share-Token") || "").trim();
  const tokenHash = token ? await sha256Hex(token) : "";

  // 校验短码所有权：若已存在且设置了 tokenHash，必须携带相同令牌才允许覆写
  const existing = await env.SCHEDULES.getWithMetadata(code, "text");
  if (existing && existing.value && existing.metadata && existing.metadata.tokenHash) {
    if (!tokenHash || tokenHash !== existing.metadata.tokenHash) {
      return json({ ok: false, error: "无权修改该共享短链（编辑令牌不匹配）" }, 403);
    }
  }

  const clean = sanitizePayload(parsed);
  const contentHash = await computeContentHash(clean);

  // 关键省流优化：课表内容实质未变化时直接跳过 KV put（0 次 KV 写入），防止免费版每日 1000 次写入额度被轮询耗尽
  if (existing && existing.value) {
    let existingContentHash = existing.metadata && existing.metadata.contentHash ? String(existing.metadata.contentHash) : "";
    if (!existingContentHash) {
      try {
        existingContentHash = await computeContentHash(JSON.parse(existing.value));
      } catch {}
    }
    if (existingContentHash && existingContentHash === contentHash) {
      const prevEtag = (existing.metadata && existing.metadata.etag) || contentHash.slice(0, 16);
      const prevUpdatedAt = (existing.metadata && existing.metadata.updatedAt) || clean.updatedAt;
      return json({
        ok: true,
        unchanged: true,
        code,
        url: `${DOMAIN}/${code}`,
        updatedAt: prevUpdatedAt,
        etag: prevEtag
      }, 200, { ETag: `"${prevEtag}"` });
    }
  }

  const serialized = JSON.stringify(clean);
  const etag = (await sha256Hex(serialized)).slice(0, 16);
  const ownerHash = (existing && existing.metadata && existing.metadata.tokenHash) || tokenHash;

  await env.SCHEDULES.put(code, serialized, {
    expirationTtl: TTL_SECONDS,
    metadata: { tokenHash: ownerHash, etag, contentHash, updatedAt: clean.updatedAt }
  });

  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(shareCacheRequest(code)); } catch {}
  }

  return json({
    ok: true,
    unchanged: false,
    code,
    url: `${DOMAIN}/${code}`,
    updatedAt: clean.updatedAt,
    etag
  }, 200, { ETag: `"${etag}"` });
}

async function handleDelete(code, request, env) {
  const existing = await env.SCHEDULES.getWithMetadata(code, "text");
  if (!existing || !existing.value) {
    return json({ ok: true, deleted: false });
  }
  if (existing.metadata && existing.metadata.tokenHash) {
    const token = (request.headers.get("X-Share-Token") || "").trim();
    const tokenHash = token ? await sha256Hex(token) : "";
    if (!tokenHash || tokenHash !== existing.metadata.tokenHash) {
      return json({ ok: false, error: "无权删除该共享短链（编辑令牌不匹配）" }, 403);
    }
  }
  await env.SCHEDULES.delete(code);
  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(shareCacheRequest(code)); } catch {}
  }
  return json({ ok: true, deleted: true });
}

async function handleAmapProxy(url, env) {
  const key = String(env?.AMAP_KEY || "").trim();
  const jscode = String(env?.AMAP_JSCODE || "").trim();
  if (!key || !jscode) {
    return json({ ok: false, error: "服务端未配置高德地图密钥（AMAP_KEY / AMAP_JSCODE）" }, 503);
  }
  const subPath = url.pathname.slice("/_AMapService".length) || "/";

  // 1. JS API 2.0 loader（客户端无需写明文 Key）
  if (subPath === "/loader.js") {
    const plugins = url.searchParams.get("plugin") || "AMap.PlaceSearch,AMap.Walking,AMap.ControlBar,AMap.Scale";
    const upstream = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=${encodeURIComponent(plugins)}`;
    const r = await fetch(upstream);
    return new Response(r.body, {
      status: r.status,
      headers: {
        "Content-Type": r.headers.get("content-type") || "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        ...CORS_HEADERS
      }
    });
  }

  // 2. 高德 JS API 2.0 官方安全密钥反代路由规范
  let targetOrigin = "https://restapi.amap.com";
  if (subPath.startsWith("/v4/map/styles")) {
    targetOrigin = "https://webapi.amap.com";
  } else if (subPath.startsWith("/v3/vectormap")) {
    targetOrigin = "https://fmap01.amap.com";
  }
  const targetUrl = new URL(targetOrigin + subPath);
  url.searchParams.forEach((v, k) => {
    if (k.toLowerCase() !== "jscode") targetUrl.searchParams.append(k, v);
  });
  if (!targetUrl.searchParams.has("key")) targetUrl.searchParams.set("key", key);
  targetUrl.searchParams.set("jscode", jscode);

  const upstreamRes = await fetch(targetUrl.toString());
  const outHeaders = new Headers(CORS_HEADERS);
  const ct = upstreamRes.headers.get("content-type");
  if (ct) outHeaders.set("Content-Type", ct);
  const cc = upstreamRes.headers.get("cache-control");
  outHeaders.set("Cache-Control", cc || "public, max-age=300");
  return new Response(upstreamRes.body, { status: upstreamRes.status, headers: outHeaders });
}

export default {
  async fetch(request, env) {
    try {
      const method = request.method.toUpperCase();
      if (method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const url = new URL(request.url);
      const pathname = url.pathname;

      if (method === "GET" && pathname.startsWith("/_AMapService/")) {
        return await handleAmapProxy(url, env);
      }

      if (method === "GET" && (pathname === "/health" || pathname === "/api/health")) {
        return json({ ok: true, service: "guangzhi-schedule-kv", amapConfigured: Boolean(env?.AMAP_KEY && env?.AMAP_JSCODE) });
      }

      if (method === "GET" && (pathname === "/campus-map.jpg" || pathname === "/campus-overlay.jpg")) {
        if (!env || !env.SCHEDULES) {
          return json({ ok: false, error: "KV 未配置" }, 500);
        }
        const cache = getEdgeCache();
        const assetKey = assetCacheRequest(pathname);
        if (cache) {
          try {
            const hit = await cache.match(assetKey);
            if (hit) return hit;
          } catch {}
        }
        const kvKey = pathname === "/campus-overlay.jpg" ? "_asset:campus-overlay-2026.jpg" : "_asset:campus-map-2026.jpg";
        const buf = await env.SCHEDULES.get(kvKey, "arrayBuffer");
        if (!buf) {
          return json({ ok: false, error: "校园平面图暂未上传" }, 404);
        }
        const res = new Response(buf, {
          status: 200,
          headers: {
            "Content-Type": "image/jpeg",
            "Cache-Control": "public, max-age=604800",
            ...CORS_HEADERS
          }
        });
        if (cache) {
          try { await cache.put(assetKey, res.clone()); } catch {}
        }
        return res;
      }

      if (!env || !env.SCHEDULES) {
        return json({ ok: false, error: "服务端未绑定 Cloudflare KV 命名空间 SCHEDULES" }, 500);
      }

      // /api/share/:code -> GET / PUT / DELETE
      const apiMatch = pathname.match(/^\/api\/share\/([^/]+)\/?$/);
      if (apiMatch) {
        const code = apiMatch[1];
        if (!CODE_RE.test(code)) return json({ ok: false, error: "共享短码格式无效" }, 400);
        if (method === "GET") return await handleRead(code, request, env);
        if (method === "PUT") return await handlePut(code, request, env);
        if (method === "DELETE") return await handleDelete(code, request, env);
        return json({ ok: false, error: "不支持的请求方法" }, 405);
      }

      // /:code -> GET（同班同学直接导入 https://class.violet27chen.com/xxxxxx）
      const shortMatch = pathname.match(/^\/([^/]+)\/?$/);
      if (method === "GET" && shortMatch && CODE_RE.test(shortMatch[1])) {
        return await handleRead(shortMatch[1], request, env);
      }

      return json({ ok: false, error: "Not Found" }, 404);
    } catch (err) {
      return json({ ok: false, error: "服务端处理异常：" + (err && err.message ? err.message : "Internal Error") }, 500);
    }
  }
};
