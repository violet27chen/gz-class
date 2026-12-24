// Cloudflare Worker (Headless API) + Cloudflare KV + AMap Security Proxy
//
// 环境变量 / Secrets：
//   SCHEDULES    -> Cloudflare KV Namespace
//   AMAP_KEY     -> 高德 Web端 (JS API) Key（通过 wrangler secret put AMAP_KEY 设置）
//   AMAP_JSCODE  -> 高德安全密钥（通过 wrangler secret put AMAP_JSCODE 设置）
//   AI_API_KEY   -> OpenAI 兼容大模型 API Key（通过 wrangler secret put 设置）
//   AI_BASE_URL  -> 官方托管 AI 上游接口地址，仅通过 Cloudflare Secret 配置，禁止写入源码、客户端或对外返回
//   AI_PROVIDERS -> 可选，多模型 JSON 配置；按权重分配请求并在失败时切换备用模型
//   AI_MODELS    -> 可选，同一 AI_API_KEY / AI_BASE_URL 下的模型 JSON 数组；默认使用内置均衡模型池
//   SEARCH_API_KEY / SEARCH_API_URL -> 可选，联网搜索增强（Tavily / Bocha）
//
// 接口规范：
//   GET    /health                  健康检查
//   GET    /:code                   读取共享课表 JSON（支持 ETag / If-None-Match）
//   GET    /api/share/:code         同 GET /:code
//   PUT    /api/share/:code         创建或更新共享课表（通过 X-Share-Token 校验所有者权限）
//   DELETE /api/share/:code         停止共享并从 KV 彻底删除（通过 X-Share-Token 校验）
//   GET    /api/avatar/:id          读取账号关联云端头像（支持 ETag / If-None-Match）
//   PUT    /api/avatar/:id          上传或更新云端头像（通过 X-Avatar-Token 校验，永久保留）
//   DELETE /api/avatar/:id          清除云端头像（通过 X-Avatar-Token 校验）
//   GET    /api/update                   自动更新源（读取最新 GitHub Release，边缘缓存、0 KV 消耗）
//   GET/HEAD /api/download/android       转发最新 Android APK 安装包
//   GET/HEAD /api/download/windows       转发最新 Windows 便携版 EXE
//   GET/HEAD /api/download/windows-setup 转发最新 Windows Setup 安装程序
//   GET/HEAD /api/download/mac-arm64     转发最新 macOS Apple Silicon DMG
//   GET/HEAD /api/download/mac-x64       转发最新 macOS Intel DMG
//   GET/HEAD /api/download/linux-deb     转发最新 Ubuntu/Debian DEB
//   GET/HEAD /api/download/linux-rpm     转发最新 CentOS/RHEL/Fedora RPM
//   GET    /_AMapService/loader.js  代理加载高德 JS API 2.0（服务端注入 AMAP_KEY）
//   GET    /_AMapService/*          高德官方安全密钥反向代理（服务端注入 AMAP_JSCODE）

import { CORS_HEADERS, GITHUB_REPO, assetCacheRequest, getEdgeCache, json } from "./lib/common.js";
import { CODE_RE, handleDelete, handlePut, handleRead } from "./lib/share.js";
import { DOWNLOAD_PLATFORMS, handleReleaseDownload, handleUpdateCheck } from "./lib/updater.js";
import { handleAmapProxy } from "./lib/amap.js";
import { AVATAR_ID_RE, handleAvatarDelete, handleAvatarGet, handleAvatarPut } from "./lib/avatar.js";
import { handleAiChat, handleAiStatus } from "./lib/ai.js";
import { handleSite, handleIcon } from "./lib/site.js";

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

      if ((method === "GET" || method === "HEAD") && (pathname === "/icon.png" || pathname === "/favicon.svg" || pathname === "/favicon.ico")) {
        return handleIcon(method);
      }

      if ((method === "GET" || method === "HEAD") && (pathname === "/" || pathname === "/index.html" || pathname === "/privacy")) {
        return handleSite(pathname, method);
      }

      if (method === "GET" && (pathname === "/health" || pathname === "/api/health")) {
        return json({
          ok: true,
          service: "guangzhi-schedule-kv",
          amapConfigured: Boolean(env?.AMAP_KEY && env?.AMAP_JSCODE),
          aiConfigured: Boolean(String(env?.AI_PROVIDERS || "").trim() || String(env?.AI_API_KEY || "").trim()),
          updateSource: `https://github.com/${GITHUB_REPO}/releases/latest`
        });
      }

      if (method === "GET" && pathname === "/api/ai/status") {
        return await handleAiStatus(env);
      }

      if (method === "POST" && pathname === "/api/ai/chat") {
        return await handleAiChat(request, env);
      }

      if (method === "GET" && pathname === "/api/update") {
        return await handleUpdateCheck(url, env);
      }

      if ((method === "GET" || method === "HEAD") && pathname.startsWith("/api/download/")) {
        const plat = pathname.slice("/api/download/".length);
        if (Object.prototype.hasOwnProperty.call(DOWNLOAD_PLATFORMS, plat)) {
          return await handleReleaseDownload(plat, method, env);
        }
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

      // /api/avatar/:id -> GET / PUT / DELETE（账号关联永久云端头像）
      const avatarMatch = pathname.match(/^\/api\/avatar\/([^/]+)\/?$/);
      if (avatarMatch) {
        const avatarId = avatarMatch[1];
        if (!AVATAR_ID_RE.test(avatarId)) return json({ ok: false, error: "头像标识格式无效" }, 400);
        if (method === "GET") return await handleAvatarGet(avatarId, request, env);
        if (method === "PUT") return await handleAvatarPut(avatarId, request, env);
        if (method === "DELETE") return await handleAvatarDelete(avatarId, request, env);
        return json({ ok: false, error: "不支持的请求方法" }, 405);
      }

      // /api/share/:code -> GET / PUT / DELETE（始终返回 JSON）
      const apiMatch = pathname.match(/^\/api\/share\/([^/]+)\/?$/);
      if (apiMatch) {
        const code = apiMatch[1];
        if (!CODE_RE.test(code)) return json({ ok: false, error: "共享短码格式无效" }, 400);
        if (method === "GET") {
          const jsonReq = new Request(request.url, { method: "GET", headers: { Accept: "application/json", ...(request.headers.get("If-None-Match") ? { "If-None-Match": request.headers.get("If-None-Match") } : {}) } });
          return await handleRead(code, jsonReq, env, false);
        }
        if (method === "PUT") return await handlePut(code, request, env);
        if (method === "DELETE") return await handleDelete(code, request, env);
        return json({ ok: false, error: "不支持的请求方法" }, 405);
      }

      // /view/:code -> 免装 App 网页直看课表
      const viewMatch = pathname.match(/^\/view\/([^/]+)\/?$/);
      if (method === "GET" && viewMatch && CODE_RE.test(viewMatch[1])) {
        return await handleRead(viewMatch[1], request, env, true);
      }

      // /:code -> 浏览器打开返回网页直看，客户端/API 返回 JSON
      const shortMatch = pathname.match(/^\/([^/]+)\/?$/);
      if (method === "GET" && shortMatch && CODE_RE.test(shortMatch[1])) {
        return await handleRead(shortMatch[1], request, env, false);
      }

      return json({ ok: false, error: "Not Found" }, 404);
    } catch (err) {
      return json({ ok: false, error: "服务端处理异常：" + (err && err.message ? err.message : "Internal Error") }, 500);
    }
  }
};

