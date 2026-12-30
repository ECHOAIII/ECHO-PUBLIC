import assert from "node:assert/strict";
import { buildFiveResponseHybridsInstruction } from "../src/brain/five-response-hybrids.js";

const instruction = buildFiveResponseHybridsInstruction({
  text: "كمل من آخر نقطة وخلي الرد طبيعي",
  conversation: [
    { role: "user", content: "عايز أطور ECHO" },
    { role: "assistant", content: "أضفنا طبقات العقل السابقة." },
    { role: "user", content: "كمل من آخر نقطة وخلي الرد طبيعي" }
  ],
  voiceMode: false
});
for (const phrase of [
  "سياق الحوار",
  "الصياغة الطبيعية",
  "النبرة والملاءمة الاجتماعية",
  "تدفق الحوار",
  "تحرير الرد",
  "90% كهدف تقييم",
  "لا تتظاهر بامتلاك مشاعر"
]) assert.ok(instruction.includes(phrase), "Missing response hybrid: " + phrase);
assert.ok(instruction.length < 10000, "Prompt layer unexpectedly large");
console.log("ECHO five response-hybrid tests passed.");
