// 共享常量、CORS、JSON 响应、哈希与边缘缓存工具

export const DOMAIN = "https://class.violet27chen.com";
export const GITHUB_REPO = "violet27chen/gz-class";
export const CNB_REPO = "comfyui27/gz-class";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Share-Token, X-Avatar-Token, If-None-Match",
  "Access-Control-Expose-Headers": "ETag"
};

export function json(data, status = 200, extraHeaders = {}) {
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

export async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function getEdgeCache() {
  return (typeof caches !== "undefined" && caches && caches.default) ? caches.default : null;
}

export function assetCacheRequest(pathname) {
  return new Request(`${DOMAIN}/__edge_cache/asset${pathname}`, { method: "GET" });
}

export function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}
