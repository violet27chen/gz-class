/**
 * Zero-dependency client-side document text extractor.
 * Supports:
 *   - .docx (Word OpenXML via ZIP Central Directory + native DecompressionStream('deflate-raw') + XML parsing)
 *   - .txt, .md, .csv, .json (plain text)
 */

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const DEFAULT_MAX_CHARS = 16000;

const PLAIN_EXTS = new Set(["txt", "md", "markdown", "csv", "json", "log", "xml", "html", "htm"]);

function getExt(name = "") {
  const m = String(name).toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : "";
}

/**
 * Locate End of Central Directory (EOCD) and parse entries from a ZIP ArrayBuffer.
 */
function parseZipEntries(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const len = bytes.length;
  if (len < 22) throw new Error("无效的压缩文件结构");

  // Search backwards for EOCD signature 0x06054b50
  const minPos = Math.max(0, len - 65557);
  let eocdOffset = -1;
  for (let i = len - 22; i >= minPos; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("不是有效的 .docx 文件（未找到 ZIP 目录）");

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");

  const entries = new Map();
  let ptr = cdOffset;
  for (let i = 0; i < entryCount && ptr + 46 <= len; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const uncompSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    entries.set(name, { name, method, compSize, uncompSize, localHeaderOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function extractZipEntryBytes(buffer, entry) {
  const view = new DataView(buffer);
  const off = entry.localHeaderOffset;
  if (off + 30 > buffer.byteLength || view.getUint32(off, true) !== 0x04034b50) {
    throw new Error("ZIP 本地文件头损坏");
  }
  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + nameLen + extraLen;
  const compressed = new Uint8Array(buffer, dataStart, entry.compSize);

  if (entry.method === 0) {
    return compressed;
  }
  if (entry.method === 8) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("当前运行环境不支持 deflate-raw 解压");
    }
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([compressed]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error(`不支持的 ZIP 压缩方式 (${entry.method})`);
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

/**
 * Extract clean text (paragraphs + markdown-style table rows) from word/document.xml.
 * Works both in browser (DOMParser) and Node.js fallback (regex).
 */
export function extractTextFromDocxXml(xml) {
  if (!xml) return "";

  if (typeof DOMParser === "function") {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(xml, "application/xml");
      const body = doc.getElementsByTagName("w:body")[0] || doc.documentElement;
      if (body && !doc.getElementsByTagName("parsererror").length) {
        const blocks = [];

        const readPara = (pNode) => {
          const parts = [];
          const walk = (node) => {
            if (!node) return;
            const tag = node.localName || node.nodeName || "";
            if (tag === "t") {
              parts.push(node.textContent || "");
              return;
            }
            if (tag === "tab") {
              parts.push("\t");
              return;
            }
            if (tag === "br" || tag === "cr") {
              parts.push("\n");
              return;
            }
            if (node.childNodes) {
              for (let i = 0; i < node.childNodes.length; i++) {
                walk(node.childNodes[i]);
              }
            }
          };
          walk(pNode);
          return parts.join("").replace(/[ \t]+\n/g, "\n").trim();
        };

        for (let i = 0; i < body.childNodes.length; i++) {
          const child = body.childNodes[i];
          const tag = child.localName || child.nodeName || "";
          if (tag === "p") {
            const line = readPara(child);
            if (line) blocks.push(line);
          } else if (tag === "tbl") {
            const rows = child.getElementsByTagName("w:tr");
            for (let r = 0; r < rows.length; r++) {
              const cells = rows[r].getElementsByTagName("w:tc");
              const rowTexts = [];
              for (let c = 0; c < cells.length; c++) {
                const ps = cells[c].getElementsByTagName("w:p");
                const cellLines = [];
                for (let p = 0; p < ps.length; p++) {
                  const t = readPara(ps[p]);
                  if (t) cellLines.push(t);
                }
                rowTexts.push(cellLines.join(" / ").replace(/\|/g, "\\|"));
              }
              if (rowTexts.some(Boolean)) {
                blocks.push(`| ${rowTexts.join(" | ")} |`);
              }
            }
          }
        }
        return blocks.join("\n").replace(/\n{3,}/g, "\n\n").trim();
      }
    } catch {
      // Fall through to regex parser
    }
  }

  // Fallback XML text extraction (e.g. Node unit tests)
  const paras = [];
  const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm;
  while ((pm = pRe.exec(xml)) !== null) {
    const inner = pm[1]
      .replace(/<w:tab\b[^>]*\/>/g, "\t")
      .replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n");
    const texts = [];
    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tm;
    while ((tm = tRe.exec(inner)) !== null) {
      texts.push(decodeXmlEntities(tm[1]));
    }
    const line = texts.join("").trim();
    if (line) paras.push(line);
  }
  return paras.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function extractDocxArrayBuffer(buffer) {
  const entries = parseZipEntries(buffer);
  const docEntry = entries.get("word/document.xml");
  if (!docEntry) {
    throw new Error("未在 .docx 中找到正文内容 (word/document.xml)");
  }
  const decoder = new TextDecoder("utf-8");
  const mainBytes = await extractZipEntryBytes(buffer, docEntry);
  const sections = [extractTextFromDocxXml(decoder.decode(mainBytes))];

  // Also check header/footer or footnotes if present and non-empty
  for (const extraName of ["word/footnotes.xml", "word/endnotes.xml"]) {
    const extra = entries.get(extraName);
    if (extra) {
      try {
        const eb = await extractZipEntryBytes(buffer, extra);
        const et = extractTextFromDocxXml(decoder.decode(eb));
        if (et) sections.push(et);
      } catch {
        // Ignore optional notes failure
      }
    }
  }

  return sections.filter(Boolean).join("\n\n").trim();
}

export async function readDocumentFile(file, { maxChars = DEFAULT_MAX_CHARS } = {}) {
  if (!file) throw new Error("未选择文件");
  const name = String(file.name || "未命名文档");
  const ext = getExt(name);

  if (file.size > MAX_FILE_BYTES) {
    throw new Error("文件超过 15MB 限制，请精简后再上传");
  }

  if (ext === "doc") {
    throw new Error("暂不支持旧版二进制 .doc，请先另存为 .docx 格式");
  }

  let rawText = "";
  if (ext === "docx") {
    const buffer = await file.arrayBuffer();
    rawText = await extractDocxArrayBuffer(buffer);
  } else if (PLAIN_EXTS.has(ext) || String(file.type || "").startsWith("text/")) {
    rawText = (await file.text()).replace(/\r\n?/g, "\n").trim();
  } else {
    throw new Error(`暂不支持 .${ext || "未知"} 格式，支持 .docx / .txt / .md / .csv / .json`);
  }

  if (!rawText) {
    throw new Error("文档中未提取到可读文字（可能是纯图片文档）");
  }

  const truncated = rawText.length > maxChars;
  const text = truncated ? `${rawText.slice(0, maxChars)}\n…（文档较长，已截取前 ${maxChars} 字）` : rawText;

  return {
    name,
    ext: ext || "txt",
    text,
    charCount: rawText.length,
    truncated,
  };
}
