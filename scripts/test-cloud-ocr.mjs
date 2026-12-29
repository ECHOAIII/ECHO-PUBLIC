import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractCloudOcr, normalizeCloudOcrError } from "../src/files/cloud-ocr.js";

const workerSource = readFileSync(new URL("../worker-cloudflare-editor.js", import.meta.url), "utf8");
assert.match(workerSource, /path === "\/files\/analyze-image"\s*\|\|/);
assert.match(workerSource, /if \(path === "\/files\/analyze-image"\)/);
const sampleBytes = new Uint8Array([37, 80, 68, 70, 45, 49]);
let deleted = [];
let uploadedName = "";
let uploadedMime = "";
let createdOptions = null;

const itemHandle = {
  async info() {
    return { status: "completed", chunks_count: 2 };
  },
  async chunks({ limit, offset }) {
    assert.equal(limit, 100);
    assert.equal(offset, 0);
    return { result: [{ text: "نص عربي مستخرج" }, { text: "English OCR text" }] };
  }
};
const instance = {
  items: {
    async upload(name, blob) {
      uploadedName = name;
      uploadedMime = blob.type;
      return { id: "temporary-item-1", key: name };
    },
    get(id) {
      assert.equal(id, "temporary-item-1");
      return itemHandle;
    },
    async delete(id) {
      deleted.push(id);
    }
  }
};
const namespace = {
  get(id) {
    assert.equal(id, "echo-ocr");
    return {
      async info() {
        return {
          indexing_options: { use_ocr: true, file_summary: false },
          index_method: { vector: false, keyword: true }
        };
      },
      ...instance
    };
  },
  async create(options) {
    createdOptions = options;
    return instance;
  }
};

const result = await extractCloudOcr(
  { AI_SEARCH: namespace },
  { fileName: "scan.pdf", contentType: "application/pdf", bytes: sampleBytes }
);
assert.equal(result.supported, true);
assert.equal(result.format, "cloudflare-ai-search-ocr");
assert.equal(result.text, "نص عربي مستخرج\n\nEnglish OCR text");
assert.equal(uploadedMime, "application/pdf");
assert.match(uploadedName, /^echo-ocr-[0-9a-f-]+\.pdf$/i);
assert.deepEqual(deleted, ["temporary-item-1"]);
assert.equal(createdOptions, null, "Existing OCR instance should be reused");

await assert.rejects(
  () => extractCloudOcr(
    { AI_SEARCH: namespace },
    { fileName: "bad.exe", contentType: "application/octet-stream", bytes: sampleBytes }
  ),
  /يدعم OCR السحابي/
);

const createNamespace = {
  get() {
    return {
      async info() { throw new Error("not found"); },
      ...instance
    };
  },
  async create(options) {
    createdOptions = options;
    return instance;
  }
};
const imageResult = await extractCloudOcr(
  { AI_SEARCH: createNamespace },
  { fileName: "photo.png", contentType: "image/png", bytes: new Uint8Array([1, 2, 3]) }
);
assert.equal(imageResult.supported, true);
assert.equal(createdOptions.id, "echo-ocr");
assert.equal(createdOptions.indexing_options.use_ocr, true);
assert.equal(createdOptions.indexing_options.file_summary, false);
assert.deepEqual(createdOptions.index_method, { vector: false, keyword: true });

const quota = normalizeCloudOcrError(new Error("workers_ai_free_allocation_exceeded"));
assert.equal(quota.code, "ECHO_OCR_LIMIT_REACHED");
assert.equal(quota.status, 429);
assert.match(quota.message, /انتهى الحد الشهري/);
const queryQuota = normalizeCloudOcrError(new Error("monthly_query_quota_exceeded"));
assert.equal(queryQuota.code, "ECHO_OCR_LIMIT_REACHED");
const apiLimit = normalizeCloudOcrError({ status: 402, message: "payment required" });
assert.equal(apiLimit.code, "ECHO_OCR_LIMIT_REACHED");
const transient = normalizeCloudOcrError(new Error("unable_to_connect_to_ai_search"));
assert.equal(transient.code, "ECHO_OCR_UNAVAILABLE");
console.log("ECHO cloud OCR contract tests passed.");
