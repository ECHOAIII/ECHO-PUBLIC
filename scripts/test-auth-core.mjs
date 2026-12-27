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
  verifyLegacySession
} from "../worker-cloudflare-editor.js";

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

console.log("ECHO authentication and session regression tests passed.");
