import assert from "node:assert/strict";
import { buildAcademicHybridState, buildAcademicHybridInstruction } from "../src/brain/academic-hybrid.js";

const research = buildAcademicHybridState({
  text: "اكتب مراجعة أدبيات عن أثر الذكاء الاصطناعي",
  cognitionPlan: { intent: "research", complexity: "high" },
  sources: [{ title: "sample" }]
});
assert.equal(research.architecture, "academic_hybrid");
assert.equal(research.mode, "research");
assert.equal(research.rigor, "high");
assert.equal(research.sourceAwareness.suppliedSourceCount, 1);
assert.equal(research.integrity.noPlagiarism, true);

const teaching = buildAcademicHybridState({
  text: "اشرح لي قواعد البيانات",
  cognitionPlan: { intent: "tutoring" }
});
assert.equal(teaching.mode, "teaching");

const quantitative = buildAcademicHybridState({
  text: "احسب الانحراف المعياري",
  cognitionPlan: { intent: "calculation" }
});
assert.equal(quantitative.mode, "quantitative");

const instruction = buildAcademicHybridInstruction({
  text: "راجع هذه الدراسة",
  cognitionPlan: { intent: "research" },
  sources: []
});
for (const phrase of [
  "المنهج العلمي",
  "لا تختلق",
  "الارتباط عن السببية",
  "النزاهة الأكاديمية",
  "ليست قاعدة بيانات علمية"
]) {
  assert.ok(instruction.includes(phrase), "Missing academic layer: " + phrase);
}
console.log("ECHO academic hybrid cognition tests passed.");
