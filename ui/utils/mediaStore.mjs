// IndexedDB Media Vault for large dynamic video wallpapers & course card videos
// Avoids localStorage 5MB quota limits while keeping instant object-URL playback.
import { useEffect, useState } from "react";

const DB_NAME = "gz_media_vault_v1";
const STORE_NAME = "blobs";
const IDB_PREFIX = "idb:";
const urlCache = new Map(); // idbKey -> { url, mime }
const listeners = new Map(); // idbKey -> Set<fn>

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("当前环境不支持本地视频存储（IndexedDB 不可用）。"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("打开媒体存储失败。"));
  });
}

function notifyKey(key, entry) {
  const set = listeners.get(key);
  if (!set) return;
  for (const fn of set) {
    try { fn(entry); } catch {}
  }
}

export function isIdbMediaRef(src) {
  return typeof src === "string" && src.startsWith(IDB_PREFIX);
}

export function isVideoFile(file) {
  if (!file) return false;
  if (/^video\//i.test(file.type || "")) return true;
  return /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name || "");
}

export async function saveVideoMedia(key, file, { maxBytes = 42 * 1024 * 1024 } = {}) {
  if (!file || !isVideoFile(file)) {
    throw new Error("请选择有效的视频文件（MP4 / WebM / MOV）。");
  }
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`视频文件超过 ${mb}MB，请裁短或压缩后再试。`);
  }
  const db = await openDb();
  const mime = file.type || "video/mp4";
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put({ blob: file, mime, updatedAt: Date.now() }, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("保存视频失败。"));
  });

  const prev = urlCache.get(key);
  if (prev?.url) {
    try { URL.revokeObjectURL(prev.url); } catch {}
  }
  const entry = { url: URL.createObjectURL(file), mime, isVideo: true };
  urlCache.set(key, entry);
  notifyKey(key, entry);
  return `${IDB_PREFIX}${key}`;
}

export async function deleteVideoMedia(refOrKey) {
  if (!refOrKey) return;
  const key = isIdbMediaRef(refOrKey) ? refOrKey.slice(IDB_PREFIX.length) : refOrKey;
  const prev = urlCache.get(key);
  if (prev?.url) {
    try { URL.revokeObjectURL(prev.url); } catch {}
  }
  urlCache.delete(key);
  notifyKey(key, null);
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

export async function loadMediaEntry(ref) {
  if (!isIdbMediaRef(ref)) return null;
  const key = ref.slice(IDB_PREFIX.length);
  if (urlCache.has(key)) return urlCache.get(key);
  try {
    const db = await openDb();
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!rec || !rec.blob) return null;
    const entry = {
      url: URL.createObjectURL(rec.blob),
      mime: rec.mime || rec.blob.type || "video/mp4",
      isVideo: /^video\//i.test(rec.mime || rec.blob.type || "video/mp4"),
    };
    urlCache.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export function useResolvedMedia(src) {
  const [resolved, setResolved] = useState(() => {
    if (!src) return { url: "", isVideo: false };
    if (!isIdbMediaRef(src)) {
      return { url: src, isVideo: /^data:video\//i.test(src) };
    }
    const key = src.slice(IDB_PREFIX.length);
    const cached = urlCache.get(key);
    return cached ? { url: cached.url, isVideo: Boolean(cached.isVideo) } : { url: "", isVideo: true };
  });

  useEffect(() => {
    if (!src) {
      setResolved({ url: "", isVideo: false });
      return;
    }
    if (!isIdbMediaRef(src)) {
      setResolved({ url: src, isVideo: /^data:video\//i.test(src) });
      return;
    }
    const key = src.slice(IDB_PREFIX.length);
    let alive = true;
    const onUpdate = (entry) => {
      if (!alive) return;
      setResolved(entry ? { url: entry.url, isVideo: Boolean(entry.isVideo) } : { url: "", isVideo: false });
    };
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key).add(onUpdate);

    loadMediaEntry(src).then((entry) => {
      if (!alive) return;
      if (entry) setResolved({ url: entry.url, isVideo: Boolean(entry.isVideo) });
      else setResolved({ url: "", isVideo: false });
    });

    return () => {
      alive = false;
      listeners.get(key)?.delete(onUpdate);
    };
  }, [src]);

  return resolved;
}
