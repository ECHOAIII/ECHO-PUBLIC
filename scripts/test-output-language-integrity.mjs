import assert from "node:assert/strict";
import {
 buildOutputLanguageIntegrityInstruction,
 detectOutputLanguageIntent,
 sanitizeOutputChunk,
 sanitizeUnexpectedOutput,
 containsUnexpectedCjk
} from "../src/brain/output-language-integrity.js";

const arabic="اشرح لي الموضوع بالمصري";
const instruction=buildOutputLanguageIntegrityInstruction({userText:arabic});
assert.ok(instruction.includes("اكتب بالعربية"));
assert.ok(instruction.includes("لا تُدخل حروفاً صينية"));
assert.equal(detectOutputLanguageIntent(arabic).primaryLanguage,"ar");

const clean=sanitizeUnexpectedOutput("ده رد عربي واضح ومفهوم.",arabic);
assert.equal(clean.text,"ده رد عربي واضح ومفهوم.");
assert.equal(clean.changed,false);

const mixed=sanitizeUnexpectedOutput("ده رد عربي 你好 واضح.",arabic);
assert.equal(mixed.text,"ده رد عربي واضح.");
assert.equal(mixed.changed,true);
assert.ok(!containsUnexpectedCjk(mixed.text,arabic));

const sourceCjk="اشرح معنى 你好 بالمصري";
const sourcePreserved=sanitizeUnexpectedOutput("كلمة 你好 معناها مرحباً، والرمز こんにちは غير مطلوب.",sourceCjk);
assert.ok(sourcePreserved.text.includes("你好"));
assert.ok(!sourcePreserved.text.includes("こんにちは"));
const repeatedSourceCharacter=sanitizeUnexpectedOutput("النص 你你你 غير مطلوب.", "اشرح معنى 你");
assert.ok(!repeatedSourceCharacter.text.includes("你你你"));

const explicitChinese="اكتب الرد بالصيني: مرحباً";
assert.equal(detectOutputLanguageIntent(explicitChinese).requestedCjk,true);
const requested=sanitizeUnexpectedOutput("你好世界",explicitChinese);
assert.equal(requested.text,"你好世界");
assert.equal(requested.blocked,false);
assert.ok(buildOutputLanguageIntegrityInstruction({userText:explicitChinese}).includes("استخدم اللغة الصينية"));

const codePreserved=sanitizeUnexpectedOutput("مثال كود:\n```js\nconst title = \"你好\";\n```\nتم.",arabic);
assert.ok(codePreserved.text.includes("你好"));
assert.equal(codePreserved.removed,0);
const inlineCodePreserved=sanitizeUnexpectedOutput("المصطلح `你好` داخل كود.",arabic);
assert.ok(inlineCodePreserved.text.includes("`你好`"));
assert.equal(inlineCodePreserved.removed,0);

const urlPreserved=sanitizeUnexpectedOutput("الرابط https://example.com/你好 مفيد.",arabic);
assert.ok(urlPreserved.text.includes("https://example.com/你好"));

const severe=sanitizeUnexpectedOutput("你好世界こんにちは안녕하세요中文日本語".repeat(2),arabic);
assert.equal(severe.blocked,true);
assert.ok(severe.text.includes("تعذر تكوين رد واضح"));

const replacement=sanitizeUnexpectedOutput("نص تالف � ونص سليم",arabic);
assert.equal(replacement.changed,true);
assert.ok(!replacement.text.includes("�"));

const bidi=sanitizeUnexpectedOutput("رد\u202Eعربي",arabic);
assert.equal(bidi.text,"ردعربي");

assert.equal(sanitizeOutputChunk("رد 你 جيد",arabic),"رد  جيد");
assert.equal(sanitizeOutputChunk("你",sourceCjk),"你");

console.log("ECHO output language integrity v2 tests passed.");
