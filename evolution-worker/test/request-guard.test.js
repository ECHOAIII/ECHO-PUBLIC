import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedJsonBody } from "../src/request-guard.js";

test("accepts bounded UTF-8 JSON with optional charset", async () => {
  const request = new Request("https://evolution.test/report", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ message: "اختبار" })
  });
  const result = await readBoundedJsonBody(request, 1024);
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(result.raw), { message: "اختبار" });
});

test("rejects non-JSON media types", async () => {
  const request = new Request("https://evolution.test/report", {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "{}"
  });
  assert.deepEqual(await readBoundedJsonBody(request), {
    ok: false, status: 415, error: "unsupported_media_type"
  });
});

test("rejects bodies over the limit while streaming", async () => {
  const request = new Request("https://evolution.test/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: "x".repeat(2048) })
  });
  const result = await readBoundedJsonBody(request, 128);
  assert.equal(result.ok, false);
  assert.equal(result.status, 413);
  assert.equal(result.error, "body_too_large");
});

test("rejects malformed content length and invalid UTF-8", async () => {
  const malformedLength = new Request("https://evolution.test/report", {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "not-a-number" },
    body: "{}"
  });
  assert.equal((await readBoundedJsonBody(malformedLength)).error, "invalid_content_length");

  const invalidUtf8 = new Request("https://evolution.test/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: new Uint8Array([0xff, 0xfe])
  });
  assert.equal((await readBoundedJsonBody(invalidUtf8)).error, "invalid_encoding");
});
