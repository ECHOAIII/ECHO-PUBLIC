import assert from "node:assert/strict";
import { buildCausalMemoryGraph, formatCausalMemoryContext } from "../src/memory/causal-memory.mjs";

const memories = [
  { id: 1, created_at: "2026-12-01T10:00:00Z", content: "واجهت مشكلة في مشروع ECHO بسبب انتهاء حصة Workers AI المجانية" },
  { id: 2, created_at: "2026-12-02T10:00:00Z", content: "قررت استخدام نموذج احتياطي لمشروع ECHO لأن حصة Workers AI المجانية انتهت" },
  { id: 3, created_at: "2026-12-03T10:00:00Z", content: "أدى ضعف الاتصال إلى تأخر رفع ملفات مشروع ECHO" },
  { id: 4, created_at: "2026-12-04T10:00:00Z", content: "بدأت أتعلم Java" },
  { id: 5, created_at: "2026-12-05T10:00:00Z", content: "مشروع ECHO يحتاج تحسين الذاكرة" }
];
const graph = { nodes: [
  { id: "1", entities: ["echo"] }, { id: "2", entities: ["echo"] },
  { id: "3", entities: ["echo"] }, { id: "4", entities: ["java"] }, { id: "5", entities: ["echo"] }
] };
const result = buildCausalMemoryGraph(memories, graph, { selectedIds: ["2", "3", "4", "5"] });
assert.equal(result.claimCount, 2);
assert.ok(result.claims.some(item => item.id === "2" && item.cause.includes("حصة Workers AI")));
assert.ok(result.claims.some(item => item.id === "3" && item.effect.includes("تأخر رفع")));
assert.ok(result.links.some(item => item.causeMemoryId === "5" && item.claimMemoryId === "2") === false,
  "unrelated generic project mention must not be promoted to a cause link");
assert.ok(result.claims.every(item => item.confidenceBasis.includes("صريحة")));
const rendered = formatCausalMemoryContext(result);
assert.match(rendered, /السبب/);
assert.match(rendered, /النتيجة/);
assert.match(rendered, /لا تستنتج السببية من الترتيب الزمني وحده/);
assert.equal(formatCausalMemoryContext({ claims: [] }), "");

const nonCausal = buildCausalMemoryGraph([
  { id: 10, content: "بدأت مشروع ECHO ثم واجهت مشكلة في النشر" },
  { id: 11, content: "بعد ذلك تحسن الأداء" }
], graph);
assert.equal(nonCausal.claimCount, 0, "chronological sequence alone is not causal evidence");

console.log("ECHO causal memory tests passed.");
