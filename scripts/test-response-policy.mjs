import assert from "node:assert/strict";
import { buildResponseInstruction, classifyResponseMode } from "../src/brain/response-policy.js";

assert.equal(classifyResponseMode({ intent: "software_development" }), "coding");
assert.equal(classifyResponseMode({ intent: "research" }), "research");
assert.equal(classifyResponseMode({ intent: "file_analysis" }), "file_analysis");
assert.equal(classifyResponseMode({ intent: "general_question" }, "اكتب لي كود JavaScript"), "coding");
assert.equal(classifyResponseMode({ intent: "general_question" }, "اكتب قصة قصيرة"), "creative");
assert.equal(classifyResponseMode({ intent: "general_question" }, "نتكلم عن الفكرة"), "conversation");

const general = buildResponseInstruction({ intent: "general_question" });
assert.ok(general.includes("ابدأ بالإجابة أو النتيجة المطلوبة مباشرة"));
assert.ok(general.includes("اقرأ آخر رسالة على ضوء المحادثة كلها"));
assert.ok(general.includes("لا تطلب من المستخدم إعادة معلومة موجودة بالفعل"));
assert.ok(general.includes("اسأل سؤالاً واحداً محدداً"));
assert.ok(general.includes("لا تكشف التفكير الداخلي الخاص"));
assert.ok(general.includes("نمط الحوار"));

const coding = buildResponseInstruction({ intent: "software_development" });
assert.ok(coding.includes("كوداً كاملاً متسقاً قابلاً للتطبيق"));
assert.ok(coding.includes("لا تدّع نجاح البناء أو الاختبار"));

const research = buildResponseInstruction({ intent: "research" });
assert.ok(research.includes("قارن المصادر"));
assert.ok(research.includes("لا تختلق مصدراً"));

const voice = buildResponseInstruction({ intent: "general_question", voiceMode: true });
assert.ok(voice.includes("نمط الصوت"));
assert.ok(voice.includes("جمل سهلة النطق"));

const creative = buildResponseInstruction({ intent: "general_question" }, { userText: "اكتب قصة قصيرة" });
assert.ok(creative.includes("النمط الإبداعي"));


assert.equal(classifyResponseMode({ intent: "general_question" }, "ترجم النص للإنجليزية"), "translation");
assert.equal(classifyResponseMode({ intent: "general_question" }, "لخص هذا المقال"), "summarization");
assert.equal(classifyResponseMode({ intent: "general_question" }, "اشرح لي قواعد البيانات"), "teaching");
assert.equal(classifyResponseMode({ intent: "general_question" }, "قارن بين Java و Python"), "comparison");
assert.equal(classifyResponseMode({ intent: "general_question" }, "تنصحني أختار أي لابتوب؟"), "decision_support");
assert.equal(classifyResponseMode({ intent: "general_question" }, "حل مشكلة الخطأ في التطبيق"), "troubleshooting");
assert.equal(classifyResponseMode({ intent: "general_question" }, "استخرج الأسماء في جدول"), "structured_extraction");
assert.equal(classifyResponseMode({ intent: "general_question" }, "اكتب رسالة رسمية"), "writing");

for (const [mode, phrase] of [
  ["translation", "حافظ على المعنى والنبرة"],
  ["summarization", "الأفكار والنتائج الأساسية"],
  ["teaching", "ابدأ من مستوى المتعلم"],
  ["comparison", "قارن الخيارات على معايير متطابقة"],
  ["decision_support", "حدد الهدف والقيود"],
  ["troubleshooting", "افصل السبب عن الأعراض"],
  ["structured_extraction", "استخرج الحقول المطلوبة فقط"],
  ["writing", "نصاً نهائياً قابلاً للنسخ والإرسال"]
]) {
  assert.ok(buildResponseInstruction({ intent: mode }).includes(phrase), `Missing guidance for ${mode}`);
}

console.log("ECHO adaptive response policy tests passed.");
