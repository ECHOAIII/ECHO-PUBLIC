import assert from "node:assert/strict";
import { createB2PresignedUrl } from "../b2-storage.js";

const validEnv = {
  B2_KEY_ID: "test-key-id",
  B2_APPLICATION_KEY: "test-application-secret",
  B2_BUCKET_NAME: "echo-test-bucket",
  B2_ENDPOINT: "https://s3.us-east-005.backblazeb2.com",
  B2_REGION: "us-east-005"
};

const url = await createB2PresignedUrl(
  validEnv,
  "GET",
  "users/test-user/files/report 2026.pdf",
  300
);

const parsed = new URL(url);
assert.equal(parsed.protocol, "https:");
assert.equal(parsed.hostname, "s3.us-east-005.backblazeb2.com");
assert.match(parsed.pathname, /echo-test-bucket/);
assert.match(parsed.pathname, /report%25202026\.pdf$/);
assert.equal(parsed.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
assert.equal(parsed.searchParams.get("X-Amz-Expires"), "300");
assert.equal(parsed.searchParams.get("X-Amz-SignedHeaders"), "host");
assert.equal(parsed.searchParams.get("X-Amz-Credential").startsWith("test-key-id/"), true);
assert.match(parsed.searchParams.get("X-Amz-Signature") || "", /^[a-f0-9]{64}$/);

await assert.rejects(
  () => createB2PresignedUrl(validEnv, "POST", "file.txt"),
  /Unsupported B2 operation/
);
await assert.rejects(
  () => createB2PresignedUrl(validEnv, "GET", "file.txt", 0),
  /Invalid URL expiration/
);
await assert.rejects(
  () => createB2PresignedUrl(validEnv, "GET", "file.txt", 604801),
  /Invalid URL expiration/
);
await assert.rejects(
  () => createB2PresignedUrl({ ...validEnv, B2_APPLICATION_KEY: "" }, "GET", "file.txt"),
  /secrets are not configured/
);
await assert.rejects(
  () => createB2PresignedUrl({ ...validEnv, B2_ENDPOINT: "http://example.com" }, "GET", "file.txt"),
  /must use HTTPS/
);

console.log("B2 presigned URL tests passed.");
