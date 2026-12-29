import assert from "node:assert/strict";
import { createB2PresignedUrl, createFilebasePresignedUrl, createFilebaseSignedPutRequest } from "../b2-storage.js";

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
assert.match(parsed.pathname, /report%202026\.pdf$/);
assert.equal(parsed.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
assert.equal(parsed.searchParams.get("X-Amz-Expires"), "300");
assert.equal(parsed.searchParams.get("X-Amz-SignedHeaders"), "host");
assert.equal(parsed.searchParams.get("X-Amz-Credential").startsWith("test-key-id/"), true);
assert.match(parsed.searchParams.get("X-Amz-Signature") || "", /^[a-f0-9]{64}$/);

await assert.rejects(
  () => createB2PresignedUrl(validEnv, "POST", "file.txt"),
  /Unsupported object storage operation/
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
  /clean HTTPS origin/
);


const filebaseEnv = {
  FILEBASE_ACCESS_KEY_ID: "filebase-test-key",
  FILEBASE_SECRET_ACCESS_KEY: "filebase-test-secret",
  FILEBASE_BUCKET_NAME: "echo-private-storage",
  FILEBASE_ENDPOINT: "https://s3.filebase.io",
  FILEBASE_REGION: "auto"
};
const filebaseUrl = await createFilebasePresignedUrl(
  filebaseEnv,
  "PUT",
  "filebase/test-visitor/test-file-id",
  300
);
const filebaseParsed = new URL(filebaseUrl);
assert.equal(filebaseParsed.origin, "https://s3.filebase.io");
assert.equal(filebaseParsed.pathname, "/echo-private-storage/filebase/test-visitor/test-file-id");
assert.equal(filebaseParsed.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
assert.equal(filebaseParsed.searchParams.get("X-Amz-Expires"), "300");
assert.equal(filebaseParsed.searchParams.get("X-Amz-SignedHeaders"), "host");
assert.equal(filebaseParsed.searchParams.get("X-Amz-Credential").startsWith("filebase-test-key/"), true);
assert.match(filebaseParsed.searchParams.get("X-Amz-Credential"), /\/auto\/s3\/aws4_request$/);
assert.match(filebaseParsed.searchParams.get("X-Amz-Signature") || "", /^[a-f0-9]{64}$/);

const putBytes = new TextEncoder().encode("ECHO Filebase authenticated PUT test");
const signedPut = await createFilebaseSignedPutRequest(
  filebaseEnv,
  "filebase/test-visitor/test-file-id",
  putBytes,
  "text/plain"
);
const putUrl = new URL(signedPut.url);
assert.equal(putUrl.origin, "https://s3.filebase.io");
assert.equal(putUrl.pathname, "/echo-private-storage/filebase/test-visitor/test-file-id");
assert.equal(signedPut.headers.Authorization.startsWith("AWS4-HMAC-SHA256 Credential=filebase-test-key/"), true);
assert.equal(signedPut.headers.Authorization.includes("/auto/s3/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature="), true);
assert.match(signedPut.headers.Authorization.slice(-64), /^[a-f0-9]{64}$/);
assert.equal(signedPut.headers["Content-Type"], "text/plain");
assert.equal(signedPut.headers["X-Amz-Content-Sha256"], Buffer.from(await crypto.subtle.digest("SHA-256", putBytes)).toString("hex"));
assert.equal(/^\d{8}T\d{6}Z$/.test(signedPut.headers["X-Amz-Date"]), true);

console.log("B2 and Filebase presigned URL contract tests passed.");
