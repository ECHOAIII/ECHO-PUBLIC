import assert from "node:assert/strict";
import { buildHumanHybridState, buildHumanHybridInstruction } from "../src/brain/human-hybrid.js";

const state = buildHumanHybridState({
  text: "راجع هذا الكود واكتشف سبب الخطأ",
  conversation: [
    { role: "user", content: "أريد إصلاح المشكلة دون تغيير قاعدة البيانات" },
    { role: "assistant", content: "سأحافظ على هذا القيد." }
  ],
  cognitionPlan: { intent: "software_development", complexity: "high", tags: ["code", "reasoning"], qualityReviewRequired: true },
  memoryConsent: false
});
assert.equal(state.architecture, "human_inspired_hybrid");
assert.equal(state.mode, "analytical_problem_solving");
assert.equal(state.workingMemory.items.length, 2);
assert.equal(state.executiveControl.specialistReview, true);
assert.equal(state.learning.persistentConsolidationAllowed, false);
assert.equal(state.safety.requireAuthorizationForSensitiveActions, true);

const voice = buildHumanHybridState({ text: "اشرح بسرعة", voiceMode: true, cognitionPlan: { complexity: "low" } });
assert.ok(voice.attention.priorities[0].includes("سرعة الحوار"));

const instruction = buildHumanHybridInstruction({
  text: "ساعدني في التخطيط",
  cognitionPlan: { intent: "planning", complexity: "medium" }
});
for (const phrase of ["الذاكرة العاملة", "التحكم التنفيذي", "ما وراء المعرفة", "ليست دماغاً بيولوجياً", "لا تحفظ معلومة"]) {
  assert.ok(instruction.includes(phrase), "Missing hybrid cognition layer: " + phrase);
}
console.log("ECHO human-inspired hybrid cognition tests passed.");
