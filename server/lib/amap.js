// 高德地图 JS API 2.0 服务端密钥与安全密钥反代
import { CORS_HEADERS, json } from "./common.js";

export async function handleAmapProxy(url, env) {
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
