import assert from "node:assert/strict";
import {
  buildMemoryKnowledgeGraph,
  formatMemoryGraphContext
} from "../src/memory/knowledge-graph.js";

const conflict = buildMemoryKnowledgeGraph([
  { id: 1, content: "أنا أحب البرمجة والعمل على مشروع ECHO", category: "preference" },
  { id: 2, content: "أنا لا أحب البرمجة والعمل على مشروع ECHO", category: "preference" },
  { id: 3, content: "أفضل الطهي والقراءة", category: "general" }
]);
assert.equal(conflict.nodes.length, 3);
assert.equal(conflict.possibleConflicts.length, 1);
assert.equal(conflict.possibleConflicts[0].type, "possible_conflict");
assert.ok(conflict.edges.some(edge => edge.source === "1" && edge.target === "2"));

const updates = buildMemoryKnowledgeGraph([
  { id: 10, content: "أعمل في شركة برمجيات وأتعلم تطوير الويب" },
  { id: 11, content: "حاليا أعمل في شركة برمجيات وأتعلم تطوير الويب" }
]);
assert.equal(updates.possibleUpdates.length, 1);
assert.equal(updates.possibleUpdates[0].type, "possible_update");

const sharedEntity = buildMemoryKnowledgeGraph([
  { id: 30, content: "أعمل على مشروع ECHO لبناء مساعد ذكي" },
  { id: 31, content: "مشروع ECHO يحتاج إلى ذاكرة طويلة الأمد" },
  { id: 32, content: "أتعلم Java في المعهد" }
]);
assert.ok(sharedEntity.edges.some(edge =>
  edge.source === "30" && edge.target === "31" &&
  edge.type === "same_entity" && edge.sharedEntities.includes("echo")
));
assert.deepEqual(sharedEntity.entityIndex.echo, ["30", "31"]);
assert.ok(!sharedEntity.edges.some(edge => edge.source === "30" && edge.target === "32"));

const vectorA = Array(64).fill(0);
vectorA[0] = 1;
const vectorB = Array(64).fill(0);
vectorB[0] = 0.9;
vectorB[1] = 0.1;
const semantic = buildMemoryKnowledgeGraph([
  { id: 20, content: "موضوع أول مختلف الكلمات", embedding: vectorA },
  { id: 21, content: "موضوع ثاني مختلف التعبير", embedding: vectorB }
]);
assert.equal(semantic.edges.length, 1);
assert.equal(semantic.edges[0].type, "related");

const context = formatMemoryGraphContext(conflict, [{ id: 1, content: "..." }]);
assert.match(context, /احتمال تعارض/);
assert.match(context, /لا تغيّر أي ذكرى/);
assert.equal(formatMemoryGraphContext(conflict, []), "");

const bounded = buildMemoryKnowledgeGraph(
  Array.from({ length: 130 }, (_, index) => ({
    id: index + 1,
    content: "مشروع برمجة وتطوير نظام"
  })),
  { maxEdges: 12 }
);
assert.equal(bounded.nodes.length, 100);
assert.ok(bounded.edges.length <= 12);

console.log("ECHO memory knowledge graph tests passed.");
