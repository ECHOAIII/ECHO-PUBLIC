import assert from "node:assert/strict";
import {
  base64url,
  sha256,
  sessionHmac,
  constantTimeEqual,
  getSessionToken,
  getShardIndexFromToken,
  getShardDatabase,
  chooseShardIndex,
  configuredShardCount,
  verifyLegacySession,
  authenticate
} from "../src/auth/session-core.js";
import { makeDatabaseEnv } from "../worker-cloudflare-editor.js";

const secret = "synthetic-session-secret-for-unit-tests";

assert.equal(constantTimeEqual("echo", "echo"), true);
assert.equal(constantTimeEqual("echo", "ECHO"), false);
assert.equal(constantTimeEqual("echo", "echo "), false);
assert.equal(constantTimeEqual(null, "echo"), false);

const digest = await sha256("ECHO session test");
assert.match(digest, /^[A-Za-z0-9_-]+$/);
assert.equal(await sha256("ECHO session test"), digest);

const signature = await sessionHmac("payload", secret);
assert.equal(signature instanceof Uint8Array, true);
assert.equal(signature.length, 32);
assert.equal(base64url(signature).includes("="), false);

const bearerRequest = new Request("https://echo.test/api", {
  headers: { Authorization: "Bearer header-token" }
});
assert.equal(getSessionToken(bearerRequest, { sessionToken: "body-token" }), "header-token");

const bodyTokenRequest = new Request("https://echo.test/api");
assert.equal(getSessionToken(bodyTokenRequest, { sessionToken: "body-token" }), "body-token");
assert.equal(getSessionToken(bodyTokenRequest, {}), "");

assert.equal(getShardIndexFromToken("s1.random-token"), 0);
assert.equal(getShardIndexFromToken("s9.random-token"), 8);
assert.equal(getShardIndexFromToken("s0.random-token"), null);
assert.equal(getShardIndexFromToken("legacy-token"), null);
assert.equal(getShardIndexFromToken("r3.recovery-token", "r"), 2);

const shardEnv = {
  DB_SHARD_01: { id: 1 },
  DB_SHARD_03: { id: 3 },
  DB_SHARD_09: { id: 9 }
};
assert.equal(getShardDatabase(shardEnv, 0), shardEnv.DB_SHARD_01);
assert.equal(getShardDatabase(shardEnv, 2), shardEnv.DB_SHARD_03);
assert.equal(getShardDatabase(shardEnv, 8), shardEnv.DB_SHARD_09);
assert.equal(getShardDatabase(shardEnv, -1), null);
assert.equal(getShardDatabase(shardEnv, 9), null);
assert.equal(getShardDatabase(shardEnv, 1), null);
assert.equal(configuredShardCount(shardEnv), 3);

for (const uuid of [
  "00000000-0000-4000-8000-000000000000",
  "ffffffff-ffff-4fff-8fff-ffffffffffff",
  "12345678-90ab-4cde-8f01-234567890abc"
]) {
  const index = chooseShardIndex(uuid);
  assert.equal(Number.isInteger(index), true);
  assert.ok(index >= 0 && index <= 8);
}
assert.throws(() => chooseShardIndex("not-a-uuid"));

const payload = base64url(
  new TextEncoder().encode(JSON.stringify({
    visitorId: "visitor-test-123",
    exp: Date.now() + 60_000
  }))
);
const legacySignature = base64url(await sessionHmac(payload, secret));
const legacyToken = payload + "." + legacySignature;

assert.equal(await verifyLegacySession(legacyToken, secret), "visitor-test-123");
assert.equal(await verifyLegacySession(legacyToken, "wrong-secret"), null);
assert.equal(await verifyLegacySession("not-a-token", secret), null);
assert.equal(await verifyLegacySession("", secret), null);

const expiredPayload = base64url(
  new TextEncoder().encode(JSON.stringify({
    visitorId: "visitor-expired",
    exp: Date.now() - 60_000
  }))
);
const expiredSignature = base64url(await sessionHmac(expiredPayload, secret));
assert.equal(
  await verifyLegacySession(expiredPayload + "." + expiredSignature, secret),
  null
);

const malformedPayload = base64url(new TextEncoder().encode(JSON.stringify({
  visitorId: "",
  exp: Date.now() + 60_000
})));
const malformedSignature = base64url(await sessionHmac(malformedPayload, secret));
assert.equal(
  await verifyLegacySession(malformedPayload + "." + malformedSignature, secret),
  null
);


function mockSessionDatabase(row) {
  const calls = { prepare: 0, first: 0, batch: 0, sql: "" };
  const db = {
    prepare(sql) {
      calls.prepare++;
      calls.sql = sql;
      return {
        bind(...values) {
          return {
            async first() {
              calls.first++;
              calls.values = values;
              return row;
            }
          };
        }
      };
    },
    async batch() {
      calls.batch++;
      throw new Error("Authentication must never write to D1.");
    }
  };
  return { db, calls };
}

const validRow = {
  visitor_id: "visitor-auth-test",
  device_id: "device-auth-test",
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  session_revoked: null,
  device_revoked: null
};
const { db: validDb, calls: validCalls } = mockSessionDatabase(validRow);
const validAuth = await authenticate({ DB: validDb }, "legacy-shaped-session-token-123456");
assert.equal(validAuth.visitorId, validRow.visitor_id);
assert.equal(validAuth.deviceId, validRow.device_id);
assert.equal(validAuth.db, validDb);
assert.equal(validCalls.first, 1);
assert.equal(validCalls.batch, 0);
assert.match(validCalls.sql, /session_hash/);
assert.match(validCalls.sql, /INNER JOIN devices/);

for (const invalidRow of [
  { ...validRow, session_revoked: "2026-01-01T00:00:00.000Z" },
  { ...validRow, device_revoked: "2026-01-01T00:00:00.000Z" },
  { ...validRow, expires_at: new Date(Date.now() - 60_000).toISOString() },
  { ...validRow, expires_at: null },
  null
]) {
  const { db: invalidDb } = mockSessionDatabase(invalidRow);
  assert.equal(await authenticate({ DB: invalidDb }, "legacy-shaped-session-token-123456"), null);
}

const { db: unusedDb, calls: unusedCalls } = mockSessionDatabase(validRow);
assert.equal(await authenticate({ DB: unusedDb }, "short"), null);
assert.equal(unusedCalls.prepare, 0);

const shardOneDb = mockSessionDatabase(validRow).db;
const shardEnvForAuth = { DB: mockSessionDatabase(validRow).db, DB_SHARD_01: shardOneDb };
const shardedAuth = await authenticate(shardEnvForAuth, "s1.sharded-session-token-123456789");
assert.equal(shardedAuth.shardIndex, 0);
assert.equal(shardedAuth.db, shardOneDb);

assert.throws(
  () => makeDatabaseEnv({}, null),
  /قاعدة بيانات الحساب غير متاحة/
);
assert.equal(makeDatabaseEnv({ marker: true }, shardOneDb).DB, shardOneDb);

console.log("ECHO authentication and session regression tests passed.");
