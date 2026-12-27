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
          async run() { return { success: true }; }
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
assert.equal(calls.at(-1).values[0], "visitor-A");
assert.equal(calls.at(-1).values[1], "أتعلم Java");
assert.equal(calls.at(-1).values[2], "general");
assert.equal(calls.at(-1).values[3], "chat");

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
