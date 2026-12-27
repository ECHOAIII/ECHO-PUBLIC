// ECHO bounded server-side extraction for OOXML and basic text PDFs.
// No database writes. ZIP/XML parsing is intentionally narrow and resource-capped.
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_OUTPUT = 30000;
const MAX_ZIP_ENTRIES = 200;
const MAX_ZIP_ENTRY_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 10 * 1024 * 1024;

function extOf(name) {
  const clean = String(name || "").split(/[\\/]/).pop() || "";
  const dot = clean.lastIndexOf(".");
  return dot > 0 ? clean.slice(dot + 1).toLowerCase() : "";
}
function boundedText(value, format) {
  const clean = String(value || "").replace(/\u0000/g, "").replace(/\r\n?/g, "\n").trim();
  if (!clean) return { supported: false, reason: "no_extractable_text", text: "", truncated: false, characters: 0, format };
  const truncated = clean.length > MAX_DOCUMENT_OUTPUT;
  const text = truncated ? clean.slice(0, MAX_DOCUMENT_OUTPUT) : clean;
  return { supported: true, text, truncated, characters: text.length, format };
}
function readU16(v, p) { return v[p] | (v[p + 1] << 8); }
function readU32(v, p) { return (v[p] | (v[p + 1] << 8) | (v[p + 2] << 16) | (v[p + 3] << 24)) >>> 0; }
function decodeUtf8(bytes) { return new TextDecoder("utf-8").decode(bytes); }
async function inflateRaw(bytes, maxBytes) {
  if (typeof DecompressionStream !== "function") throw new Error("This Worker runtime does not support ZIP deflate extraction.");
  let stream;
  try { stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")); }
  catch { throw new Error("ZIP deflate decompression is unavailable in this Worker runtime."); }
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Expanded document exceeds the safe extraction limit.");
      }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}
async function readZip(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 22 || bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error("Invalid or oversized Office document.");
  const min = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= min; i--) {
    if (readU32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Office archive directory is missing.");
  const disk = readU16(bytes, eocd + 4);
  const centralDisk = readU16(bytes, eocd + 6);
  const entries = readU16(bytes, eocd + 10);
  const centralSize = readU32(bytes, eocd + 12);
  const centralOffset = readU32(bytes, eocd + 16);
  if (disk || centralDisk || entries > MAX_ZIP_ENTRIES || centralOffset + centralSize > eocd) throw new Error("Unsupported or unsafe Office archive layout.");
  const files = new Map();
  let cursor = centralOffset;
  let expandedTotal = 0;
  for (let n = 0; n < entries; n++) {
    if (readU32(bytes, cursor) !== 0x02014b50) throw new Error("Invalid ZIP central directory.");
    const flags = readU16(bytes, cursor + 8);
    const method = readU16(bytes, cursor + 10);
    const compressedSize = readU32(bytes, cursor + 20);
    const expandedSize = readU32(bytes, cursor + 24);
    const nameLength = readU16(bytes, cursor + 28);
    const extraLength = readU16(bytes, cursor + 30);
    const commentLength = readU16(bytes, cursor + 32);
    const localOffset = readU32(bytes, cursor + 42);
    const name = decodeUtf8(bytes.subarray(cursor + 46, cursor + 46 + nameLength)).replace(/\\/g, "/");
    cursor += 46 + nameLength + extraLength + commentLength;
    if (!name || name.startsWith("/") || name.split("/").includes("..")) throw new Error("Unsafe ZIP entry path.");
    if (flags & 1) throw new Error("Encrypted Office files are not supported.");
    if (!name.endsWith("/")) {
      if (expandedSize > MAX_ZIP_ENTRY_BYTES) throw new Error("Office archive entry exceeds the extraction limit.");
      expandedTotal += expandedSize;
      if (expandedTotal > MAX_ZIP_TOTAL_BYTES) throw new Error("Office archive expands beyond the safe limit.");
      if (compressedSize === 0 ? expandedSize > 0 : expandedSize / compressedSize > 100) throw new Error("Office archive compression ratio is unsafe.");
      if (readU32(bytes, localOffset) !== 0x04034b50) throw new Error("Invalid ZIP local file header.");
      const localNameLength = readU16(bytes, localOffset + 26);
      const localExtraLength = readU16(bytes, localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > bytes.length) throw new Error("ZIP entry is truncated.");
      const packed = bytes.subarray(dataStart, dataEnd);
      let data;
      if (method === 0) data = packed.slice();
      else if (method === 8) data = await inflateRaw(packed, Math.min(expandedSize, MAX_ZIP_ENTRY_BYTES));
      else throw new Error("Unsupported ZIP compression method.");
      if (data.byteLength !== expandedSize) throw new Error("ZIP entry size does not match its directory record.");
      files.set(name, data);
    }
  }
  return files;
}
function xmlDecode(s) {
  return String(s || "").replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#([0-9]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function xmlText(xml) {
  return [...String(xml).matchAll(/<(?:[A-Za-z0-9_]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?t>/g)].map(m => xmlDecode(m[1])).join("");
}
function extractDocx(files) {
  const doc = files.get("word/document.xml");
  if (!doc) throw new Error("DOCX main document part is missing.");
  const xml = decodeUtf8(doc);
  const paragraphs = [];
  for (const match of xml.matchAll(/<(?:[A-Za-z0-9_]+:)?p(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?p>/g)) {
    const text = xmlText(match[1]);
    if (text) paragraphs.push(text);
  }
  return boundedText(paragraphs.join("\n"), "docx");
}
function normalizeZipTarget(target) {
  const parts = [];
  for (const part of String(target || "").replace(/^\/+/, "").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop(); else parts.push(part);
  }
  return parts.join("/");
}
function extractPptx(files) {
  const slideEntries = [...files.entries()]
    .map(([path, bytes]) => ({ path, bytes, match: path.match(/^ppt\/slides\/slide(\d+)\.xml$/i) }))
    .filter(item => item.match)
    .sort((a, b) => Number(a.match[1]) - Number(b.match[1]));
  if (!slideEntries.length) throw new Error("PPTX presentation contains no readable slides.");

  const output = [];
  for (const slide of slideEntries.slice(0, 200)) {
    const number = Number(slide.match[1]);
    const xml = decodeUtf8(slide.bytes);
    const paragraphs = [];
    for (const paragraph of xml.matchAll(/<(?:[A-Za-z0-9_]+:)?p(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?p>/g)) {
      const value = xmlText(paragraph[1]);
      if (value) paragraphs.push(value);
    }
    const descriptions = [...xml.matchAll(/<(?:[A-Za-z0-9_]+:)?cNvPr\b([^>]*)\/?\s*>/g)]
      .map(match => {
        const attrs = match[1];
        const descr = attrs.match(/\bdescr="([^"]*)"/)?.[1];
        const title = attrs.match(/\btitle="([^"]*)"/)?.[1];
        return xmlDecode(descr || title || "");
      }).filter(Boolean);
    output.push("[الشريحة " + number + "]");
    if (paragraphs.length) output.push(paragraphs.join("\n"));
    if (descriptions.length) output.push("[أوصاف الصور والعناصر: " + descriptions.join("؛ ") + "]");
  }

  // Read cached chart labels/values and text stored in SmartArt data parts.
  const chartEntries = [...files.entries()].map(([path, bytes]) => ({ path, bytes, match: path.match(/^ppt\/charts\/chart(\d+)\.xml$/i) })).filter(item => item.match).sort((a, b) => Number(a.match[1]) - Number(b.match[1]));
  for (const chart of chartEntries.slice(0, 100)) {
    const xml = decodeUtf8(chart.bytes);
    const values = [...xml.matchAll(/<(?:[A-Za-z0-9_]+:)?(?:v|t)(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?(?:v|t)>/g)].map(match => xmlDecode(match[1]).trim()).filter(Boolean);
    if (values.length) output.push("[بيانات المخطط " + Number(chart.match[1]) + "]\n" + values.join(" | "));
  }
  const diagramEntries = [...files.entries()].map(([path, bytes]) => ({ path, bytes, match: path.match(/^ppt\/diagrams\/data(\d+)\.xml$/i) })).filter(item => item.match).sort((a, b) => Number(a.match[1]) - Number(b.match[1]));
  for (const diagram of diagramEntries.slice(0, 100)) {
    const values = [...decodeUtf8(diagram.bytes).matchAll(/<(?:[A-Za-z0-9_]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?t>/g)].map(match => xmlDecode(match[1]).trim()).filter(Boolean);
    if (values.length) output.push("[نصوص SmartArt " + Number(diagram.match[1]) + "]\n" + values.join(" | "));
  }

  const noteEntries = [...files.entries()]
    .map(([path, bytes]) => ({ path, bytes, match: path.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i) }))
    .filter(item => item.match)
    .sort((a, b) => Number(a.match[1]) - Number(b.match[1]));
  for (const note of noteEntries.slice(0, 200)) {
    const xml = decodeUtf8(note.bytes);
    const paragraphs = [];
    for (const paragraph of xml.matchAll(/<(?:[A-Za-z0-9_]+:)?p(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?p>/g)) {
      const value = xmlText(paragraph[1]);
      if (value && !/^\d+$/.test(value.trim())) paragraphs.push(value);
    }
    if (paragraphs.length) output.push("[ملاحظات العرض " + Number(note.match[1]) + "]\n" + paragraphs.join("\n"));
  }
  return boundedText(output.join("\n\n"), "pptx");
}

function extractXlsx(files) {
  const workbookBytes = files.get("xl/workbook.xml");
  if (!workbookBytes) throw new Error("XLSX workbook metadata is missing.");
  const workbook = decodeUtf8(workbookBytes);
  const relsBytes = files.get("xl/_rels/workbook.xml.rels");
  const rels = relsBytes ? decodeUtf8(relsBytes) : "";
  const targets = new Map();
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = m[1].match(/\bId="([^"]+)"/)?.[1];
    const target = m[1].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target) targets.set(id, normalizeZipTarget(target.startsWith("/") ? target.slice(1) : "xl/" + target));
  }
  const sharedBytes = files.get("xl/sharedStrings.xml");
  const shared = sharedBytes ? [...decodeUtf8(sharedBytes).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m => xmlText(m[1])) : [];
  const output = [];
  const sheets = [...workbook.matchAll(/<sheet\b([^>]*)\/?>/g)];
  for (const sheet of sheets) {
    const attrs = sheet[1];
    const name = xmlDecode(attrs.match(/\bname="([^"]*)"/)?.[1] || "Sheet");
    const relId = attrs.match(/\br:id="([^"]+)"/)?.[1];
    const path = relId ? targets.get(relId) : null;
    const sheetBytes = path ? files.get(path) : null;
    if (!sheetBytes) continue;
    output.push("[" + name + "]");
    const xml = decodeUtf8(sheetBytes);
    for (const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const cell of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const ref = cell[1].match(/\br="([^"]+)"/)?.[1] || "";
        const type = cell[1].match(/\bt="([^"]+)"/)?.[1] || "";
        const value = cell[2].match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1];
        let text = "";
        if (type === "s" && value !== undefined) text = shared[Number(value)] ?? "";
        else if (type === "inlineStr") text = xmlText(cell[2]);
        else if (value !== undefined) text = xmlDecode(value);
        if (text !== "") cells.push((ref ? ref + "=" : "") + text);
      }
      if (cells.length) output.push(cells.join(" | "));
    }
  }
  return boundedText(output.join("\n"), "xlsx");
}
function decodePdfLiteral(value) {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c !== "\\") { out += c; continue; }
    const n = value[++i];
    if (n === undefined) break;
    if (n === "n") out += "\n";
    else if (n === "r") out += "\r";
    else if (n === "t") out += "\t";
    else if (n === "b") out += "\b";
    else if (n === "f") out += "\f";
    else if (n === "\n") {}
    else if (n === "\r") { if (value[i + 1] === "\n") i++; }
    else if (/[0-7]/.test(n)) {
      let oct = n;
      for (let k = 0; k < 2 && /[0-7]/.test(value[i + 1] || ""); k++) oct += value[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else out += n;
  }
  return out;
}
function decodePdfHex(hex) {
  const clean = hex.replace(/\s/g, "");
  if (clean.length >= 4 && clean.startsWith("FEFF")) {
    let out = "";
    for (let i = 4; i + 3 < clean.length; i += 4) out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
    return out;
  }
  const even = clean.length % 2 ? clean + "0" : clean;
  let out = "";
  for (let i = 0; i < even.length; i += 2) out += String.fromCharCode(parseInt(even.slice(i, i + 2), 16));
  return out;
}
function extractPdfOperators(source) {
  const text = [];
  const blocks = source.matchAll(/BT([\s\S]*?)ET/g);
  for (const block of blocks) {
    const body = block[1];
    for (const m of body.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) text.push(decodePdfLiteral(m[1]));
    for (const m of body.matchAll(/<([0-9a-f\s]+)>\s*Tj/gi)) text.push(decodePdfHex(m[1]));
    for (const m of body.matchAll(/\[((?:[^\]]|\](?!\s*TJ))*)\]\s*TJ/g)) {
      const inner = m[1];
      for (const part of inner.matchAll(/\(((?:\\.|[^\\)])*)\)|<([0-9a-f\s]+)>/gi)) {
        text.push(part[1] !== undefined ? decodePdfLiteral(part[1]) : decodePdfHex(part[2]));
      }
    }
    for (const m of body.matchAll(/\(((?:\\.|[^\\)])*)\)\s*['"]/g)) text.push(decodePdfLiteral(m[1]));
  }
  return text.join("").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
}
async function extractPdf(bytes) {
  const raw = new TextDecoder("latin1").decode(bytes);
  if (!raw.startsWith("%PDF-")) throw new Error("File does not have a valid PDF signature.");
  const pieces = [extractPdfOperators(raw)];
  let scanned = 0;
  for (const match of raw.matchAll(/<<(?:[\s\S]*?)>>\s*stream\r?\n/g)) {
    const start = match.index + match[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0 || end - start > MAX_DOCUMENT_BYTES * 4) continue;
    const dict = match[0];
    if (!/\/FlateDecode\b/.test(dict)) continue;
    const packed = new Uint8Array(end - start);
    for (let i = 0; i < packed.length; i++) packed[i] = raw.charCodeAt(start + i) & 255;
    try {
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate"));
      const reader = stream.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        total += part.value.byteLength;
        scanned += part.value.byteLength;
        if (total > MAX_ZIP_ENTRY_BYTES || scanned > MAX_ZIP_TOTAL_BYTES) { await reader.cancel(); throw new Error("PDF expanded content exceeds safe limits."); }
        chunks.push(part.value);
      }
      const decoded = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { decoded.set(chunk, offset); offset += chunk.byteLength; }
      pieces.push(extractPdfOperators(new TextDecoder("latin1").decode(decoded)));
    } catch (error) {
      if (String(error?.message || "").includes("exceeds safe limits")) throw error;
    }
  }
  return boundedText(pieces.join("\n").replace(/\n{3,}/g, "\n\n"), "pdf-basic");
}

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(binary);
}
export async function extractPptxImages(bytes, options = {}) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || 0);
  const maxImages = Math.max(1, Math.min(3, Number(options.maxImages) || 3));
  const maxImageBytes = Math.max(16384, Math.min(1500 * 1024, Number(options.maxImageBytes) || 1500 * 1024));
  const files = await readZip(bytes), images = [], seen = new Set();
  let skipped = 0;
  const slides = [...files.entries()].map(([path, data]) => ({ path, data, match: path.match(/^ppt\/slides\/slide(\d+)\.xml$/i) })).filter(x => x.match).sort((a,b) => Number(a.match[1])-Number(b.match[1]));
  for (const slide of slides.slice(0, 200)) {
    if (images.length >= maxImages) break;
    const relBytes = files.get(slide.path.replace(/^ppt\/slides\//i, "ppt/slides/_rels/") + ".rels");
    if (!relBytes) continue;
    const rels = new Map();
    for (const m of decodeUtf8(relBytes).matchAll(/<(?:[A-Za-z0-9_]+:)?Relationship\b([^>]*)\/?\s*>/g)) {
      const id=m[1].match(/\bId="([^"]+)"/)?.[1], target=m[1].match(/\bTarget="([^"]+)"/)?.[1], mode=m[1].match(/\bTargetMode="([^"]+)"/)?.[1];
      if(id&&target&&mode!=="External") rels.set(id,target);
    }
    for (const m of decodeUtf8(slide.data).matchAll(/<(?:[A-Za-z0-9_]+:)?blip\b([^>]*)\/?\s*>/g)) {
      if(images.length>=maxImages) break;
      const id=m[1].match(/(?:r:)?embed="([^"]+)"/)?.[1], target=rels.get(id);
      if(!target){skipped++;continue;}
      const path=normalizeZipTarget("ppt/slides/"+target);
      if(seen.has(path))continue; seen.add(path);
      const data=files.get(path), ext=path.split(".").pop()?.toLowerCase();
      const mime=ext==="jpg"||ext==="jpeg"?"image/jpeg":ext==="png"?"image/png":ext==="webp"?"image/webp":"";
      if(!data||!mime||data.length<16||data.length>maxImageBytes){skipped++;continue;}
      images.push("data:"+mime+";base64,"+bytesToBase64(data));
    }
  }
  return {images,skipped,totalReferenced:seen.size};
}

export function isCloudDocumentFile(fileName, contentType = "") {
  const ext = extOf(fileName);
  return ["pdf", "docx", "xlsx", "pptx"].includes(ext) ||
    contentType === "application/pdf" ||
    /wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation/i.test(String(contentType || ""));
}
export async function extractCloudDocument(bytes, fileName, contentType = "") {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || 0);
  if (!bytes.byteLength || bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error("Document size is outside the cloud extraction limit.");
  const ext = extOf(fileName);
  if (ext === "pdf" || contentType === "application/pdf") return extractPdf(bytes);
  if (ext === "docx" || /wordprocessingml\.document/i.test(contentType)) {
    const files = await readZip(bytes);
    return extractDocx(files);
  }
  if (ext === "xlsx" || /spreadsheetml\.sheet/i.test(contentType)) {
    const files = await readZip(bytes);
    return extractXlsx(files);
  }
  if (ext === "pptx" || /presentationml\.presentation/i.test(contentType)) {
    const files = await readZip(bytes);
    return extractPptx(files);
  }
  return { supported: false, reason: "unsupported_document_format", text: "", truncated: false, characters: 0 };
}
