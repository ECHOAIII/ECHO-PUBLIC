import assert from "node:assert/strict";
import {
  buildDecisionEvolution,
  formatDecisionEvolutionContext
} from "../src/memory/decision-evolution.mjs";

const memories = [
  { id: 1, created_at: "2026-12-01T10:00:00.000Z", content: "قررت استخدام Cloudflare لمشروع ECHO لأن التكلفة أقل من البدائل" },
  { id: 2, created_at: "2026-12-02T10:00:00.000Z", content: "أقترح استخدام Gemini لتحليل الصور في مشروع ECHO" },
  { id: 3, created_at: "2026-12-03T10:00:00.000Z", content: "رفضت استخدام خدمة مدفوعة لمشروع ECHO بسبب عدم وجود ميزانية" },
  { id: 4, created_at: "2026-12-04T10:00:00.000Z", content: "قررت استخدام Ollama محليًا لمشروع ECHO" },
  { id: 5, created_at: "2026-12-05T10:00:00.000Z", content: "غيرت قراري واستبدلت القرار السابق في مشروع ECHO، وسأستخدم حلًا مجانيًا بدلًا منه" },
  { id: 6, created_at: "2026-12-06T10:00:00.000Z", content: "أجلت القرار بشأن استضافة مشروع ECHO مؤقتًا" },
  { id: 7, created_at: "2026-12-07T10:00:00.000Z", content: "قررت استخدام نموذج مجاني آخر لمشروع ECHO" }
];
const graph = {
  nodes: memories.map(item => ({ id: String(item.id), entities: ["echo"] })),
  edges: [
    { source: "1", target: "2", type: "same_entity" },
    { source: "2", target: "3", type: "same_entity" },
    { source: "3", target: "4", type: "same_entity" },
    { source: "4", target: "5", type: "possible_update" },
    { source: "5", target: "6", type: "same_entity" },
    { source: "6", target: "7", type: "same_entity" }
  ]
};

const evolution = buildDecisionEvolution(memories, graph, { selectedIds: ["1"] });
assert.deepEqual(evolution.decisions.map(item => item.id), ["1", "2", "3", "4", "5", "6", "7"]);
assert.equal(evolution.decisions[0].status, "confirmed");
assert.match(evolution.decisions[0].reason, /التكلفة أقل/);
assert.equal(evolution.decisions[1].status, "proposed");
assert.equal(evolution.decisions[2].status, "rejected");
assert.equal(evolution.decisions[3].status, "confirmed");
assert.equal(evolution.decisions[4].status, "superseded_explicitly");
assert.equal(evolution.decisions[5].status, "paused");
assert.equal(evolution.decisions[6].status, "confirmed");
assert.ok(evolution.supersessions.some(item => item.previousDecisionId === "4" && item.changingDecisionId === "5"));

const rendered = formatDecisionEvolutionContext(evolution);
assert.match(rendered, /لا تعتبر الاقتراح قرارًا/);
assert.match(rendered, /الاستبدال لا يُسجل إلا بعبارة صريحة/);
assert.match(rendered, /استبدال صريح/);

// A later decision alone must not supersede an earlier one.
const unrelated = buildDecisionEvolution([
  { id: 10, created_at: "2026-12-01", content: "قررت استخدام Cloudflare لمشروع ECHO" },
  { id: 11, created_at: "2026-12-02", content: "قررت استخدام Ollama لمشروع ECHO" }
], { nodes: [], edges: [] });
assert.equal(unrelated.supersessions.length, 0);

assert.equal(formatDecisionEvolutionContext({ decisions: [] }), "");
assert.equal(buildDecisionEvolution([], null).count, 0);
console.log("ECHO decision evolution tests passed.");
