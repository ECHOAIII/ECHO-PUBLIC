import assert from "node:assert/strict";
import { buildOutputLanguageIntegrityInstruction, sanitizeUnexpectedOutput, containsUnexpectedCjk } from "../src/brain/output-language-integrity.js";

const arabicInstruction = buildOutputLanguageIntegrityInstruction({ userText: "اشرح لي الموضوع بالمصري" });
assert.ok(arabicInstruction.includes("اكتب الإجابة بالعربية"));
assert.ok(arabicInstruction.includes("ممنوع إدخال أحرف أو كلمات صينية أو يابانية أو كورية"));
const englishInstruction = buildOutputLanguageIntegrityInstruction({ userText: "Explain this clearly" });
assert.ok(englishInstruction.includes("أجب بلغة المستخدم الأساسية"));
const sourceWithChinese = buildOutputLanguageIntegrityInstruction({ userText: "ترجم هذه الجملة 你好" });
assert.ok(sourceWithChinese.includes("فانقله بدقة"));

const clean = sanitizeUnexpectedOutput("ده رد عربي واضح ومفهوم.", "اشرح بالمصري");
assert.equal(clean.text, "ده رد عربي واضح ومفهوم.");
assert.equal(clean.changed, false);

const contaminated = sanitizeUnexpectedOutput("ده رد عربي 你好 واضح.", "اشرح بالمصري");
assert.equal(contaminated.changed, true);
assert.equal(contaminated.blocked, false);
assert.ok(!containsUnexpectedCjk(contaminated.text, "اشرح بالمصري"));

const sourcePreserved = sanitizeUnexpectedOutput("الترجمة: 你好", "ترجم 你好");
assert.equal(sourcePreserved.text, "الترجمة: 你好");

const severe = sanitizeUnexpectedOutput("你好世界こんにちは안녕하세요中文日本語".repeat(2), "اشرح بالمصري");
assert.equal(severe.blocked, true);
assert.ok(severe.text.includes("تعذر تكوين رد واضح"));

const replacement = sanitizeUnexpectedOutput("نص تالف � ونص سليم", "اشرح بالمصري");
assert.equal(replacement.changed, true);
assert.ok(!replacement.text.includes("�"));

console.log("ECHO output language and Unicode integrity tests passed.");
