"use strict";

const crypto = require("node:crypto");
const zlib = require("node:zlib");

const AES_KEY = Buffer.from("u2oh6Vu^HWe4_AES", "utf8");
const UA_MOBILE = "Dalvik/2.1.0 (Linux; U; Android 13; Pixel 7 Build/TQ3A.230805.001) com.chaoxing.mobile/ChaoXingStudy_3_6.1.1_android_phone_906_100";
const UA_WEB = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function encryptAes(plain) {
  const cipher = crypto.createCipheriv("aes-128-cbc", AES_KEY, AES_KEY);
  const enc = Buffer.concat([cipher.update(String(plain || ""), "utf8"), cipher.final()]);
  return enc.toString("base64");
}

function parseSetCookies(headers, jar) {
  let list = [];
  if (headers && typeof headers.getSetCookie === "function") {
    list = headers.getSetCookie();
  } else if (headers && typeof headers.get === "function") {
    const raw = headers.get("set-cookie");
    if (raw) list = raw.split(/,(?=\s*[A-Za-z0-9_.-]+=)/);
  }
  for (const item of list) {
    const pair = String(item || "").split(";")[0];
    const eq = pair.indexOf("=");
    if (eq > 0) {
      const k = pair.slice(0, eq).trim();
      const v = pair.slice(eq + 1).trim();
      if (k) jar[k] = v;
    }
  }
}

function serializeCookies(jar) {
  return Object.entries(jar || {})
    .filter(([k, v]) => k && v !== undefined && v !== null)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function activeTypeLabel(typeCode, fallback) {
  const map = {
    2: "签到",
    3: "问卷",
    4: "抢答",
    5: "讨论",
    11: "选人",
    14: "问卷",
    17: "直播",
    23: "评分",
    35: "分组任务",
    42: "测验",
    43: "投票",
    45: "通知"
  };
  return fallback || map[Number(typeCode)] || "课堂活动";
}

function formatTs(ts) {
  const n = Number(ts || 0);
  if (!n || !Number.isFinite(n)) return "";
  const d = new Date(n > 1e11 ? n : n * 1000);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseCourseListPayload(data) {
  const list = Array.isArray(data?.channelList) ? data.channelList : [];
  const out = [];
  for (const ch of list) {
    const c = ch?.content;
    if (!c) continue;
    // Only student-enrolled courses (skip folders/archived if missing course data)
    const courseArr = Array.isArray(c?.course?.data) ? c.course.data : [];
    const courseObj = courseArr[0] || c?.course || null;
    const courseId = String(courseObj?.id || c?.courseId || c?.courseid || "").trim();
    const classId = String(c?.id || c?.clazzId || c?.clazzid || "").trim();
    const cpi = String(ch?.cpi || c?.cpi || "").trim();
    const name = String(courseObj?.name || c?.name || "").trim();
    if (!courseId || !classId || !name) continue;
    const teacher = String(courseObj?.teacherfactor || c?.teacherfactor || "").trim();
    const imageUrl = String(courseObj?.imageurl || "").trim();
    const school = String(courseObj?.schools || "").trim();
    out.push({ courseId, classId, cpi, name, teacher, imageUrl, school });
  }
  return out;
}

function parseChapterTree(clazzData, jobsMap) {
  const courseList = Array.isArray(clazzData?.data) ? clazzData.data : [clazzData];
  const root = courseList[0] || {};
  const courseArr = Array.isArray(root?.course?.data) ? root.course.data : [root?.course || {}];
  const courseObj = courseArr[0] || {};
  const rawNodes = Array.isArray(courseObj?.knowledge?.data)
    ? courseObj.knowledge.data
    : (Array.isArray(root?.knowledge?.data) ? root.knowledge.data : []);

  const nodes = rawNodes
    .map((n) => {
      const id = String(n?.id || "").trim();
      const jobInfo = jobsMap?.[id] || jobsMap?.[Number(id)] || null;
      const totalJobs = Number(jobInfo?.totalcount ?? jobInfo?.jobcount ?? 0) || 0;
      const unfinish = Number(jobInfo?.unfinishcount ?? (jobInfo?.finishedcount !== undefined ? Math.max(0, totalJobs - Number(jobInfo.finishedcount)) : 0)) || 0;
      const finishedJobs = Math.max(0, totalJobs - unfinish);
      return {
        id,
        parentId: String(n?.parentnodeid || "0"),
        name: String(n?.name || "").trim(),
        label: String(n?.label || "").trim(),
        layer: Number(n?.layer || 1),
        order: Number(n?.indexOrder ?? n?.indexorder ?? 0),
        totalJobs,
        finishedJobs,
        unfinishCount: unfinish,
        completed: totalJobs > 0 ? unfinish === 0 : false
      };
    })
    .filter((n) => n.id && n.name)
    .sort((a, b) => (a.layer - b.layer) || (a.order - b.order));

  // Build flat ordered tree (chapters followed by their child sections)
  const byParent = new Map();
  for (const n of nodes) {
    const pid = n.parentId === "0" || !nodes.some((x) => x.id === n.parentId) ? "0" : n.parentId;
    if (!byParent.has(pid)) byParent.set(pid, []);
    byParent.get(pid).push(n);
  }
  const ordered = [];
  const visit = (pid, depth) => {
    const children = (byParent.get(pid) || []).sort((a, b) => a.order - b.order);
    for (const child of children) {
      ordered.push({ ...child, depth });
      visit(child.id, depth + 1);
    }
  };
  visit("0", 0);

  let totalJobs = 0;
  let finishedJobs = 0;
  let totalChapters = 0;
  let completedChapters = 0;
  for (const item of ordered) {
    if (item.totalJobs > 0) {
      totalJobs += item.totalJobs;
      finishedJobs += item.finishedJobs;
      totalChapters += 1;
      if (item.completed) completedChapters += 1;
    }
  }
  const percent = totalJobs > 0 ? Math.round((finishedJobs / totalJobs) * 100) : 0;

  return {
    chapters: ordered,
    summary: { totalChapters, completedChapters, totalJobs, finishedJobs, percent }
  };
}

function parseActiveTasks(activeData, workData) {
  const tasks = [];
  const rawActives = Array.isArray(activeData?.data?.activeList)
    ? activeData.data.activeList
    : (Array.isArray(activeData?.activeList) ? activeData.activeList : []);

  for (const a of rawActives) {
    const statusNum = Number(a?.status ?? 2);
    const active = statusNum === 1;
    const title = String(a?.nameOne || a?.nameTwo || a?.name || "").trim();
    if (!title) continue;
    const typeName = activeTypeLabel(a?.activeType, a?.typeName || (a?.activeType === 2 ? "签到" : ""));
    const timeText = String(a?.nameFour || "").trim() || formatTs(a?.endTime || a?.startTime);
    tasks.push({
      id: `act-${a?.id || tasks.length}`,
      rawId: String(a?.id || "").trim(),
      kind: "activity",
      activeType: Number(a?.activeType || 0),
      typeName,
      title,
      status: active ? "active" : "done",
      statusText: active ? "进行中" : "已结束",
      timeText,
      startTime: Number(a?.startTime || 0),
      endTime: Number(a?.endTime || 0),
      url: String(a?.url || "").trim()
    });
  }

  const rawWorks = Array.isArray(workData?.data?.list)
    ? workData.data.list
    : (Array.isArray(workData?.list) ? workData.list : []);
  for (const w of rawWorks) {
    const title = String(w?.title || w?.name || "").trim();
    if (!title) continue;
    const statusText = String(w?.statusName || w?.status || "").trim();
    const isPending = /未交|待做|进行中|待提交|未完成/.test(statusText) || Number(w?.status) === 0 || Number(w?.status) === 1;
    tasks.push({
      id: `work-${w?.id || w?.workId || tasks.length}`,
      rawId: String(w?.workId || w?.id || "").trim(),
      kind: "work",
      typeName: "作业",
      title,
      status: isPending ? "active" : "done",
      statusText: statusText || (isPending ? "待提交" : "已完成"),
      timeText: String(w?.endTime || w?.deadline || "").trim() || formatTs(w?.endTimeStamp),
      startTime: Number(w?.startTimeStamp || 0),
      endTime: Number(w?.endTimeStamp || 0),
      url: String(w?.url || "").trim()
    });
  }

  // Ongoing/pending tasks first, then newest first
  tasks.sort((a, b) => {
    if (a.status !== b.status) return a.status === "active" ? -1 : 1;
    return (b.startTime || b.endTime || 0) - (a.startTime || a.endTime || 0);
  });
  return tasks.slice(0, 60);
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function parseMaterialsHtml(html, { courseId = "", classId = "", cpi = "", baseOrigin = "https://mooc2-ans.chaoxing.com" } = {}) {
  const src = String(html || "");
  if (!src || src.length < 40) return [];
  const out = [];
  const seen = new Set();

  // Match <li> or <tr> rows containing dataid / data-id / objectid / afolder / downloadData / source=
  const rowRe = /<(li|tr)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = rowRe.exec(src)) !== null) {
    const attrs = m[2] || "";
    const inner = m[3] || "";
    const full = attrs + " " + inner;
    if (!/(?:dataid|data-id|objectid|afolder|downloadData|downloadFile|dataName|file-name|data-name|source=|stu-datalist|coursedata\?)/i.test(full)) {
      continue;
    }

    // Extract raw href if present (supports both absolute and relative Chaoxing links)
    let rawHref = "";
    const hrefMatch = inner.match(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i);
    if (hrefMatch) {
      const h = decodeHtmlEntities(hrefMatch[1]).trim();
      if (h && !h.startsWith("javascript:") && h !== "#") {
        if (/^https?:\/\//i.test(h)) rawHref = h;
        else if (h.startsWith("/")) rawHref = `${baseOrigin}${h}`;
        else if (h.startsWith("?")) rawHref = `${baseOrigin}/mooc2-ans/coursedata/stu-datalist${h}`;
      }
    }

    // Parse Chaoxing Mooc2 toOpen(dataName, type, dataId, objectId, url, ..., clazzId, enc, ...)
    const toOpenArgs = [];
    const toOpenM = full.match(/\btoOpen\s*\(([\s\S]*?)\)/i);
    if (toOpenM) {
      const argRe = /'([^']*)'|"([^"]*)"|([0-9]+)/g;
      let am;
      while ((am = argRe.exec(toOpenM[1])) !== null) {
        toOpenArgs.push(am[1] ?? am[2] ?? am[3] ?? "");
      }
    }
    const toOpenType = String(toOpenArgs[1] || "").trim().toLowerCase();
    const toOpenDataId = String(toOpenArgs[2] || "").trim();
    const toOpenObjId = String(toOpenArgs[3] || "").trim();
    const toOpenUrl = String(toOpenArgs[4] || "").trim();
    const toOpenEnc = String(toOpenArgs[9] || "").trim();

    const dataId = (
      toOpenDataId
      || attrs.match(/\b(?:dataid|data-id|data-dataid|fileid|resid)\s*=\s*["']?([a-zA-Z0-9_-]+)["']?/i)?.[1]
      || attrs.match(/\bdata\s*=\s*["']?(\d+)["']?/i)?.[1]
      || inner.match(/\b(?:dataid|data-id|data-dataid|fileid|resid)\s*=\s*["']?([a-zA-Z0-9_-]+)["']?/i)?.[1]
      || inner.match(/\bdata\s*=\s*["']?(\d{4,})["']?/i)?.[1]
      || rawHref.match(/[?&](?:dataId|id)=([a-zA-Z0-9_-]+)/i)?.[1]
      || inner.match(/[?&](?:dataId|id)=([a-zA-Z0-9_-]+)/i)?.[1]
      || full.match(/(?:openFolder|enterFolder|openDir|openData|dataClick)\s*\(\s*["']?(\d+)["']?/i)?.[1]
      || attrs.match(/\bid\s*=\s*["'](?:data_|tr_|file_|folder_)?(\d{4,})["']/i)?.[1]
      || inner.match(/\bvalue\s*=\s*["'](\d{4,})["']/i)?.[1]
      || ""
    ).trim();

    const objectId = (
      toOpenObjId
      || full.match(/\b(?:objectid|data-objectid)\s*=\s*["']([a-zA-Z0-9_-]{8,})["']/i)?.[1]
      || ""
    ).trim();

    const enc = (
      toOpenEnc
      || attrs.match(/\b(?:data-enc|enc)\s*=\s*["']([a-zA-Z0-9_-]{6,})["']/i)?.[1]
      || inner.match(/\b(?:data-enc|enc)\s*=\s*["']([a-zA-Z0-9_-]{6,})["']/i)?.[1]
      || rawHref.match(/[?&]enc=([a-zA-Z0-9_-]{6,})/i)?.[1]
      || inner.match(/[?&]enc=([a-zA-Z0-9_-]{6,})/i)?.[1]
      || full.match(/(?:openFolder|enterFolder|openData)\s*\([^)]*["']([a-fA-F0-9]{16,})["']/i)?.[1]
      || ""
    ).trim();

    // Extract title / file name from common Chaoxing attributes or link text
    let name = "";
    const nameAttr = attrs.match(/\b(?:data-name|dataname|filename)\s*=\s*["']([^"']+)["']/i)
      || inner.match(/<(?:a|span|p|div)[^>]*class\s*=\s*["'][^"']*(?:name|title|file|dataName|overHidden)[^"']*["'][^>]*title\s*=\s*["']([^"']+)["']/i)
      || inner.match(/<a[^>]*title\s*=\s*["']([^"']+)["']/i)
      || inner.match(/<span[^>]*title\s*=\s*["']([^"']+)["']/i)
      || inner.match(/<a[^>]*>([\s\S]*?)<\/a>/i)
      || inner.match(/<(?:span|p|div)[^>]*class\s*=\s*["'][^"']*(?:name|title|file-name|dataName)[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|p|div)>/i);
    if (nameAttr) {
      name = decodeHtmlEntities(nameAttr[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
    } else if (toOpenArgs[0]) {
      try { name = decodeURIComponent(toOpenArgs[0]).trim(); } catch { name = toOpenArgs[0].trim(); }
    }
    if (!name || name.length > 180 || /^(?:全部资料|下载|删除|更多|操作|返回上一级|新建文件夹|上传资料|名称|大小|上传时间)$/.test(name)) {
      continue;
    }

    const extMatch = name.match(/\.([a-zA-Z0-9]{2,6})$/);
    const isFolder = toOpenType === "afolder"
      || (toOpenType ? false : (
        /\b(?:type|datatype|data-type)\s*=\s*["']?(?:afolder|folder|0)["']?/i.test(full)
        || /\bsource\s*=\s*["']?0["']?/i.test(full)
        || /\bclass\s*=\s*["'][^"']*(?:afolder|icon-folder|folder_icon|folder-icon|wjj)[^"']*["']/i.test(full)
        || /\bsrc\s*=\s*["'][^"']*(?:folder|wjj)[^"']*["']/i.test(inner)
        || /\b(?:openFolder|enterFolder|openData)\s*\(/i.test(full)
        || (Boolean(rawHref) && /(?:stu-datalist|\/coursedata\?)/i.test(rawHref) && !/downloadData/i.test(rawHref))
        || (!extMatch && !objectId && !/downloadData/i.test(rawHref))
      ));

    const dedupeKey = dataId ? `id:${dataId}` : `n:${name}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const ext = isFolder ? "FOLDER" : (extMatch ? extMatch[1].toUpperCase() : (toOpenType && toOpenType !== "file" ? toOpenType.toUpperCase() : "FILE"));
    const visibleText = decodeHtmlEntities(inner.replace(/<[^>]+>/g, " "));
    const sizeText = (visibleText.match(/\b(\d+(?:\.\d+)?\s*(?:KB|MB|GB))\b/i)?.[1] || "").replace(/\s+/g, "");
    const dateText = (visibleText.match(/\b(20\d{2}[-/]\d{1,2}[-/]\d{1,2}(?:\s+\d{1,2}:\d{2})?)\b/)?.[1] || "").trim();

    let url = "";
    if (isFolder) {
      if (rawHref && /(?:stu-datalist|coursedata)/i.test(rawHref)) {
        url = rawHref;
      } else if (dataId && courseId) {
        url = `https://mooc2-ans.chaoxing.com/mooc2-ans/coursedata/stu-datalist?courseid=${encodeURIComponent(courseId)}&clazzid=${encodeURIComponent(classId)}&cpi=${encodeURIComponent(cpi)}&ut=s&type=1&dataId=${encodeURIComponent(dataId)}${enc ? `&enc=${encodeURIComponent(enc)}` : ""}`;
      }
    } else if (/^https?:\/\//i.test(toOpenUrl)) {
      url = toOpenUrl;
    } else if (dataId && courseId) {
      url = `https://mooc1.chaoxing.com/coursedata/downloadData?dataId=${encodeURIComponent(dataId)}&classId=${encodeURIComponent(classId)}&cpi=${encodeURIComponent(cpi)}&courseId=${encodeURIComponent(courseId)}&ut=s`;
    } else if (objectId) {
      url = `https://mooc1-api.chaoxing.com/ananas/status/${encodeURIComponent(objectId)}`;
    } else if (rawHref) {
      url = rawHref;
    }

    out.push({
      id: `mat-${dataId || objectId || out.length}`,
      dataId,
      enc,
      name,
      ext,
      isFolder,
      sizeText,
      dateText,
      objectId,
      url
    });
    if (out.length >= 60) break;
  }
  return out;
}

function extractPptxTextNode(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error("无效的 .pptx 文件");
  const minPos = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是有效的 .pptx 压缩包");
  const entryCount = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  let ptr = cdOffset;
  const slides = [];
  for (let i = 0; i < entryCount && ptr + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    ptr += 46 + nameLen + extraLen + commentLen;
    const sm = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
    if (!sm) continue;
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) continue;
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const comp = buf.subarray(start, start + compSize);
    let xml = "";
    try {
      const raw = method === 0 ? comp : method === 8 ? zlib.inflateRawSync(comp) : null;
      if (raw) xml = raw.toString("utf8");
    } catch {}
    if (!xml) continue;
    const runs = [];
    const tRe = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
    let tm;
    while ((tm = tRe.exec(xml)) !== null) {
      const t = decodeHtmlEntities(tm[1]).trim();
      if (t) runs.push(t);
    }
    if (runs.length) slides.push({ num: Number(sm[1]), text: `[第 ${sm[1]} 页]\n${runs.join(" ")}` });
  }
  slides.sort((a, b) => a.num - b.num);
  return slides.map((s) => s.text).join("\n\n").trim();
}

function extractPdfTextNode(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return "";
  const rawStr = buf.toString("latin1");
  const chunks = [];
  const collectTextOps = (streamStr) => {
    const btRe = /BT([\s\S]*?)ET/g;
    let bm;
    while ((bm = btRe.exec(streamStr)) !== null) {
      const block = bm[1];
      const strRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[([\s\S]*?)\]\s*TJ/g;
      let sm;
      const line = [];
      while ((sm = strRe.exec(block)) !== null) {
        if (sm[1] !== undefined) {
          line.push(sm[1].replace(/\\([()\\])/g, "$1").replace(/\\n/g, "\n").replace(/\\r/g, ""));
        } else if (sm[2] !== undefined) {
          const innerRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
          let im;
          while ((im = innerRe.exec(sm[2])) !== null) {
            line.push(im[1].replace(/\\([()\\])/g, "$1"));
          }
        }
      }
      const joined = line.join("").replace(/[^\x20-\x7E\u4E00-\u9FFF\u3000-\u303F\uFF00-\uFFEF\n\t]/g, "").trim();
      if (joined.length >= 2) chunks.push(joined);
    }
  };
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m;
  while ((m = streamRe.exec(rawStr)) !== null && chunks.length < 400) {
    const body = Buffer.from(m[1], "latin1");
    let inflated = null;
    try { inflated = zlib.inflateSync(body); } catch {
      try { inflated = zlib.inflateRawSync(body); } catch {}
    }
    if (inflated) {
      collectTextOps(inflated.toString("latin1"));
      const utf8Txt = inflated.toString("utf8");
      if (/[\u4E00-\u9FFF]/.test(utf8Txt)) collectTextOps(utf8Txt);
    } else {
      collectTextOps(m[1]);
    }
  }
  return chunks.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function extractDocxTextNode(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error("无效的 .docx 文件");
  const minPos = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是有效的 .docx 压缩包");
  const entryCount = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  let ptr = cdOffset;
  let docXml = "";
  for (let i = 0; i < entryCount && ptr + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    ptr += 46 + nameLen + extraLen + commentLen;
    if (name === "word/document.xml") {
      if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) break;
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const comp = buf.subarray(start, start + compSize);
      const raw = method === 0 ? comp : method === 8 ? zlib.inflateRawSync(comp) : null;
      if (raw) docXml = raw.toString("utf8");
      break;
    }
  }
  if (!docXml) throw new Error("未在 .docx 中找到正文 (word/document.xml)");
  const paras = [];
  const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm;
  while ((pm = pRe.exec(docXml)) !== null) {
    const inner = pm[1]
      .replace(/<w:tab\b[^>]*\/>/g, "\t")
      .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n");
    const texts = [];
    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tm;
    while ((tm = tRe.exec(inner)) !== null) {
      texts.push(decodeHtmlEntities(tm[1]));
    }
    const line = texts.join("").trim();
    if (line) paras.push(line);
  }
  return paras.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function parseTaskHtml(html) {
  const src = String(html || "");
  if (!src) return { content: "", attachments: [] };
  const attachments = [];
  const seen = new Set();

  // Extract embedded Chaoxing attachments (objectid / downloadData / file links)
  const objRe = /<[^>]*\b(?:objectid|data-objectid)\s*=\s*["']([a-zA-Z0-9_-]{8,})["'][^>]*>/gi;
  let om;
  while ((om = objRe.exec(src)) !== null) {
    const tag = om[0];
    const oid = om[1];
    if (seen.has(oid)) continue;
    seen.add(oid);
    const nM = tag.match(/\b(?:name|filename|data-name|title)\s*=\s*["']([^"']+)["']/i);
    const name = decodeHtmlEntities(nM ? nM[1] : `附件_${oid.slice(0, 8)}`).trim();
    const extM = name.match(/\.([a-zA-Z0-9]{2,6})$/);
    attachments.push({
      id: `att-${oid}`,
      objectId: oid,
      name,
      ext: extM ? extM[1].toUpperCase() : "FILE",
      url: `https://mooc1-api.chaoxing.com/ananas/status/${encodeURIComponent(oid)}`
    });
  }

  const linkRe = /<a\b[^>]*href\s*=\s*["'](https?:\/\/[^"']+(?:downloadData|cldisk|chaoxing\.com\/[^\s"']*\.(?:docx?|pdf|pptx?|xlsx?|txt|zip|rar))[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lm;
  while ((lm = linkRe.exec(src)) !== null) {
    const u = decodeHtmlEntities(lm[1]).trim();
    if (seen.has(u)) continue;
    seen.add(u);
    const name = decodeHtmlEntities(lm[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) || "课程附件";
    const extM = name.match(/\.([a-zA-Z0-9]{2,6})$/);
    attachments.push({
      id: `att-${attachments.length}`,
      objectId: "",
      name,
      ext: extM ? extM[1].toUpperCase() : "FILE",
      url: u
    });
  }

  // Strip noise and convert HTML body into clean readable text
  const cleaned = src
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const lines = decodeHtmlEntities(cleaned)
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter((l) => l.length > 0 && !/^(?:返回|提交|保存|暂存|取消|确定|关闭|查看详情|展开|收起)$/.test(l));
  const content = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 8000);
  return { content, attachments: attachments.slice(0, 20) };
}

function extractGroupsFromPayload(raw) {
  const groups = [];
  if (!raw || typeof raw !== "object") return groups;
  const d = raw.data && typeof raw.data === "object" ? raw.data : raw;
  const candidates = [
    d.groupList,
    d.groups,
    d.teamList,
    d.taskGroupList,
    d.submittedGroupList,
    d.unsubmittedGroupList,
    d.list,
    Array.isArray(d) ? d : null
  ];
  const arr = candidates.find((x) => Array.isArray(x)) || [];
  for (let i = 0; i < arr.length; i++) {
    const g = arr[i];
    if (!g || typeof g !== "object") continue;
    const gName = String(g.groupName || g.name || g.teamName || g.title || `第 ${i + 1} 组`).trim();
    const rawMembers = Array.isArray(g.memberList) ? g.memberList
      : Array.isArray(g.members) ? g.members
      : Array.isArray(g.groupUserList) ? g.groupUserList
      : Array.isArray(g.userList) ? g.userList
      : Array.isArray(g.students) ? g.students
      : Array.isArray(g.stuList) ? g.stuList
      : Array.isArray(g.personList) ? g.personList
      : [];
    let leader = String(g.leaderName || g.leader || g.captainName || g.groupLeaderName || "").trim();
    const members = [];
    for (const mem of rawMembers) {
      if (typeof mem === "string") {
        const s = mem.trim();
        if (s && !members.includes(s)) members.push(s);
        continue;
      }
      if (!mem || typeof mem !== "object") continue;
      const mName = String(mem.name || mem.realName || mem.uname || mem.userName || mem.studentName || mem.personName || "").trim();
      if (!mName) continue;
      const isLdr = mem.isLeader === 1 || mem.isLeader === true || mem.role === 1 || mem.identity === 1 || /组长|队长/.test(String(mem.roleName || ""));
      if (isLdr && !leader) leader = mName;
      if (!members.includes(mName)) members.push(mName);
    }
    const status = String(g.statusName || g.submitStatusText || (g.isSubmit === 1 || g.submitStatus === 1 ? "已提交" : (g.isSubmit === 0 || g.submitStatus === 0) ? "未提交" : "")).trim();
    const rawScore = g.taskScore ?? g.score ?? g.finalScore;
    const score = rawScore !== undefined && rawScore !== null && String(rawScore).trim() !== "" ? String(rawScore).trim() : "";
    if (gName || members.length || leader) {
      groups.push({ name: gName, leader, members: members.slice(0, 40), status, score });
    }
  }
  return groups.slice(0, 40);
}

function parseGroupTaskHtml(html) {
  const base = parseTaskHtml(html);
  const src = String(html || "");
  const groups = [];
  // 1) Try embedded JSON arrays like groupList = [...] or "groupList":[...]
  const jsonRe = /(?:"?groupList"?|"?teamList"?|"?taskGroupList"?)\s*[:=]\s*(\[[\s\S]*?\])\s*(?:[,;}\n])/gi;
  let jm;
  while ((jm = jsonRe.exec(src)) !== null) {
    try {
      const parsed = JSON.parse(jm[1]);
      const g = extractGroupsFromPayload(parsed);
      if (g.length) {
        groups.push(...g);
        break;
      }
    } catch {}
  }
  // 2) Try HTML group blocks (<div class="...group..."> or <li> containing 组长/成员)
  if (!groups.length) {
    const blockRe = /<(div|li|section)\b[^>]*class\s*=\s*["'][^"']*(?:group|team|pbl-item|task-group)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi;
    let bm;
    while ((bm = blockRe.exec(src)) !== null) {
      const inner = bm[2] || "";
      const txt = decodeHtmlEntities(inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
      if (!txt || txt.length > 400) continue;
      const gNameM = inner.match(/<(?:h[1-6]|strong|span|p|div)[^>]*class\s*=\s*["'][^"']*(?:name|title|groupName)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[1-6]|strong|span|p|div)>/i);
      const gName = gNameM ? decodeHtmlEntities(gNameM[1].replace(/<[^>]+>/g, " ").trim()) : "";
      const leaderM = txt.match(/组长[：:]\s*([^\s，,、]+)/);
      const memM = txt.match(/(?:成员|组员)[：:]\s*([^\n]+)/);
      const members = memM ? memM[1].split(/[、,，\s]+/).map((s) => s.trim()).filter((s) => s && s.length <= 16) : [];
      if (gName && (leaderM || members.length)) {
        groups.push({ name: gName, leader: leaderM ? leaderM[1] : "", members: members.slice(0, 30), status: "", score: "" });
      }
      if (groups.length >= 30) break;
    }
  }
  return { ...base, groups };
}

function parseMaterials(rawData) {
  const out = [];
  const candidates = [
    rawData?.data?.list,
    rawData?.data?.dataList,
    rawData?.data,
    rawData?.list,
    rawData?.datalist
  ];
  const arr = candidates.find((x) => Array.isArray(x)) || [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.dataName || item.name || item.title || item.fileName || "").trim();
    if (!name) continue;
    const isFolder = item.type === 0 || item.isFolder === true || String(item.dataType || "").toLowerCase() === "folder";
    const extMatch = name.match(/\.([a-zA-Z0-9]{2,6})$/);
    const ext = isFolder ? "FOLDER" : (extMatch ? extMatch[1].toUpperCase() : String(item.suffix || item.ext || "FILE").toUpperCase());
    const sizeNum = Number(item.size || item.fileSize || 0);
    const sizeText = sizeNum > 1024 * 1024
      ? `${(sizeNum / (1024 * 1024)).toFixed(1)}MB`
      : sizeNum > 0
      ? `${Math.max(1, Math.round(sizeNum / 1024))}KB`
      : String(item.sizeStr || "").trim();
    const objectId = String(item.objectId || item.objectid || item.resid || "").trim();
    const rawUrl = String(item.downloadUrl || item.url || item.downPath || "").trim();
    const url = rawUrl || (objectId ? `https://mooc1-api.chaoxing.com/ananas/status/${encodeURIComponent(objectId)}` : "");
    out.push({
      id: `mat-${item.id || item.dataId || out.length}`,
      dataId: String(item.dataId || item.id || "").trim(),
      enc: String(item.enc || "").trim(),
      name,
      ext,
      isFolder,
      sizeText,
      dateText: String(item.uploadTime || item.createTimeStr || "").trim() || formatTs(item.createTime || item.uploadDate),
      objectId,
      url
    });
  }
  return out.slice(0, 60);
}

function createChaoxingClient({ fetchImpl = globalThis.fetch, initialCookies = {} } = {}) {
  const jar = { ...(initialCookies || {}) };

  async function req(url, { method = "GET", headers = {}, body, timeoutMs = 15000 } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const cookieHeader = serializeCookies(jar);
      const res = await fetchImpl(url, {
        method,
        headers: {
          "User-Agent": UA_WEB,
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
          ...headers
        },
        body,
        signal: ctrl.signal
      });
      parseSetCookies(res.headers, jar);
      return res;
    } finally {
      clearTimeout(timer);
    }
  }

  async function login({ phone, password }) {
    const uname = String(phone || "").trim();
    const pwd = String(password || "");
    if (!uname || !pwd) throw new Error("请输入学习通手机号和密码");

    const form = new URLSearchParams({
      fid: "-1",
      uname: encryptAes(uname),
      password: encryptAes(pwd),
      refer: "https://i.chaoxing.com",
      t: "true",
      forbidotherlogin: "0",
      validate: "",
      doubleFactorLogin: "0",
      independentId: "0",
      independentNameId: "0"
    });

    const res = await req("https://passport2.chaoxing.com/fanyalogin", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest",
        Origin: "https://passport2.chaoxing.com",
        Referer: "https://passport2.chaoxing.com/login"
      },
      body: form.toString()
    });

    const data = await res.json().catch(() => null);
    if (!data || !data.status) {
      throw new Error(String(data?.msg2 || data?.msg || "学习通登录失败，请检查手机号或密码"));
    }
    return {
      ok: true,
      uid: String(jar._uid || jar.UID || ""),
      phone: uname,
      cookies: { ...jar }
    };
  }

  async function getCourses() {
    const res = await req("https://mooc1-api.chaoxing.com/mycourse/backclazzdata?view=json&mcode=", {
      headers: { "User-Agent": UA_MOBILE }
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (!data || Number(data.result) !== 1) {
      if (/login|passport/i.test(text) || res.status === 401 || res.status === 403) {
        throw new Error("学习通登录已失效，请重新登录");
      }
      throw new Error(String(data?.msg || "获取学习通课程列表失败"));
    }
    return parseCourseListPayload(data);
  }

  async function fetchMaterialsPage({ courseId, classId, cpi = "", dataId = "0", enc = "", folderUrl = "" }) {
    const cid = String(courseId || "").trim();
    const clid = String(classId || "").trim();
    const cpiVal = String(cpi || "").trim();
    const did = String(dataId || "0").trim() || "0";
    const encVal = String(enc || "").trim();
    const fUrl = String(folderUrl || "").trim();
    const qDid = did && did !== "0" ? `&dataId=${encodeURIComponent(did)}` : "";
    const qEnc = encVal ? `&enc=${encodeURIComponent(encVal)}` : "";

    const matEndpoints = [];
    if (fUrl && /^https:\/\/[^/]*chaoxing\.com\//i.test(fUrl)) {
      let origin = "https://mooc2-ans.chaoxing.com";
      try { origin = new URL(fUrl).origin; } catch {}
      matEndpoints.push({
        url: fUrl,
        origin,
        headers: { "User-Agent": UA_WEB, Referer: `${origin}/` }
      });
    }
    matEndpoints.push(
      {
        url: `https://mooc2-ans.chaoxing.com/mooc2-ans/coursedata/stu-datalist?courseid=${encodeURIComponent(cid)}&clazzid=${encodeURIComponent(clid)}&cpi=${encodeURIComponent(cpiVal)}&ut=s&type=1${qDid}${qEnc}`,
        origin: "https://mooc2-ans.chaoxing.com",
        headers: { "User-Agent": UA_WEB, Referer: "https://mooc2-ans.chaoxing.com/" }
      },
      {
        url: `https://mooc1.chaoxing.com/coursedata?courseId=${encodeURIComponent(cid)}&classId=${encodeURIComponent(clid)}&type=1&ut=s&cpi=${encodeURIComponent(cpiVal)}${qDid}${qEnc}`,
        origin: "https://mooc1.chaoxing.com",
        headers: { "User-Agent": UA_WEB, Referer: "https://mooc1.chaoxing.com/" }
      },
      {
        url: `https://mooc1-api.chaoxing.com/coursedata?courseId=${encodeURIComponent(cid)}&classId=${encodeURIComponent(clid)}&cpi=${encodeURIComponent(cpiVal)}&ut=s&type=1&dataId=${encodeURIComponent(did)}${qEnc}&view=json`,
        origin: "https://mooc1-api.chaoxing.com",
        headers: { "User-Agent": UA_MOBILE }
      }
    );
    for (const ep of matEndpoints) {
      try {
        const r = await req(ep.url, { headers: ep.headers, timeoutMs: 12000 });
        if (!r || !r.ok) continue;
        const text = await r.text();
        if (!text) continue;
        const trimmed = text.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try {
            const parsed = parseMaterials(JSON.parse(trimmed));
            if (parsed.length) return parsed;
          } catch {}
        }
        const htmlParsed = parseMaterialsHtml(trimmed, { courseId: cid, classId: clid, cpi: cpiVal, baseOrigin: ep.origin });
        if (htmlParsed.length) return htmlParsed;
      } catch {}
    }
    return [];
  }

  async function getCourseMaterials({ courseId, classId, cpi = "", dataId = "0", enc = "", folderUrl = "" }) {
    const cid = String(courseId || "").trim();
    const clid = String(classId || "").trim();
    if (!cid || !clid) throw new Error("缺少课程 ID 或班级 ID");
    const materials = await fetchMaterialsPage({ courseId: cid, classId: clid, cpi, dataId, enc, folderUrl });
    return { ok: true, dataId: String(dataId || "0"), materials };
  }

  async function getCourseDetail({ courseId, classId, cpi }) {
    const cid = String(courseId || "").trim();
    const clid = String(classId || "").trim();
    const cpiVal = String(cpi || "").trim();
    if (!cid || !clid) throw new Error("缺少课程 ID 或班级 ID");

    const fields = encodeURIComponent(
      "id,bbsid,classscore,isstart,allowdownload,chatid,name,state,isfiled,visiblescore,begindate," +
      "course.fields(id,name,infocontent,imageurl,teacherfactor,jobcount,knowledge.fields(id,name,indexOrder,parentnodeid,status,layer,label))"
    );
    const clazzUrl = `https://mooc1-api.chaoxing.com/gas/clazz?id=${encodeURIComponent(clid)}&personid=${encodeURIComponent(cpiVal)}&fields=${fields}&view=json`;
    const activeUrl = `https://mobilelearn.chaoxing.com/v2/apis/active/student/activelist?fid=0&courseId=${encodeURIComponent(cid)}&classId=${encodeURIComponent(clid)}&showNotStartedActive=0`;
    const workUrl = `https://mooc1-api.chaoxing.com/work/stu-work?courseId=${encodeURIComponent(cid)}&classId=${encodeURIComponent(clid)}&cpi=${encodeURIComponent(cpiVal)}&view=json`;

    const [clazzRes, activeRes, workRes, materials] = await Promise.all([
      req(clazzUrl, { headers: { "User-Agent": UA_MOBILE } }).catch(() => null),
      req(activeUrl, { headers: { "User-Agent": UA_MOBILE } }).catch(() => null),
      req(workUrl, { headers: { "User-Agent": UA_MOBILE } }).catch(() => null),
      fetchMaterialsPage({ courseId: cid, classId: clid, cpi: cpiVal, dataId: "0" })
    ]);

    const clazzData = clazzRes ? await clazzRes.json().catch(() => null) : null;
    const activeData = activeRes ? await activeRes.json().catch(() => null) : null;
    const workData = workRes ? await workRes.json().catch(() => null) : null;

    // Extract node IDs to fetch per-chapter task completion counts
    const courseList = Array.isArray(clazzData?.data) ? clazzData.data : [clazzData || {}];
    const root = courseList[0] || {};
    const courseArr = Array.isArray(root?.course?.data) ? root.course.data : [root?.course || {}];
    const courseObj = courseArr[0] || {};
    const rawNodes = Array.isArray(courseObj?.knowledge?.data) ? courseObj.knowledge.data : [];
    const nodeIds = rawNodes.map((n) => String(n?.id || "")).filter(Boolean);

    let jobsMap = {};
    if (nodeIds.length) {
      const form = new URLSearchParams({
        view: "json",
        nodes: nodeIds.join(","),
        clazzid: clid,
        courseid: cid,
        cpi: cpiVal,
        userid: String(jar._uid || jar.UID || "")
      });
      const jobsRes = await req("https://mooc1-api.chaoxing.com/job/myjobsnodesmap", {
        method: "POST",
        headers: {
          "User-Agent": UA_MOBILE,
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
        },
        body: form.toString()
      }).catch(() => null);
      if (jobsRes) {
        const jData = await jobsRes.json().catch(() => null);
        if (jData && typeof jData === "object") {
          jobsMap = (jData.data && typeof jData.data === "object") ? jData.data : jData;
        }
      }
    }

    const { chapters, summary } = parseChapterTree(clazzData, jobsMap);
    const tasks = parseActiveTasks(activeData, workData);
    const activeTaskCount = tasks.filter((t) => t.status === "active").length;

    return {
      ok: true,
      courseId: cid,
      classId: clid,
      cpi: cpiVal,
      summary: { ...summary, activeTaskCount, materialCount: materials.length },
      chapters,
      tasks,
      materials,
      fetchedAt: Date.now()
    };
  }

  async function getTaskDetail({ kind = "", activeType = 0, rawId = "", url = "", courseId = "", classId = "", cpi = "", title = "" }) {
    const cid = String(courseId || "").trim();
    const clid = String(classId || "").trim();
    const cpiVal = String(cpi || "").trim();
    const rid = String(rawId || "").trim();
    const taskUrl = String(url || "").trim();
    const isGroupTask = Number(activeType) === 35 || /分组/.test(String(title || ""));

    let mergedParts = [];
    let mergedAttachments = [];
    let mergedGroups = [];
    let resolvedUrl = taskUrl;
    let resolvedTitle = String(title || "");
    let rawPptInfo = null;

    const mergeAtts = (list) => {
      const seen = new Set(mergedAttachments.map((a) => a.objectId || a.url || a.name));
      for (const a of list || []) {
        const k = a.objectId || a.url || a.name;
        if (k && !seen.has(k)) {
          seen.add(k);
          mergedAttachments.push(a);
        }
      }
    };

    if (kind === "activity" && rid) {
      const infoUrl = `https://mobilelearn.chaoxing.com/v2/apis/active/getPPTActiveInfo?activeId=${encodeURIComponent(rid)}`;
      try {
        const r = await req(infoUrl, { headers: { "User-Agent": UA_MOBILE }, timeoutMs: 12000 });
        if (r && r.ok) {
          const j = await r.json().catch(() => null);
          const d = j?.data || j;
          rawPptInfo = d;
          if (d && typeof d === "object") {
            if (d.name) {
              resolvedTitle = String(d.name).trim();
              mergedParts.push(`标题：${resolvedTitle}`);
            }
            if (d.content) {
              const rawContent = String(d.content).trim();
              let handledJson = false;
              if (rawContent.startsWith("{") || rawContent.startsWith("[")) {
                try {
                  const cj = JSON.parse(rawContent);
                  if (cj && typeof cj === "object") {
                    handledJson = true;
                    const stuLink = String(cj.stuUrl || cj.studentUrl || cj.mobileUrl || cj.url || "").trim();
                    if (stuLink && /^https?:\/\//i.test(stuLink)) resolvedUrl = stuLink;
                    for (const k of ["desc", "description", "intro", "requirement", "prompt", "notice", "text", "content"]) {
                      const val = typeof cj[k] === "string" ? cj[k].trim() : "";
                      if (val && !val.startsWith("http") && !val.startsWith("{")) {
                        mergedParts.push(decodeHtmlEntities(val.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()));
                      }
                    }
                    if (!isGroupTask && mergedParts.length <= 1) {
                      mergedParts.push("该任务为学习通在线互动/评测活动，点击下方按钮前往查看。");
                    }
                  }
                } catch {}
              }
              if (!handledJson) {
                mergedParts.push(decodeHtmlEntities(rawContent.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()));
              }
            }
            if (Array.isArray(d.questionList) && d.questionList.length) {
              d.questionList.slice(0, 30).forEach((q, idx) => {
                const qText = decodeHtmlEntities(String(q?.content || q?.title || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
                if (qText) mergedParts.push(`${idx + 1}. ${qText}`);
                if (Array.isArray(q?.answer)) {
                  q.answer.forEach((opt) => {
                    const oTxt = decodeHtmlEntities(String(opt?.content || opt?.name || "").replace(/<[^>]+>/g, " ").trim());
                    if (oTxt) mergedParts.push(`   - ${opt?.name ? opt.name + ". " : ""}${oTxt}`);
                  });
                }
              });
            }
            const gFromInfo = extractGroupsFromPayload(d);
            if (gFromInfo.length) mergedGroups = gFromInfo;
            const fileArr = Array.isArray(d.fileObjects) ? d.fileObjects : (Array.isArray(d.attachList) ? d.attachList : []);
            mergeAtts(fileArr.map((f, idx) => {
              const oid = String(f?.objectId || f?.objectid || "").trim();
              const fname = String(f?.name || f?.fileName || (oid ? `附件_${oid.slice(0, 8)}` : "")).trim();
              if (!fname) return null;
              const extM = fname.match(/\.([a-zA-Z0-9]{2,6})$/);
              return {
                id: `att-${oid || idx}`,
                objectId: oid,
                name: fname,
                ext: extM ? extM[1].toUpperCase() : "FILE",
                url: String(f?.url || f?.downloadUrl || (oid ? `https://mooc1-api.chaoxing.com/ananas/status/${encodeURIComponent(oid)}` : "")).trim()
              };
            }).filter(Boolean));
          }
        }
      } catch {}

      // For group tasks (activeType=35), also inspect parentid (cloned task prompt), /v2/apis/task/* with clazzId, and pptInfo structured metadata
      if (isGroupTask) {
        if (rawPptInfo && typeof rawPptInfo === "object") {
          const metaLines = [];
          if (rawPptInfo.starttimeStr) metaLines.push(`发布时间：${rawPptInfo.starttimeStr}`);
          if (rawPptInfo.endTime || rawPptInfo.endtimeStr || rawPptInfo.restTime) {
            metaLines.push(`截止/状态：${rawPptInfo.endTime || rawPptInfo.endtimeStr || rawPptInfo.restTime}`);
          }
          if (rawPptInfo.groupNum || rawPptInfo.maxStuNumOneGroup) {
            const gParts = [];
            if (rawPptInfo.groupNum) gParts.push(`共 ${rawPptInfo.groupNum} 组`);
            if (rawPptInfo.maxStuNumOneGroup) gParts.push(`每组最多 ${rawPptInfo.maxStuNumOneGroup} 人`);
            metaLines.push(`分组规则：${gParts.join(" · ")}`);
          }
          if (rawPptInfo.onlyLeaderSubmit !== undefined && rawPptInfo.onlyLeaderSubmit !== null) {
            metaLines.push(`提交要求：${Number(rawPptInfo.onlyLeaderSubmit) === 1 ? "仅组长提交" : "组内成员均可提交"}`);
          }
          const weights = [];
          if (Number(rawPptInfo.weightTeacher) > 0) weights.push(`教师 ${rawPptInfo.weightTeacher}%`);
          if (Number(rawPptInfo.weightWithInGroup) > 0) weights.push(`组内互评 ${rawPptInfo.weightWithInGroup}%`);
          if (Number(rawPptInfo.weightBetween) > 0) weights.push(`组间互评 ${rawPptInfo.weightBetween}%`);
          if (Number(rawPptInfo.weightSelf) > 0) weights.push(`自评 ${rawPptInfo.weightSelf}%`);
          if (weights.length) metaLines.push(`评分权重：${weights.join(" · ")}`);
          if (metaLines.length) mergedParts.push(metaLines.join("\n"));
        }

        const taskInfoUrls = [
          `https://mobilelearn.chaoxing.com/v2/apis/task/getSubmittedTaskGroup?activeId=${encodeURIComponent(rid)}&courseId=${encodeURIComponent(cid)}&clazzId=${encodeURIComponent(clid)}`,
          `https://mobilelearn.chaoxing.com/v2/apis/group/getGroupList?courseId=${encodeURIComponent(cid)}&classId=${encodeURIComponent(clid)}&activeId=${encodeURIComponent(rid)}`,
          `https://mobilelearn.chaoxing.com/v2/apis/task/getTaskQuestion?activeId=${encodeURIComponent(rid)}&courseId=${encodeURIComponent(cid)}&clazzId=${encodeURIComponent(clid)}`
        ];
        if (rawPptInfo?.parentid && String(rawPptInfo.parentid) !== rid) {
          taskInfoUrls.unshift(`https://mobilelearn.chaoxing.com/v2/apis/active/getPPTActiveInfo?activeId=${encodeURIComponent(String(rawPptInfo.parentid))}`);
        }
        const taskJsonRes = await Promise.all(
          taskInfoUrls.map((u) => req(u, { headers: { "User-Agent": UA_MOBILE }, timeoutMs: 9000 }).then((r) => (r && r.ok ? r.json().catch(() => null) : null)).catch(() => null))
        );
        for (const gj of taskJsonRes) {
          if (!gj || typeof gj !== "object") continue;
          const gd = (gj.data && typeof gj.data === "object") ? gj.data : gj;
          const gList = extractGroupsFromPayload(gj);
          if (gList.length && gList.length > mergedGroups.length) mergedGroups = gList;
          for (const k of ["content", "taskContent", "desc", "description", "requirement", "intro", "question"]) {
            const val = typeof gd[k] === "string" ? gd[k].trim() : "";
            if (val && !val.startsWith("http") && !val.startsWith("{")) {
              const clean = decodeHtmlEntities(val.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
              if (clean && !mergedParts.some((p) => p.includes(clean.slice(0, 20)))) mergedParts.push(clean);
            }
          }
          const fArr = Array.isArray(gd.fileObjects) ? gd.fileObjects : (Array.isArray(gd.attachList) ? gd.attachList : (Array.isArray(gd.fileList) ? gd.fileList : []));
          if (fArr.length) {
            mergeAtts(fArr.map((f, idx) => {
              const oid = String(f?.objectId || f?.objectid || "").trim();
              const fname = String(f?.name || f?.fileName || (oid ? `附件_${oid.slice(0, 8)}` : "")).trim();
              if (!fname) return null;
              const extM = fname.match(/\.([a-zA-Z0-9]{2,6})$/);
              return {
                id: `att-${oid || idx}`,
                objectId: oid,
                name: fname,
                ext: extM ? extM[1].toUpperCase() : "FILE",
                url: String(f?.url || f?.downloadUrl || (oid ? `https://mooc1-api.chaoxing.com/ananas/status/${encodeURIComponent(oid)}` : "")).trim()
              };
            }).filter(Boolean));
          }
        }
        if (!resolvedUrl && cid && clid) {
          resolvedUrl = `https://mobilelearn.chaoxing.com/widget/pcpick/stu/index?courseId=${encodeURIComponent(cid)}&jclassId=${encodeURIComponent(clid)}`;
        }
      }

      if (mergedParts.length || mergedAttachments.length || mergedGroups.length) {
        return {
          ok: true,
          title: resolvedTitle,
          content: mergedParts.filter(Boolean).join("\n").trim(),
          attachments: mergedAttachments,
          groups: mergedGroups,
          url: resolvedUrl
        };
      }
    }

    // Homework or fallback HTML page fetch
    const candidates = [];
    if (taskUrl && /^https?:\/\//i.test(taskUrl)) candidates.push(taskUrl);
    if (kind === "work" && rid && cid && clid) {
      candidates.push(`https://mooc1-api.chaoxing.com/work/phone/doHomeWork?courseId=${encodeURIComponent(cid)}&classId=${encodeURIComponent(clid)}&workId=${encodeURIComponent(rid)}&cpi=${encodeURIComponent(cpiVal)}`);
    }
    for (const u of candidates) {
      try {
        const r = await req(u, { headers: { "User-Agent": UA_WEB, Referer: "https://mooc1.chaoxing.com/" }, timeoutMs: 12000 });
        if (!r || !r.ok) continue;
        const html = await r.text();
        if (!html || html.length < 40) continue;
        const parsed = parseGroupTaskHtml(html);
        if (parsed.content || parsed.attachments.length || parsed.groups.length) {
          return { ok: true, title: resolvedTitle, content: parsed.content, attachments: parsed.attachments, groups: parsed.groups, url: u };
        }
      } catch {}
    }

    return { ok: true, title: resolvedTitle, content: "该任务暂无可展示的文字正文（可能为纯签到或需在学习通 App 内作答）。", attachments: [], groups: [], url: resolvedUrl };
  }

  async function resolveAndDownloadFile({ url = "", objectId = "", name = "" }) {
    let targetUrl = String(url || "").trim();
    let fileName = String(name || "").trim();
    const oid = String(objectId || "").trim();

    if (oid && (!targetUrl || targetUrl.includes("/ananas/status/"))) {
      const statusUrl = `https://mooc1-api.chaoxing.com/ananas/status/${encodeURIComponent(oid)}`;
      const sr = await req(statusUrl, { headers: { "User-Agent": UA_WEB, Referer: "https://mooc1.chaoxing.com/" }, timeoutMs: 12000 });
      if (sr && sr.ok) {
        const sj = await sr.json().catch(() => null);
        if (sj && typeof sj === "object") {
          if (sj.download) targetUrl = String(sj.download).trim();
          else if (sj.http) targetUrl = String(sj.http).trim();
          if (!fileName && sj.filename) fileName = String(sj.filename).trim();
        }
      }
    }
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      throw new Error("缺少有效的文件下载地址");
    }

    const r = await req(targetUrl, { headers: { "User-Agent": UA_WEB, Referer: "https://mooc1.chaoxing.com/" }, timeoutMs: 25000 });
    if (!r || !r.ok) throw new Error(`下载文件失败 (HTTP ${r?.status || 0})`);

    const disp = r.headers.get("content-disposition") || "";
    if (!fileName && disp) {
      const dm = disp.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)/i);
      if (dm) {
        try { fileName = decodeURIComponent(dm[1].replace(/"/g, "").trim()); } catch { fileName = dm[1].trim(); }
      }
    }
    const ab = await r.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length > 15 * 1024 * 1024) throw new Error("文件超过 15MB 限制");
    return { buf, fileName: fileName || "学习通文件", targetUrl, contentType: r.headers.get("content-type") || "" };
  }

  async function downloadFileBase64({ url = "", objectId = "", name = "" }) {
    const { buf, fileName, targetUrl } = await resolveAndDownloadFile({ url, objectId, name });
    const extM = (fileName || targetUrl).toLowerCase().match(/\.([a-z0-9]{2,6})(?:[?#]|$)/);
    return {
      ok: true,
      name: fileName,
      ext: extM ? extM[1].toUpperCase() : "DOCX",
      base64: buf.toString("base64"),
      sizeBytes: buf.length,
      url: targetUrl
    };
  }

  async function readFileText({ url = "", objectId = "", name = "" }) {
    const { buf, fileName, targetUrl, contentType } = await resolveAndDownloadFile({ url, objectId, name });
    const extM = (fileName || targetUrl).toLowerCase().match(/\.([a-z0-9]{2,6})(?:[?#]|$)/);
    const ext = extM ? extM[1] : "";
    const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
    const isPdf = ext === "pdf" || (buf.length >= 4 && buf.subarray(0, 4).toString("latin1") === "%PDF");
    let rawText = "";
    if (ext === "pptx") {
      rawText = extractPptxTextNode(buf);
    } else if (ext === "docx" || (isZip && ext !== "xlsx")) {
      try { rawText = extractDocxTextNode(buf); }
      catch { rawText = extractPptxTextNode(buf); }
    } else if (isPdf) {
      rawText = extractPdfTextNode(buf);
      if (!rawText) {
        throw new Error("该 PDF 为扫描版或使用了自定义嵌入字体，暂无法直接提取纯文本，可点击链接在浏览器查看。");
      }
    } else if (["txt", "md", "csv", "json", "xml", "html", "htm", "log"].includes(ext) || contentType.startsWith("text/")) {
      rawText = buf.toString("utf8").replace(/\r\n?/g, "\n").trim();
    } else {
      throw new Error(`暂不支持直接读取 .${ext || "该"} 格式文件正文（支持 .docx / .pptx / .pdf / .txt / .md / .csv / .json）`);
    }

    const maxChars = 14000;
    const truncated = rawText.length > maxChars;
    const text = truncated ? `${rawText.slice(0, maxChars)}\n…（文档较长，已截取前 ${maxChars} 字）` : rawText;
    return {
      ok: true,
      name: fileName,
      ext: ext ? ext.toUpperCase() : (isPdf ? "PDF" : "DOCX"),
      text,
      charCount: rawText.length,
      truncated,
      url: targetUrl
    };
  }

  return {
    login,
    getCourses,
    getCourseDetail,
    getCourseMaterials,
    getTaskDetail,
    readFileText,
    downloadFileBase64,
    getCookies: () => ({ ...jar }),
    hasSession: () => Boolean(jar._uid || jar.UID)
  };
}

module.exports = {
  encryptAes,
  parseCourseListPayload,
  parseChapterTree,
  parseActiveTasks,
  parseMaterials,
  parseMaterialsHtml,
  parseTaskHtml,
  parseGroupTaskHtml,
  extractGroupsFromPayload,
  extractDocxTextNode,
  extractPptxTextNode,
  createChaoxingClient
};
