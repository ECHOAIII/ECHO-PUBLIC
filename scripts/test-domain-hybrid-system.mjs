import assert from "node:assert/strict";
import { buildDomainHybridState, buildDomainHybridInstruction } from "../src/brain/domain-hybrid-system.js";

const health = buildDomainHybridState({
  text: "اشرح أعراض السكري ومصادر العلاج",
  cognitionPlan: { intent: "research" },
  sources: [{ title: "study" }],
  conversation: [{ role: "user", content: "أشعر بالتعب" }]
});
assert.ok(health.domains.includes("medical"));
assert.ok(health.domains.includes("academic"));
assert.ok(health.cooperation.links.some(link => link.from === "medical" && link.to === "academic"));
assert.equal(health.sharedContextBus.sourceCount, 1);

const app = buildDomainHybridState({
  text: "ابنِ تطبيقاً صوتياً لتصميم طبي",
  cognitionPlan: { intent: "software_development" },
  voiceMode: true
});
assert.ok(app.domains.includes("programming"));
assert.ok(app.domains.includes("voice"));
assert.ok(app.domains.includes("medical"));
assert.ok(app.cooperation.links.some(link => link.from === "medical" && link.to === "programming"));
assert.ok(app.cooperation.links.some(link => link.from === "programming" && link.to === "voice"));

const creative = buildDomainHybridState({
  text: "صمم قصة مصورة",
  cognitionPlan: { intent: "creative" }
});
assert.ok(creative.domains.includes("artistic"));

const state = buildDomainHybridState({
  text: "اكتب كوداً لمساعد صوتي طبي",
  cognitionPlan: { intent: "software_development" },
  voiceMode: true,
  memoryConsent: false
});
assert.equal(state.improvementLoop.automaticProductionCodeMutation, false);
assert.equal(state.improvementLoop.databaseMutationByThisLayer, false);
assert.equal(state.sharedContextBus.memoryConsent, false);
assert.equal(state.arbitration.noDomainMayOverrideSafety, true);

const instruction = buildDomainHybridInstruction({
  text: "أنشئ تجربة صوتية فنية",
  cognitionPlan: { intent: "creative" },
  voiceMode: true
});
for (const phrase of [
  "الهجين الطبي",
  "الهجين البرمجي",
  "الهجين الصوتي",
  "الهجين الفني",
  "التطوير الذاتي المنضبط",
  "قواعد البيانات",
  "لا تختلق"
]) {
  assert.ok(instruction.includes(phrase), "Missing connected hybrid rule: " + phrase);
}
console.log("ECHO connected domain-hybrid system tests passed.");
