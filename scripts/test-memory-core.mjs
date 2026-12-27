import assert from "node:assert/strict";
import {
  loadMemories,
  saveMemory,
  isSensitiveMemoryCandidate,
  deleteMemories,
  listOwnedMemoriesForReview,
  confirmOwnedMemory,
  archiveOwnedMemory,
  replaceOwnedMemory
} from "../src/memory/memory-core.js";

const calls = [];
let duplicate = null;
let stored = [];
const db = {
  prepare(sql) {
    const query = { sql, values: [] };
    calls.push(query);
    return {
      bind(...values) {
        query.values = values;
        return {
          async all() { return { results: stored }; },
          async first() { return duplicate; },
          async run() { return { success: true, meta: { last_row_id: 77 } }; }
        };
      }
    };
  }
};
const env = { DB: db };

stored = [
  { id: 2, content: "مشروع ECHO", category: "project", created_at: "2026-01-02" },
  { id: 1, content: "أحب البرمجة", category: "preference", created_at: "2026-01-01" },
  { id: 3, content: "", category: "general", created_at: "2026-01-03" }
];
const loaded = await loadMemories(env, "visitor-A");
assert.deepEqual(loaded.map(x => x.id), [1, 2]);
assert.match(calls.at(-1).sql, /WHERE visitor_id = \?/);
assert.equal(calls.at(-1).values[0], "visitor-A");

assert.equal(isSensitiveMemoryCandidate("كلمة المرور الخاصة بي"), true);
assert.equal(isSensitiveMemoryCandidate("مشروع برمجي أعمل عليه"), false);

assert.equal(await saveMemory(env, "visitor-A", "   أتعلم Java   "), true);
const memoryInsert = calls.find(call => call.sql.includes("INSERT INTO memories"));
assert.equal(memoryInsert.values[0], "visitor-A");
assert.equal(memoryInsert.values[1], "أتعلم Java");
assert.equal(memoryInsert.values[2], "general");
assert.equal(memoryInsert.values[3], "pending-review");
const provenanceInsert = calls.find(call => call.sql.includes("INSERT OR IGNORE INTO memory_metadata"));
assert.ok(provenanceInsert);
assert.equal(provenanceInsert.values[0], 77);
assert.equal(provenanceInsert.values[1], "visitor-A");
const provenance = JSON.parse(provenanceInsert.values[5]);
assert.equal(provenance.sourceType, "user_message");
assert.equal(provenance.captureMethod, "model_extracted_candidate");
assert.equal(provenance.reviewRequired, true);
const pendingMetadataInsert = calls.find(call => call.sql.includes("INSERT OR IGNORE INTO memory_metadata"));
assert.match(pendingMetadataInsert.sql, /'pending_review'/);
assert.doesNotMatch(pendingMetadataInsert.sql, /'active'/);

const countBeforeShort = calls.length;
assert.equal(await saveMemory(env, "visitor-A", "قصير"), false);
assert.equal(calls.length, countBeforeShort);

duplicate = { id: 9 };
assert.equal(await saveMemory(env, "visitor-A", "هذه معلومة مكررة"), false);
assert.match(calls.at(-1).sql, /SELECT id/);

await deleteMemories(env, "visitor-A");
assert.match(calls.at(-1).sql, /DELETE FROM memories\s+WHERE visitor_id = \?/);
assert.deepEqual(calls.at(-1).values, ["visitor-A"]);

const failingEnv = { DB: { prepare() { throw new Error("synthetic D1 failure"); } } };
assert.deepEqual(await loadMemories(failingEnv, "visitor-B"), []);
assert.equal(await saveMemory(failingEnv, "visitor-B", "معلومة مفيدة للاختبار"), false);

const reviewCalls = [];
const reviewDb = {
  prepare(sql) {
    const query = { sql, values: [] };
    reviewCalls.push(query);
    return {
      bind(...values) {
        query.values = values;
        return {
          async all() {
            return { results: [{
              id: 12, content: "تفضيل قديم", category: "preference",
              created_at: "2026-01-01", status: "active", confidence: 0.65,
              importance: 0.65, metadata_json: JSON.stringify({ sourceType: "user_message", captureMethod: "model_extracted_candidate" })
            }] };
          },
          async first() {
            if (sql.includes("SELECT m.id, m.category, m.source, mm.metadata_json")) {
              return { id: 12, category: "preference", metadata_json: "{}", memory_type: "preference", importance: 0.65 };
            }
            if (sql.includes("SELECT m.id, mm.importance, mm.metadata_json")) return { id: 12, importance: 0.65 };
            if (sql.includes("SELECT content FROM memories")) return { content: "تفضيل قديم" };
            if (sql.includes("RETURNING id")) return { id: 13 };
            return null;
          },
          async run() { return { success: true, meta: { changes: 1 } }; }
        };
      }
    };
  }
};
const reviewEnv = { DB: reviewDb };
const reviewItems = await listOwnedMemoriesForReview(reviewEnv, "visitor-review", 100);
assert.equal(reviewItems.length, 1);
assert.equal(reviewItems[0].id, 12);
assert.equal(reviewItems[0].sourceType, "user_message");
assert.match(reviewCalls[0].sql, /WHERE m.visitor_id = \?/);
assert.deepEqual(reviewCalls[0].values, ["visitor-review", 100]);

assert.equal(await confirmOwnedMemory(reviewEnv, "visitor-review", 12), true);
const confirmCall = reviewCalls.at(-1);
assert.match(confirmCall.sql, /last_confirmed_at = CURRENT_TIMESTAMP/);
assert.equal(confirmCall.values[0], 12);
assert.equal(confirmCall.values[1], "visitor-review");
assert.equal(JSON.parse(confirmCall.values[4]).lastReviewDecision, "confirmed");

assert.equal(await archiveOwnedMemory(reviewEnv, "visitor-review", 12), true);
const archiveCall = reviewCalls.at(-1);
assert.match(archiveCall.sql, /status = 'archived'/);
assert.deepEqual(archiveCall.values, [12, "visitor-review"]);

const replaced = await replaceOwnedMemory(reviewEnv, "visitor-review", 12, "تفضيل جديد مؤكد من المستخدم", "preference");
assert.deepEqual(replaced, { ok: true, newMemoryId: 13 });
const insertCall = reviewCalls.find(call => call.sql.includes("INSERT INTO memories"));
assert.deepEqual(insertCall.values, ["visitor-review", "تفضيل جديد مؤكد من المستخدم", "preference"]);
const newMetadataCall = reviewCalls.find(call => call.sql.includes("VALUES (?, ?, ?, 1, ?, 'active'"));
assert.equal(newMetadataCall.values[0], 13);
assert.equal(newMetadataCall.values[1], "visitor-review");
assert.equal(JSON.parse(newMetadataCall.values[4]).sourceType, "user_confirmation");
assert.ok(reviewCalls.some(call => call.sql.includes("status = 'outdated'")));

const invalidReplace = await replaceOwnedMemory(reviewEnv, "visitor-review", 12, "قصير", "general");
assert.deepEqual(invalidReplace, { ok: false, reason: "invalid_content" });

console.log("ECHO memory core tests passed.");
