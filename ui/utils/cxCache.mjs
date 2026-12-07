/**
 * Unified memory + localStorage cache for Chaoxing (学习通) course details,
 * subfolder listings, task details, and document previews.
 * Scoped per school accountKey to avoid repeated slow network fetches.
 */

const PREFIX = "gz_cx_cache_v1_";
const MAX_ENTRIES = 80;
const TTL_DETAIL_MS = 30 * 60 * 1000; // 30 minutes
const TTL_SUB_MS = 60 * 60 * 1000;    // 60 minutes

const memCache = new Map(); // acctKey -> { entries: { [key]: { ts, data } } }

function readBucket(acctKey = "local") {
  const k = String(acctKey || "local");
  if (memCache.has(k)) return memCache.get(k);
  let bucket = { entries: {} };
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(PREFIX + k);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.entries && typeof parsed.entries === "object") {
          bucket = parsed;
        }
      }
    }
  } catch {}
  memCache.set(k, bucket);
  return bucket;
}

function flushBucket(acctKey = "local") {
  const k = String(acctKey || "local");
  const bucket = memCache.get(k);
  if (!bucket || typeof localStorage === "undefined") return;
  try {
    const keys = Object.keys(bucket.entries);
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => (bucket.entries[a]?.ts || 0) - (bucket.entries[b]?.ts || 0));
      for (let i = 0; i < keys.length - MAX_ENTRIES; i++) {
        delete bucket.entries[keys[i]];
      }
    }
    const json = JSON.stringify(bucket);
    if (json.length > 900_000) {
      // Trim oldest half if approaching localStorage budget
      const sorted = Object.keys(bucket.entries).sort((a, b) => (bucket.entries[a]?.ts || 0) - (bucket.entries[b]?.ts || 0));
      for (let i = 0; i < Math.ceil(sorted.length / 2); i++) {
        delete bucket.entries[sorted[i]];
      }
    }
    localStorage.setItem(PREFIX + k, JSON.stringify(bucket));
  } catch {}
}

function getEntry(acctKey, key, ttlMs) {
  const bucket = readBucket(acctKey);
  const item = bucket.entries[key];
  if (!item || !item.data) return null;
  if (Date.now() - Number(item.ts || 0) > ttlMs) {
    delete bucket.entries[key];
    return null;
  }
  return item.data;
}

function setEntry(acctKey, key, data) {
  if (!data) return;
  const bucket = readBucket(acctKey);
  bucket.entries[key] = { ts: Date.now(), data };
  flushBucket(acctKey);
}

export function getCachedCxDetail(acctKey, courseId, classId) {
  return getEntry(acctKey, `det:${courseId}:${classId}`, TTL_DETAIL_MS);
}

export function setCachedCxDetail(acctKey, courseId, classId, data) {
  setEntry(acctKey, `det:${courseId}:${classId}`, data);
}

export function getCachedCxFolder(acctKey, courseId, classId, dataId) {
  return getEntry(acctKey, `dir:${courseId}:${classId}:${dataId}`, TTL_SUB_MS);
}

export function setCachedCxFolder(acctKey, courseId, classId, dataId, items) {
  setEntry(acctKey, `dir:${courseId}:${classId}:${dataId}`, items);
}

export function getCachedCxTask(acctKey, taskKey) {
  return getEntry(acctKey, `task:${taskKey}`, TTL_SUB_MS);
}

export function setCachedCxTask(acctKey, taskKey, data) {
  setEntry(acctKey, `task:${taskKey}`, data);
}

export function getCachedCxFile(acctKey, fileKey) {
  return getEntry(acctKey, `file:${fileKey}`, TTL_SUB_MS);
}

export function setCachedCxFile(acctKey, fileKey, data) {
  // Trim very large text before persisting
  const safe = data && typeof data === "object"
    ? { ...data, text: typeof data.text === "string" ? data.text.slice(0, 14000) : "" }
    : data;
  setEntry(acctKey, `file:${fileKey}`, safe);
}

export function clearCxCache(acctKey = "local") {
  const k = String(acctKey || "local");
  memCache.delete(k);
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(PREFIX + k);
  } catch {}
}
