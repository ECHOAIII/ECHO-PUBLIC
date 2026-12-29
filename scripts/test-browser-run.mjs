import assert from "node:assert/strict";
import { crawlWithBrowserRun, safePublicUrl } from "../src/research/browser-run.mjs";

assert.equal(safePublicUrl("https://example.com/docs#part"), "https://example.com/docs");
for (const url of [
  "javascript:alert(1)", "file:///etc/passwd", "http://localhost/admin",
  "http://127.0.0.1/", "http://10.0.0.1/", "http://192.168.1.1/",
  "http://172.16.0.1/", "http://169.254.169.254/latest/meta-data/",
  "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://2130706433/", "http://service.internal/", "https://user:pass@example.com/"
]) assert.equal(safePublicUrl(url), null, "Unsafe URL accepted: " + url);

const responses = [
  new Response(JSON.stringify({ success: true, result: "job-123" }), { status: 200 }),
  new Response(JSON.stringify({
    success: true,
    result: {
      status: "completed", total: 1, finished: 1,
      robots: [{ origin: "https://example.com", state: "available", status: 200 }],
      records: [{
        url: "https://example.com/article",
        status: "completed",
        outcome: "success",
        markdown: "# Example article\n\n" + "This is readable content. ".repeat(12),
        metadata: { title: "Example article", url: "https://example.com/article" }
      }]
    }
  }), { status: 200 })
];
const calls = [];
const result = await crawlWithBrowserRun({
  accountId: "account-123",
  apiToken: "test-token-that-is-not-real",
  url: "https://example.com",
  fetchImpl: async (url, init) => {
    calls.push({ url: String(url), init });
    return responses.shift();
  },
  wait: async () => {},
  attempts: 1
});
assert.equal(result.status, "completed");
assert.equal(result.jobId, "job-123");
assert.equal(result.records.length, 1);
assert.equal(result.records[0].status, "browser_rendered");
assert.equal(calls.length, 2);
assert.equal(JSON.parse(calls[0].init.body).contentUse, "reference");
assert.deepEqual(JSON.parse(calls[0].init.body).crawlPurposes, ["search", "ai-input"]);

const pending = await crawlWithBrowserRun({
  accountId: "account-123",
  apiToken: "test-token",
  url: "https://example.com",
  fetchImpl: async () => new Response(JSON.stringify({ success: true, result: "job-pending" }), { status: 200 }),
  wait: async () => {},
  attempts: 1
});
assert.equal(pending.status, "running");
assert.equal(pending.records.length, 0);

const disabled = await crawlWithBrowserRun({ url: "https://example.com" });
assert.equal(disabled.status, "not_configured_or_invalid");
assert.equal(disabled.started, false);

console.log("ECHO Browser Run rendered research tests passed.");
