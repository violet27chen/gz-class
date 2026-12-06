// 教务账号关联云端永久头像（独立于教务系统，不设 TTL）
import { CORS_HEADERS, DOMAIN, getEdgeCache, json, sha256Hex } from "./common.js";

export const AVATAR_ID_RE = /^[a-f0-9]{16,64}$/;
const AVATAR_DATAURL_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const AVATAR_MAX_BYTES = 64 * 1024;

function avatarCacheRequest(id) {
  return new Request(`${DOMAIN}/__edge_cache/avatar/${encodeURIComponent(id)}`, { method: "GET" });
}

export async function handleAvatarGet(id, request, env) {
  const cache = getEdgeCache();
  const cacheKey = avatarCacheRequest(id);
  const inm = request.headers.get("If-None-Match");

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const cachedEtag = hit.headers.get("ETag") || "";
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
        return new Response(hit.body, { status: 200, headers });
      }
    } catch {}
  }

  const kvKey = `_avatar:${id}`;
  const { value, metadata } = await env.SCHEDULES.getWithMetadata(kvKey, "text");
  if (!value) {
    return json({ ok: false, error: "暂未设置云端头像" }, 404);
  }
  const etag = metadata && metadata.etag ? `"${metadata.etag}"` : "";

  if (cache) {
    try {
      const cacheHeaders = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" };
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

export async function handleAvatarPut(id, request, env) {
  const token = (request.headers.get("X-Avatar-Token") || "").trim();
  if (token.length < 16) {
    return json({ ok: false, error: "缺少头像同步校验令牌" }, 401);
  }
  const rawText = await request.text();
  if (!rawText) return json({ ok: false, error: "请求体不能为空" }, 400);
  if (new TextEncoder().encode(rawText).byteLength > AVATAR_MAX_BYTES) {
    return json({ ok: false, error: "头像体积超出限制（最大 64 KB）" }, 413);
  }
  let parsed;
  try { parsed = JSON.parse(rawText); } catch {
    return json({ ok: false, error: "请求体必须为合法 JSON" }, 400);
  }
  const avatar = String(parsed?.avatar || "").trim();
  if (!AVATAR_DATAURL_RE.test(avatar)) {
    return json({ ok: false, error: "仅支持 JPEG / PNG / WebP 头像图片" }, 400);
  }

  const kvKey = `_avatar:${id}`;
  const tokenHash = await sha256Hex(token);
  const existing = await env.SCHEDULES.getWithMetadata(kvKey, "text");
  if (existing && existing.value && existing.metadata && existing.metadata.tokenHash) {
    if (existing.metadata.tokenHash !== tokenHash) {
      return json({ ok: false, error: "头像校验令牌不匹配，无权覆盖" }, 403);
    }
  }

  const etag = (await sha256Hex(avatar)).slice(0, 24);
  if (existing && existing.value && existing.metadata && existing.metadata.etag === etag) {
    return json({ ok: true, id, updatedAt: existing.metadata.updatedAt || new Date().toISOString(), unchanged: true }, 200, { ETag: `"${etag}"` });
  }

  const updatedAt = new Date().toISOString();
  const bodyText = JSON.stringify({ ok: true, avatar, updatedAt });
  // 永久保留：不设置 expirationTtl
  await env.SCHEDULES.put(kvKey, bodyText, {
    metadata: { tokenHash, etag, updatedAt }
  });

  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(avatarCacheRequest(id)); } catch {}
  }

  return json({ ok: true, id, updatedAt, etag }, 200, { ETag: `"${etag}"` });
}

export async function handleAvatarDelete(id, request, env) {
  const token = (request.headers.get("X-Avatar-Token") || "").trim();
  if (token.length < 16) {
    return json({ ok: false, error: "缺少头像同步校验令牌" }, 401);
  }
  const kvKey = `_avatar:${id}`;
  const existing = await env.SCHEDULES.getWithMetadata(kvKey, "text");
  if (!existing || !existing.value) {
    return json({ ok: true, deleted: true });
  }
  if (existing.metadata && existing.metadata.tokenHash) {
    const tokenHash = await sha256Hex(token);
    if (existing.metadata.tokenHash !== tokenHash) {
      return json({ ok: false, error: "头像校验令牌不匹配，无权删除" }, 403);
    }
  }
  await env.SCHEDULES.delete(kvKey);
  const cache = getEdgeCache();
  if (cache) {
    try { await cache.delete(avatarCacheRequest(id)); } catch {}
  }
  return json({ ok: true, deleted: true });
}
