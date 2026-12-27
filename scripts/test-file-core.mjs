import assert from "node:assert/strict";
import {
  createPendingFile,
  getOwnedFile,
  markFileReady,
  removePendingFileRecord,
  listReadyFiles,
  markFileDeleted
} from "../src/storage/file-core.js";

const calls = [];
let firstResult = null;
let allResult = [];
const DB = {
  prepare(sql) {
    const q = { sql, values: [] };
    calls.push(q);
    return {
      bind(...values) {
        q.values = values;
        return {
          async first() { return firstResult; },
          async all() { return { results: allResult }; },
          async run() { return { success: true }; }
        };
      }
    };
  }
};
const env = { DB };

await createPendingFile(env, {
  fileId: "file-1",
  visitorId: "visitor-A",
  objectKey: "visitor-A/file-1",
  fileName: "report.pdf",
  contentType: "application/pdf",
  sizeBytes: 2048
});
assert.match(calls.at(-1).sql, /INSERT INTO file_objects/);
assert.deepEqual(calls.at(-1).values, [
  "file-1", "visitor-A", "visitor-A/file-1", "report.pdf", "application/pdf", 2048
]);

firstResult = { file_id: "file-1", object_key: "visitor-A/file-1", status: "pending" };
const owned = await getOwnedFile(env, "visitor-A", "file-1");
assert.equal(owned.file_id, "file-1");
assert.match(calls.at(-1).sql, /file_id = \? AND visitor_id = \?/);
assert.match(calls.at(-1).sql, /deleted_at IS NULL AND status != 'deleted'/);
assert.deepEqual(calls.at(-1).values, ["file-1", "visitor-A"]);

await getOwnedFile(env, "visitor-A", "file-1", "ready");
assert.match(calls.at(-1).sql, /status = 'ready' AND deleted_at IS NULL/);
await getOwnedFile(env, "visitor-A", "file-1", "pending");
assert.match(calls.at(-1).sql, /status = 'pending' AND deleted_at IS NULL/);
await assert.rejects(() => getOwnedFile(env, "visitor-A", "file-1", "all-statuses"));

await markFileReady(env, "visitor-A", "file-1");
assert.match(calls.at(-1).sql, /UPDATE file_objects SET status = 'ready'/);
assert.deepEqual(calls.at(-1).values, ["file-1", "visitor-A"]);

await removePendingFileRecord(env, "visitor-A", "file-1");
assert.match(calls.at(-1).sql, /DELETE FROM file_objects/);
assert.deepEqual(calls.at(-1).values, ["file-1", "visitor-A"]);

allResult = [{ file_id: "file-1", file_name: "report.pdf" }];
const listing = await listReadyFiles(env, "visitor-A", 500);
assert.deepEqual(listing, { files: allResult, limit: 100 });
assert.match(calls.at(-1).sql, /visitor_id = \? AND status = 'ready' AND deleted_at IS NULL/);
assert.deepEqual(calls.at(-1).values, ["visitor-A", 100]);

await markFileDeleted(env, "visitor-A", "file-1");
assert.match(calls.at(-1).sql, /UPDATE file_objects SET status = 'deleted'/);
assert.match(calls.at(-1).sql, /file_id = \? AND visitor_id = \? AND deleted_at IS NULL/);
assert.deepEqual(calls.at(-1).values, ["file-1", "visitor-A"]);

console.log("ECHO private file metadata core tests passed.");
