// ECHO cloud-side text extraction for private B2 objects.
// Binary document formats remain on the browser parser until a compatible
// server-side parser is bundled and independently tested.
export const MAX_CLOUD_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_CLOUD_TEXT_CHARS = 30000;
const TEXT_EXTENSIONS = new Set([
  "txt", "md", "csv", "tsv", "json", "jsonl", "log", "yaml", "yml",
  "ini", "cfg", "xml", "html", "htm", "svg", "js", "mjs", "cjs",
  "ts", "tsx", "jsx", "py", "java", "c", "cpp", "cs", "css",
  "sql", "sh", "ps1", "bat", "toml", "env", "properties", "eml", "ics"
]);
export function getCloudTextExtension(fileName) {
  const name = String(fileName || "").split(/[\\/]/).pop() || "";
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(index + 1).toLowerCase() : "";
}
export function isCloudTextFile(fileName, contentType = "") {
  const ext = getCloudTextExtension(fileName);
  if (TEXT_EXTENSIONS.has(ext)) return true;
  return /^(text\\/(plain|csv|tab-separated-values|markdown|xml|html|css|javascript)|application\\/(json|xml))$/i.test(String(contentType || "").split(";")[0].trim());
}
export function extractCloudText(bytes, fileName, contentType = "") {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes || 0);
  if (!isCloudTextFile(fileName, contentType)) {
    return { supported: false, reason: "binary_format", text: "" };
  }
  if (!bytes.byteLength || bytes.byteLength > MAX_CLOUD_TEXT_BYTES) {
    throw new Error("Cloud text file size is outside the allowed range.");
  }
  const nulCount = bytes.reduce((n, value) => n + (value === 0 ? 1 : 0), 0);
  if (nulCount / bytes.byteLength > 0.01) throw new Error("File does not appear to be valid text.");
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder("windows-1252").decode(bytes); }
  text = text.replace(/^\\uFEFF/, "").replace(/\\u0000/g, "").replace(/\\r\\n?/g, "\\n").trim();
  if (!text) return { supported: true, text: "", truncated: false, characters: 0 };
  const truncated = text.length > MAX_CLOUD_TEXT_CHARS;
  if (truncated) text = text.slice(0, MAX_CLOUD_TEXT_CHARS);
  return { supported: true, text, truncated, characters: text.length };
}
