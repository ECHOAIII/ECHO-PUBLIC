import assert from "node:assert/strict";
import {
  normalizeEmbeddingVector,
  extractEmbeddingRows,
  cosineSimilarity,
  keywordSimilarity,
  rankMemories,
  retrieveRelevantMemories
} from "../src/memory/semantic-retrieval.js";
import {
  loadMemoryCandidates,
  saveMemoryEmbedding
} from "../src/memory/memory-core.js";

const vectorA = Array(64).fill(0);
vectorA[0] = 1;
const vectorB = Array(64).fill(0);
vectorB[1] = 1;

assert.equal(normalizeEmbeddingVector(vectorA).length, 64);
assert.equal(normalizeEmbeddingVector([1, 2]), null);
assert.equal(extractEmbeddingRows({ data: [vectorA, vectorB] }).length, 2);
assert.equal(cosineSimilarity(vectorA, vectorA), 1);
assert.equal(cosineSimilarity(vectorA, vectorB), 0);
assert.ok(keywordSimilarity("مشروع ECHO والبرمجة", "أعمل على مشروع ECHO باستخدام البرمجة") > 0.5);

const ranked = rankMemories([
  { id: 1, content: "معلومة غير مرتبطة", embedding: vectorB },
  { id: 2, content: "تفصيل مختلف", embedding: vectorA }
], "كيف يرتبط هذا الموضوع؟", vectorA, 8);
assert.equal(ranked[0].id, 2);

let embedCalls = 0;
const persisted = [];
const retrieved = await retrieveRelevantMemories({
  query: "ما تفاصيل المشروع؟",
  memories: [
    { id: 11, content: "المشروع يتضمن بناء مساعد عربي طويل الذاكرة", embedding: null, category: "project" },
    { id: 12, content: "معلومة أخرى محفوظة", embedding: null, category: "general" }
  ],
  embed: async texts => {
    embedCalls++;
    assert.equal(texts.length, 3);
    return { data: [vectorA, vectorA, vectorB] };
  },
  persistEmbedding: async (memory, vector) => persisted.push({ id: memory.id, vector }),
  limit: 8,
  backfillLimit: 5
});
assert.equal(embedCalls, 1);
assert.equal(retrieved.method, "hybrid");
assert.equal(retrieved.embedded, 2);
assert.equal(retrieved.memories[0].id, 11);
assert.equal(persisted.length, 2);

const lexical = await retrieveRelevantMemories({
  query: "مشروع ECHO",
  memories: [
    { id: 21, content: "مشروع ECHO مساعد عربي", embedding: null },
    { id: 22, content: "هواية مختلفة", embedding: null }
  ],
  embed: async () => { throw new Error("model unavailable"); }
});
assert.equal(lexical.method, "keyword");
assert.equal(lexical.memories[0].id, 21);

const wideGraph = await retrieveRelevantMemories({
  query: "مشروع ECHO",
  memories: Array.from({ length: 12 }, (_, index) => ({
    id: 100 + index,
    content: "مشروع ECHO وتطوير مساعد ذكي رقم " + index,
    embedding: null
  })),
  limit: 3,
  embed: null
});
assert.equal(wideGraph.memories.length, 3);
assert.equal(wideGraph.graphMemories.length, 12);

const calls = [];
const db = {
  prepare(sql) {
    const query = { sql, values: [] };
    calls.push(query);
    return {
      bind(...values) {
        query.values = values;
        return {
          async all() {
            return { results: [{
              id: 31, content: "معلومة محفوظة", category: "project",
              created_at: "2026-12-27", embedding_model: null,
              metadata_json: "{}", status: "active"
            }] };
          },
          async first() {
            if (sql.includes("SELECT metadata_json")) return { metadata_json: '{"customFlag":true}' };
            if (sql.includes("SELECT category")) return { category: "project" };
            return null;
          },
          async run() { return { success: true }; }
        };
      }
    };
  }
};
const env = { DB: db };
const candidates = await loadMemoryCandidates(env, "visitor-A", 100);
assert.equal(candidates.length, 1);
assert.equal(candidates[0].embedding, null);
assert.match(calls[0].sql, /m\.visitor_id = \?/);
assert.equal(calls[0].values[0], "visitor-A");
assert.equal(await saveMemoryEmbedding(env, "visitor-A", 31, vectorA, "@cf/baai/bge-m3", "معلومة محفوظة"), true);
const write = calls.at(-1);
assert.match(write.sql, /ON CONFLICT\(memory_id\)/);
assert.equal(write.values[0], 31);
assert.equal(write.values[1], "visitor-A");
const metadata = JSON.parse(write.values[5]);
assert.equal(metadata.customFlag, true);
assert.deepEqual(metadata.embedding, vectorA);

console.log("ECHO semantic memory retrieval tests passed.");
