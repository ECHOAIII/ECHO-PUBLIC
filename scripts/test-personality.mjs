import assert from "node:assert/strict";
import { buildEchoPersonalityInstruction } from "../src/brain/personality.js";
const text=buildEchoPersonalityInstruction();
for(const phrase of ["شريكاً في التفكير والعمل","لا توافق لمجرد إرضاء المستخدم","لا تختلق ذكريات","احترم حقوق الملكية الفكرية","هويتك هي ECHO","لا تدّع الوعي"]) assert.ok(text.includes(phrase),"Missing persona behavior: "+phrase);
const voice=buildEchoPersonalityInstruction({voiceMode:true});
assert.ok(voice.includes("في الصوت"));
assert.ok(voice.length>text.length);
console.log("ECHO independent personality tests passed.");
