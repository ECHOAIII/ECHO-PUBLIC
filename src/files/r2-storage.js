// Private Cloudflare R2 object storage accessed only through the Worker binding.
// No S3 credentials, public bucket, or database changes are required.
export function isR2Configured(env) {
  return Boolean(env?.R2 && typeof env.R2.put === "function" &&
    typeof env.R2.get === "function" && typeof env.R2.head === "function" &&
    typeof env.R2.delete === "function");
}
function requireR2(env) {
  if (!isR2Configured(env)) throw new Error("Cloudflare R2 binding R2 is not configured.");
  return env.R2;
}
function validateKey(key) {
  if (typeof key !== "string" || !key.startsWith("r2/") || key.length > 1024) {
    throw new Error("Invalid R2 object key.");
  }
  return key;
}
export async function putR2Object(env, key, body, contentType = "application/octet-stream") {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  return requireR2(env).put(validateKey(key), bytes, { httpMetadata: { contentType } });
}
export async function getR2Object(env, key) {
  return requireR2(env).get(validateKey(key));
}
export async function headR2Object(env, key) {
  return requireR2(env).head(validateKey(key));
}
export async function deleteR2Object(env, key) {
  await requireR2(env).delete(validateKey(key));
  return true;
}
