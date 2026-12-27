// Private Backblaze B2 S3-compatible storage helpers for Cloudflare Workers.
// Uses short-lived SigV4 presigned URLs; credentials never leave the Worker.
const encoder = new TextEncoder();

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
function enc(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}
function encodePath(path) {
  return path.split("/").map(enc).join("/");
}
function canonicalQuery(params) {
  return [...params.entries()]
    .map(([k, v]) => [enc(k), enc(v)])
    .sort((a, b) => a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([k, v]) => k + "=" + v).join("&");
}
async function sha256Hex(value) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}
async function hmac(key, value) {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(value)));
}
async function signingKey(secret, date, region) {
  const kDate = await hmac(encoder.encode("AWS4" + secret), date);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}
function getConfig(env) {
  const keyId = env.B2_KEY_ID;
  const secret = env.B2_APPLICATION_KEY;
  const bucket = env.B2_BUCKET_NAME;
  const endpoint = (env.B2_ENDPOINT || "https://s3.us-east-005.backblazeb2.com").replace(/\/$/, "");
  const region = env.B2_REGION || "us-east-005";
  if (!keyId || !secret || !bucket) throw new Error("B2 storage secrets are not configured.");
  const parsed = new URL(endpoint);
  if (parsed.protocol !== "https:") throw new Error("B2 endpoint must use HTTPS.");
  return { keyId, secret, bucket, endpoint, host: parsed.host, region };
}
export async function createB2PresignedUrl(env, method, objectKey, expiresSeconds = 600) {
  const cfg = getConfig(env);
  if (!["GET", "PUT", "HEAD", "DELETE"].includes(method)) throw new Error("Unsupported B2 operation.");
  if (!Number.isInteger(expiresSeconds) || expiresSeconds < 1 || expiresSeconds > 604800) throw new Error("Invalid URL expiration.");
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const scope = date + "/" + cfg.region + "/s3/aws4_request";
  const path = "/" + enc(cfg.bucket) + "/" + encodePath(objectKey);
  const params = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": cfg.keyId + "/" + scope,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": "host"
  });
  const query = canonicalQuery(params);
  const canonicalRequest = [method, path, query, "host:" + cfg.host, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join("\n");
  const key = await signingKey(cfg.secret, date, cfg.region);
  const signature = hex(await hmac(key, stringToSign));
  return cfg.endpoint + path + "?" + query + "&X-Amz-Signature=" + signature;
}
