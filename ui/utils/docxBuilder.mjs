/**
 * Zero-dependency client-side Word (.docx) builder and in-place editor.
 * Produces 100% standard OOXML (.docx) compatible with Microsoft Word & WPS Office.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Pack an array of { name: string, bytes: Uint8Array } into a valid ZIP (store method=0).
 * Store method is universally supported by Word, WPS, LibreOffice, and Apple Pages.
 */
export function buildZipBytes(files) {
  const enc = new TextEncoder();
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const data = f.bytes instanceof Uint8Array ? f.bytes : enc.encode(String(f.bytes || ""));
    const crc = crc32(data);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Store
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, data);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    cdParts.push(ch);

    offset += lh.length + data.length;
  }

  let cdSize = 0;
  for (const p of cdParts) cdSize += p.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + cdSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of localParts) { out.set(p, pos); pos += p.length; }
  for (const p of cdParts) { out.set(p, pos); pos += p.length; }
  out.set(eocd, pos);
  return out;
}

function renderInlineRuns(text, baseProps = "") {
  const src = String(text || "");
  const parts = [];
  const re = /\*\*([^*]+)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m.index > last) {
      parts.push(`<w:r>${baseProps ? `<w:rPr>${baseProps}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(src.slice(last, m.index))}</w:t></w:r>`);
    }
    parts.push(`<w:r><w:rPr>${baseProps}<w:b/></w:rPr><w:t xml:space="preserve">${escapeXml(m[1])}</w:t></w:r>`);
    last = re.lastIndex;
  }
  if (last < src.length || !parts.length) {
    parts.push(`<w:r>${baseProps ? `<w:rPr>${baseProps}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(src.slice(last))}</w:t></w:r>`);
  }
  return parts.join("");
}

function buildBodyXml(title, content) {
  const lines = String(content || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];

  if (title && String(title).trim()) {
    const t = String(title).trim();
    const firstNonEmpty = lines.find((l) => l.trim()) || "";
    if (!firstNonEmpty.replace(/^#+\s*/, "").includes(t)) {
      blocks.push(
        `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="240"/></w:pPr>` +
        `<w:r><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr><w:t>${escapeXml(t)}</w:t></w:r></w:p>`
      );
    }
  }

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) { i++; continue; }

    // Markdown table
    if (line.includes("|") && i + 1 < lines.length && /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(lines[i + 1].trim())) {
      const parseRow = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = parseRow(lines[i]);
      i += 2;
      const rows = [headers];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      const trs = rows.map((r, ri) => {
        const tcs = headers.map((_, ci) => {
          const cell = r[ci] || "";
          const rPr = ri === 0 ? "<w:b/>" : "";
          return `<w:tc><w:tcPr><w:tcW w:w="2200" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>${renderInlineRuns(cell, rPr)}</w:p></w:tc>`;
        }).join("");
        return `<w:tr>${tcs}</w:tr>`;
      }).join("");
      blocks.push(
        `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>` +
        `<w:top w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
        `<w:left w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
        `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
        `<w:right w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
        `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="DDDDDD"/>` +
        `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="DDDDDD"/>` +
        `</w:tblBorders></w:tblPr>${trs}</w:tbl>`
      );
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      const sz = lvl === 1 ? "32" : lvl === 2 ? "28" : "24";
      blocks.push(
        `<w:p><w:pPr><w:spacing w:before="220" w:after="120"/></w:pPr>` +
        `${renderInlineRuns(hMatch[2].trim(), `<w:b/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`)}</w:p>`
      );
      i++;
      continue;
    }

    // Bullet item
    const bMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bMatch) {
      blocks.push(
        `<w:p><w:pPr><w:ind w:left="420" w:hanging="210"/><w:spacing w:after="100" w:line="320" w:lineRule="auto"/></w:pPr>` +
        `${renderInlineRuns("• " + bMatch[1].trim())}</w:p>`
      );
      i++;
      continue;
    }

    // Normal paragraph
    blocks.push(
      `<w:p><w:pPr><w:spacing w:after="140" w:line="360" w:lineRule="auto"/></w:pPr>${renderInlineRuns(line)}</w:p>`
    );
    i++;
  }

  return blocks.join("");
}

/**
 * Create a brand-new .docx Uint8Array from title + Markdown/text content.
 */
export function buildDocxBytes({ title = "", content = "" }) {
  const enc = new TextEncoder();
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑" w:cs="Calibri"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`;

  const bodyXml = buildBodyXml(title, content);
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return buildZipBytes([
    { name: "[Content_Types].xml", bytes: enc.encode(contentTypes) },
    { name: "_rels/.rels", bytes: enc.encode(rels) },
    { name: "word/_rels/document.xml.rels", bytes: enc.encode(docRels) },
    { name: "word/styles.xml", bytes: enc.encode(styles) },
    { name: "word/document.xml", bytes: enc.encode(documentXml) }
  ]);
}

/**
 * Edit an existing .docx ArrayBuffer in-place using find/replace pairs,
 * preserving ALL original styles, images, headers, footers, and layout.
 */
export async function editDocxInPlace(arrayBuffer, replacements = []) {
  const view = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);
  const len = bytes.length;
  if (len < 22) throw new Error("无效的 .docx 文件");

  const minPos = Math.max(0, len - 65557);
  let eocdOffset = -1;
  for (let i = len - 22; i >= minPos; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("不是有效的 .docx 文件");

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const dec = new TextDecoder("utf-8");
  const enc = new TextEncoder();

  const outFiles = [];
  let ptr = cdOffset;
  let appliedCount = 0;

  for (let i = 0; i < entryCount && ptr + 46 <= len; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOff = view.getUint32(ptr + 42, true);
    const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    const lNameLen = view.getUint16(localOff + 26, true);
    const lExtraLen = view.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const comp = bytes.subarray(start, start + compSize);

    let rawBytes;
    if (method === 0) {
      rawBytes = comp;
    } else if (method === 8 && typeof DecompressionStream === "function") {
      const ds = new DecompressionStream("deflate-raw");
      const stream = new Blob([comp]).stream().pipeThrough(ds);
      rawBytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else {
      throw new Error(`无法解压 .docx 条目 ${name} (method=${method})`);
    }

    if (name === "word/document.xml" && Array.isArray(replacements) && replacements.length) {
      let xml = dec.decode(rawBytes);
      // Merge split <w:t> runs inside paragraphs if a search phrase spans multiple runs
      for (const rep of replacements) {
        const find = String(rep?.find || "");
        const replace = String(rep?.replace ?? "");
        if (!find) continue;
        const escapedFind = escapeXml(find);
        const escapedRep = escapeXml(replace);
        if (xml.includes(escapedFind)) {
          xml = xml.split(escapedFind).join(escapedRep);
          appliedCount++;
        } else {
          // Fallback: match across adjacent <w:t> tags within the same <w:p>
          xml = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (pXml) => {
            const plain = Array.from(pXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) => m[1]).join("");
            if (!plain.includes(escapedFind)) return pXml;
            const nextPlain = plain.split(escapedFind).join(escapedRep);
            let firstReplaced = false;
            appliedCount++;
            return pXml.replace(/<w:t\b[^>]*>[\s\S]*?<\/w:t>/g, (tTag) => {
              if (!firstReplaced) {
                firstReplaced = true;
                return `<w:t xml:space="preserve">${nextPlain}</w:t>`;
              }
              return `<w:t></w:t>`;
            });
          });
        }
      }
      rawBytes = enc.encode(xml);
    }

    outFiles.push({ name, bytes: rawBytes });
  }

  return { bytes: buildZipBytes(outFiles), appliedCount };
}

export function uint8ToBase64(u8) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToUint8(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
