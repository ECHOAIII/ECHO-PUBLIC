import assert from "node:assert/strict";
import { analyzeMemoryCandidate } from "../src/memory/candidate-matcher.js";

const memories = [
  { id: 10, content: "أعمل على مشروع ECHO باستخدام JavaScript", status: "active" },
  { id: 11, content: "أفضل العمل عن بعد", status: "active" },
  { id: 12, content: "أدرس نظم المعلومات", status: "active" },
  { id: 13, content: "أحب البرمجة", status: "archived" }
];

assert.equal(
  analyzeMemoryCandidate({ content: "اعمل على مشروع ECHO باستخدام JavaScript" }, memories).type,
  "duplicate"
);
const conflict = analyzeMemoryCandidate({ content: "لا أفضل العمل عن بعد" }, memories);
assert.equal(conflict.type, "possible_conflict");
assert.equal(String(conflict.relatedMemoryId), "11");
const update = analyzeMemoryCandidate({ content: "حاليًا أدرس نظم المعلومات في المعهد" }, memories);
assert.equal(update.type, "possible_update");
assert.equal(String(update.relatedMemoryId), "12");
assert.equal(analyzeMemoryCandidate({ content: "أتعلم لغة جديدة في وقت فراغي" }, memories).type, "new");
assert.equal(analyzeMemoryCandidate({ content: "أحب البرمجة" }, memories).type, "new");
assert.equal(analyzeMemoryCandidate({ content: "" }, memories).type, "new");

console.log("ECHO memory candidate matcher tests passed.");
