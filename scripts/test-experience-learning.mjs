import assert from "node:assert/strict";
import { buildExperienceLearningContext, formatExperienceLearningContext } from "../src/memory/experience-learning.mjs";

const memories = [
  { id: 1, created_at: "2026-12-01T10:00:00Z", content: "في مشروع ECHO جربت استخدام النموذج الاحتياطي ونجح في حل مشكلة انقطاع الردود" },
  { id: 2, created_at: "2026-12-02T10:00:00Z", content: "في مشروع ECHO جربت زيادة مهلة الطلب وفشل الحل بسبب استمرار الخطأ" },
  { id: 3, created_at: "2026-12-03T10:00:00Z", content: "اختبرت التخزين المؤقت وتحسن جزئيًا لكن بقي البطء" },
  { id: 4, created_at: "2026-12-04T10:00:00Z", content: "أخطط لتجربة حل جديد في المستقبل" },
  { id: 5, created_at: "2026-12-05T10:00:00Z", content: "بدأت مشروع ECHO ثم واجهت مشكلة" }
];
const result = buildExperienceLearningContext(memories, "كيف أعالج مشكلة الردود في مشروع ECHO؟");
assert.equal(result.counts.total, 3);
assert.equal(result.counts.successful, 1);
assert.equal(result.counts.failed, 1);
assert.equal(result.counts.partial, 1);
assert.ok(result.experiences.some(item => item.id === "1" && item.status === "success"));
assert.ok(result.experiences.some(item => item.id === "2" && item.status === "failure"));
assert.ok(!result.experiences.some(item => item.id === "4"), "plans without outcomes are not experiences");
assert.ok(!result.experiences.some(item => item.id === "5"), "events without an explicit trial result are not experiences");
const formatted = formatExperienceLearningContext(result);
assert.match(formatted, /لا تكرر محاولة فاشلة/);
assert.match(formatted, /ليس تحققًا تقنيًا مستقلًا/);
assert.equal(formatExperienceLearningContext({ experiences: [] }), "");
const empty = buildExperienceLearningContext(memories, "مشكلة في طهي الطعام", { minSimilarity: 0.8 });
assert.equal(empty.experiences.length, 0);
console.log("ECHO experience learning tests passed.");
