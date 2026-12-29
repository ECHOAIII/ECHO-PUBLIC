// Private file objects stored in the existing Cloudflare Workers Free plan KV allowance.
// Values are base64-encoded to preserve binary bytes; metadata is kept in KV metadata.
export function isPrivateFileKvConfigured(env) {
  return Boolean(env?.FILE_STORAGE_KV &&
    typeof env.FILE_STORAGE_KV.put === "function" &&
    typeof env.FILE_STORAGE_KV.getWithMetadata === "function" &&
    typeof env.FILE_STORAGE_KV.delete === "function");
}
function requireKv(env) {
  if (!isPrivateFileKvConfigured(env)) throw new Error("Workers KV binding FILE_STORAGE_KV is not configured.");
  return env.FILE_STORAGE_KV;
}
function validateKey(key) {
  if (typeof key !== "string" || !key.startsWith("kv/") || key.length > 512) {
    throw new Error("Invalid private file KV key.");
  }
  return key;
}
function toBase64(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}
function fromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
export async function putPrivateFileKv(env, key, body, contentType = "application/octet-stream") {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  if (!bytes.byteLength || bytes.byteLength > 5 * 1024 * 1024) {
    throw new Error("Private file KV accepts files from 1 byte through 5 MiB.");
  }
  await requireKv(env).put(validateKey(key), toBase64(bytes), {
    metadata: { contentType: String(contentType).slice(0, 160), sizeBytes: bytes.byteLength, version: 1 }
  });
  return { size: bytes.byteLength };
}
export async function getPrivateFileKv(env, key) {
  const result = await requireKv(env).getWithMetadata(validateKey(key), { type: "text" });
  if (!result || result.value === null) return null;
  const bytes = fromBase64(result.value);
  const metadata = result.metadata || {};
  if (Number.isSafeInteger(metadata.sizeBytes) && metadata.sizeBytes !== bytes.byteLength) {
    throw new Error("Private file KV integrity check failed.");
  }
  return { bytes, size: bytes.byteLength, contentType: metadata.contentType || "application/octet-stream" };
}
export async function headPrivateFileKv(env, key) {
  const object = await getPrivateFileKv(env, key);
  return object ? { size: object.size, contentType: object.contentType } : null;
}
export async function deletePrivateFileKv(env, key) {
  await requireKv(env).delete(validateKey(key));
  return true;
}
