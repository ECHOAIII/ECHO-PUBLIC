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


import { putFilebaseObject, getFilebaseSdkDiagnostic } from "../src/files/filebase-s3-client.js";

const sdkEnv = {
  FILEBASE_ACCESS_KEY_ID: "sdk-test-key",
  FILEBASE_SECRET_ACCESS_KEY: "sdk-test-secret",
  FILEBASE_BUCKET_NAME: "echo-private-storage",
  FILEBASE_ENDPOINT: "https://s3.filebase.io",
  FILEBASE_REGION: "auto"
};
let sdkConfig;
let sdkCommand;
let sdkDestroyed = false;
class FakeS3Client {
  constructor(config) { sdkConfig = config; }
  async send(command) { sdkCommand = command; return { ETag: '"test-etag"' }; }
  destroy() { sdkDestroyed = true; }
}
class FakePutObjectCommand {
  constructor(input) { this.input = input; }
}
const sdkBody = new TextEncoder().encode("SDK upload contract");
const sdkResult = await putFilebaseObject(
  sdkEnv,
  "filebase/visitor/file-id",
  sdkBody,
  "text/plain",
  { S3Client: FakeS3Client, PutObjectCommand: FakePutObjectCommand }
);
assert.equal(sdkResult.ETag, '"test-etag"');
assert.equal(sdkConfig.endpoint, "https://s3.filebase.io");
assert.equal(sdkConfig.region, "auto");
assert.equal(sdkConfig.forcePathStyle, true);
assert.equal(sdkConfig.credentials.accessKeyId, "sdk-test-key");
assert.equal(sdkConfig.credentials.secretAccessKey, "sdk-test-secret");
assert.equal(sdkConfig.maxAttempts, 1);
assert.equal(sdkConfig.requestChecksumCalculation, "WHEN_REQUIRED");
assert.equal(sdkCommand.input.Bucket, "echo-private-storage");
assert.equal(sdkCommand.input.Key, "filebase/visitor/file-id");
assert.equal(sdkCommand.input.Body, sdkBody);
assert.equal(sdkCommand.input.ContentType, "text/plain");
assert.equal(sdkDestroyed, true);

const sdkError = Object.assign(new Error("Access Denied"), {
  name: "AccessDenied",
  $metadata: { httpStatusCode: 403, requestId: "filebase-request-123" }
});
assert.deepEqual(getFilebaseSdkDiagnostic(sdkError, "put"), {
  stage: "put",
  status: 403,
  code: "AccessDenied",
  message: "Access Denied",
  requestId: "filebase-request-123",
  resource: ""
});

await assert.rejects(
  () => putFilebaseObject({ ...sdkEnv, FILEBASE_ENDPOINT: "http://s3.filebase.io" }, "key", sdkBody),
  /clean HTTPS origin/
);

console.log("AWS SDK Filebase upload adapter contracts passed.");

import { isR2Configured, putR2Object, getR2Object, headR2Object, deleteR2Object } from "../src/files/r2-storage.js";
const objects = new Map();
const r2Calls = [];
const fakeR2 = {
  async put(key, value, options) { r2Calls.push(["put", key, options]); objects.set(key, { bytes: new Uint8Array(value), httpMetadata: options.httpMetadata }); return { key }; },
  async get(key) { r2Calls.push(["get", key]); const item = objects.get(key); return item ? { body: new Blob([item.bytes]).stream(), size: item.bytes.byteLength, httpMetadata: item.httpMetadata } : null; },
  async head(key) { r2Calls.push(["head", key]); const item = objects.get(key); return item ? { size: item.bytes.byteLength } : null; },
  async delete(key) { r2Calls.push(["delete", key]); objects.delete(key); }
};
const r2Env = { R2: fakeR2 };
assert.equal(isR2Configured(r2Env), true);
assert.equal(isR2Configured({}), false);
const r2Bytes = new TextEncoder().encode("private ECHO R2 object");
await putR2Object(r2Env, "r2/visitor/file-1", r2Bytes, "text/plain");
assert.equal((await headR2Object(r2Env, "r2/visitor/file-1")).size, r2Bytes.byteLength);
const r2Object = await getR2Object(r2Env, "r2/visitor/file-1");
assert.equal(r2Object.size, r2Bytes.byteLength);
assert.equal(r2Object.httpMetadata.contentType, "text/plain");
await deleteR2Object(r2Env, "r2/visitor/file-1");
assert.equal(await getR2Object(r2Env, "r2/visitor/file-1"), null);
assert.deepEqual(r2Calls.map(call => call[0]), ["put", "head", "get", "delete", "get"]);
await assert.rejects(() => putR2Object(r2Env, "filebase/legacy", r2Bytes), /Invalid R2 object key/);
console.log("Cloudflare R2 private storage adapter contracts passed.");
