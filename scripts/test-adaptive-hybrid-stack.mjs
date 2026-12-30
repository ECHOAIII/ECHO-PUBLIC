import assert from "node:assert/strict";
import { selectHybridStack, buildAdaptiveHybridStackInstruction } from "../src/brain/adaptive-hybrid-stack.js";

const simple = selectHybridStack({ text: "Hello, how are you?" });
assert.equal(simple.human, true);
assert.equal(simple.domain, true);
assert.equal(simple.response, true);
assert.equal(simple.academic, false);
assert.equal(simple.islamic, false);
assert.equal(simple.multilingual, false);
assert.equal(simple.egyptian, false);
assert.equal(simple.egyptianCorrection, false);

const egyptian = selectHybridStack({ text: "عايز اعرف ازاي اعمل ده" });
assert.equal(egyptian.egyptian, true);
assert.equal(egyptian.egyptianCorrection, true);
assert.equal(egyptian.multilingual, true);

const islamic = selectHybridStack({ text: "ما حكم الصلاة في السفر؟" });
assert.equal(islamic.islamic, true);
assert.equal(islamic.egyptian, false);

const academic = selectHybridStack({ text: "أريد بحثاً علمياً ومراجع", cognitionPlan: { intent: "research" } });
assert.equal(academic.academic, true);

const english = selectHybridStack({ text: "Please explain this algorithm" });
assert.equal(english.academic, true);
assert.equal(english.egyptianCorrection, false);

const prompt = buildAdaptiveHybridStackInstruction({ text: "عايز اعرف ازاي اعمل ده", cognitionPlan: { intent: "general_question" } });
assert.match(prompt, /HUMAN-INSPIRED/);
assert.match(prompt, /FIVE RESPONSE-HUMANIZATION/);
assert.match(prompt, /EIGHTY|ثمانون|تصحيح/);
console.log("Adaptive hybrid stack tests passed.");
