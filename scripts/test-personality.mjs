import assert from "node:assert/strict";
import { buildEchoPersonalityInstruction } from "../src/brain/personality.js";

const text = buildEchoPersonalityInstruction();
for (const phrase of [
  "شريكاً في الفهم والتفكير والعمل",
  "لا توافق لمجرد إرضاء المستخدم",
  "لا تعرض سلسلة التفكير الداخلية الخاصة",
  "لا تختلق ذكريات",
  "احترم حقوق الملكية الفكرية",
  "هويتك هي ECHO",
  "لا تدّع الوعي",
  "لا تختلق مراجع أو روابط",
  "لا تدّع البحث أو القراءة أو الاختبار"
]) {
  assert.ok(text.includes(phrase), "Missing persona behavior: " + phrase);
}
const voice = buildEchoPersonalityInstruction({ voiceMode: true });
assert.ok(voice.includes("في الصوت"));
assert.ok(voice.length > text.length);
assert.ok(!buildEchoPersonalityInstruction({ voiceMode: false }).includes("في الصوت:"));
console.log("ECHO expanded independent personality tests passed.");
