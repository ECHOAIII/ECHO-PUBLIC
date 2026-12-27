import assert from "node:assert/strict";
import {
  loadMemories,
  saveMemory,
  isSensitiveMemoryCandidate,
  deleteMemories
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
assert.equal(memoryInsert.values[3], "chat");
const provenanceInsert = calls.find(call => call.sql.includes("INSERT OR IGNORE INTO memory_metadata"));
assert.ok(provenanceInsert);
assert.equal(provenanceInsert.values[0], 77);
assert.equal(provenanceInsert.values[1], "visitor-A");
const provenance = JSON.parse(provenanceInsert.values[5]);
assert.equal(provenance.sourceType, "user_message");
assert.equal(provenance.captureMethod, "model_extracted_candidate");
assert.equal(provenance.reviewRequired, true);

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

console.log("ECHO memory core tests passed.");
