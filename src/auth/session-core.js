// ECHO authentication/session core.
// Runtime-neutral Web Crypto + Cloudflare D1 helpers.
// This module is the maintained source for the equivalent embedded Worker block.

export function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function randomToken(bytes = 32) {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return base64url(buffer);
}

export async function sha256(value) {
  const result = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64url(new Uint8Array(result));
}

export async function sessionHmac(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

export function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const encoder = new TextEncoder();
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  if (x.length !== y.length) return false;
  let mismatch = 0;
  for (let i = 0; i < x.length; i++) mismatch |= x[i] ^ y[i];
  return mismatch === 0;
}

export function getSessionToken(request, body = {}) {
  const authorization = request.headers.get("Authorization") || "";
  if (authorization.startsWith("Bearer ")) return authorization.slice(7).trim();
  return typeof body.sessionToken === "string" ? body.sessionToken : "";
}

export function getShardIndexFromToken(token, prefix = "s") {
  const match = String(token || "").match(new RegExp("^" + prefix + "([1-9])\\."));
  return match ? Number(match[1]) - 1 : null;
}

export function getShardDatabase(env, shardIndex) {
  if (!Number.isInteger(shardIndex) || shardIndex < 0 || shardIndex > 8) return null;
  return env["DB_SHARD_" + String(shardIndex + 1).padStart(2, "0")] || null;
}

export function chooseShardIndex(visitorId, ErrorClass = Error) {
  const first = String(visitorId || "").replace(/-/g, "").slice(0, 8);
  const value = Number.parseInt(first, 16);
  if (!Number.isFinite(value)) throw new ErrorClass("تعذر تحديد قاعدة بيانات الحساب.");
  return value % 9;
}

export function configuredShardCount(env) {
  let count = 0;
  for (let i = 0; i < 9; i++) if (getShardDatabase(env, i)) count++;
  return count;
}

export async function authenticate(env, token) {
  if (typeof token !== "string" || token.length < 20 || token.length > 256) return null;
  try {
    const shardIndex = getShardIndexFromToken(token, "s");
    const db = shardIndex === null ? env.DB : getShardDatabase(env, shardIndex);
    if (!db) return null;
    const hash = await sha256(token);
    const row = await db.prepare(`
      SELECT
        s.visitor_id,
        s.device_id,
        s.expires_at,
        s.revoked_at AS session_revoked,
        d.revoked_at AS device_revoked
      FROM sessions s
      INNER JOIN devices d
        ON d.device_id = s.device_id
       AND d.visitor_id = s.visitor_id
      WHERE s.session_hash = ?
      LIMIT 1
    `).bind(hash).first();
    if (!row || row.session_revoked || row.device_revoked || !row.expires_at ||
        row.expires_at <= new Date().toISOString()) return null;
    // Intentionally read-only: hot authentication requests never mutate D1.
    return {
      visitorId: row.visitor_id,
      deviceId: row.device_id,
      expiresAt: row.expires_at,
      shardIndex,
      db
    };
  } catch {
    return null;
  }
}

export async function verifyLegacySession(token, secret) {
  try {
    if (typeof token !== "string" || token.length > 2048) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    const expected = await sessionHmac(payload, secret);
    const padded = signature.replace(/-/g, "+").replace(/_/g, "/") +
      "=".repeat((4 - signature.length % 4) % 4);
    const actual = Uint8Array.from(atob(padded), c => c.charCodeAt(0));
    if (expected.length !== actual.length) return null;
    let mismatch = 0;
    for (let i = 0; i < expected.length; i++) mismatch |= expected[i] ^ actual[i];
    if (mismatch !== 0) return null;
    const decodedPayload = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(decodedPayload + "=".repeat((4 - decodedPayload.length % 4) % 4));
    const data = JSON.parse(new TextDecoder().decode(
      Uint8Array.from(decoded, c => c.charCodeAt(0))
    ));
    if (!data || typeof data.visitorId !== "string" || !data.visitorId ||
        typeof data.exp !== "number" || data.exp < Date.now()) return null;
    return data.visitorId;
  } catch {
    return null;
  }
}
