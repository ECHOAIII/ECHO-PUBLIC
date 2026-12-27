import assert from "node:assert/strict";
import {
  assessMemoryLifecycle,
  selectMemoryReviewCandidates,
  formatMemoryLifecycleContext,
  buildMemoryProvenance
} from "../src/memory/lifecycle.js";

const now = Date.parse("2026-12-27T12:00:00.000Z");
const graph = {
  edges: [
    { source: "1", target: "2", type: "possible_conflict" },
    { source: "3", target: "4", type: "possible_update" }
  ]
};
const memories = [
  { id: 1, content: "معلومة قد تتعارض", category: "preference", created_at: "2026-12-20", status: "active", confidence: 0.65, importance: 0.8 },
  { id: 2, content: "معلومة أخرى", category: "preference", created_at: "2026-12-21", status: "active" },
  { id: 3, content: "معلومة قديمة", category: "project", created_at: "2026-01-01", status: "active", importance: 0.9 },
  { id: 4, content: "معلومة محدثة", category: "project", created_at: "2026-12-22", status: "active" },
  { id: 5, content: "انتهت صلاحيتها", created_at: "2026-12-22", valid_until: "2026-12-01", status: "active" },
  { id: 6, content: "مؤرشفة", created_at: "2026-12-22", status: "archived" },
  { id: 7, content: "معلومة حديثة مؤكدة", created_at: "2026-12-26", last_confirmed_at: "2026-12-26", status: "active" },
  { id: 8, content: "اقتراح جديد ينتظر موافقتي", created_at: "2026-12-27", status: "pending_review" }
];
const assessed = assessMemoryLifecycle(memories, graph, now);
const byId = new Map(assessed.map(item => [item.id, item]));
assert.equal(byId.get("1").reviewState, "needs_confirmation");
assert.equal(byId.get("3").reviewState, "needs_confirmation");
assert.equal(byId.get("4").reviewState, "needs_confirmation");
assert.equal(byId.get("5").reviewState, "needs_confirmation");
assert.equal(byId.get("6").reviewState, "not_current");
assert.equal(byId.get("7").reviewState, "current");
assert.equal(byId.get("8").reviewState, "needs_confirmation");
assert.match(byId.get("8").reason, /ينتظر موافقتك/);
assert.equal(byId.get("1").confidence, 0.65);

const review = selectMemoryReviewCandidates(assessed, 3);
assert.equal(review.length, 3);
assert.equal(review[0].reviewState, "needs_confirmation");
assert.ok(review.some(item => item.id === "1"));

const context = formatMemoryLifecycleContext(assessed, [
  { id: 1, content: "..." },
  { id: 7, content: "..." }
]);
assert.match(context, /تحتاج تأكيدًا/);
assert.match(context, /لا تعدّلها/);
assert.equal(formatMemoryLifecycleContext(assessed, []), "");

const provenance = buildMemoryProvenance("project", "2026-12-27T12:00:00.000Z");
assert.equal(provenance.sourceType, "user_message");
assert.equal(provenance.captureMethod, "model_extracted_candidate");
assert.equal(provenance.reviewRequired, true);
assert.equal(provenance.recordedAt, "2026-12-27T12:00:00.000Z");

console.log("ECHO memory lifecycle tests passed.");
