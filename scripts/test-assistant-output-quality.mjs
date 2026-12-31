import assert from "node:assert/strict";
import {
 getSimpleGreetingReply,
 getSimpleIdentityReply,
 getSimpleConversationReply,
 getSimpleFrustrationReply,
 repairAssistantText,
 assessAssistantOutput,
 buildAssistantOutputQualityInstruction
} from "../src/brain/assistant-output-quality.mjs";

assert.equal(getSimpleGreetingReply("اهلا"), "أهلًا بيك! عامل إيه؟");
assert.equal(getSimpleIdentityReply("اسمك"), "اسمي ECHO.");
assert.equal(getSimpleIdentityReply("إيه اسمك؟"), "اسمي ECHO.");
assert.equal(getSimpleIdentityReply("أنت مين؟"), "اسمي ECHO.");
assert.equal(getSimpleIdentityReply("اسمك إيه والذكاء الاصطناعي بيشتغل إزاي؟"), null);
assert.equal(getSimpleGreetingReply("السلام عليكم"), "وعليكم السلام ورحمة الله وبركاته. أهلًا بيك!");
assert.equal(getSimpleGreetingReply("اهلا، ممكن تشرح البرمجة؟"), null);
assert.equal(getSimpleFrustrationReply("تبا لك"), "واضح إن ردي ضايقك. هراجع اللي قلته وأصلّح الخطأ بدل ما أغيّر الموضوع.");
assert.equal(getSimpleFrustrationReply("تباً لك!"), "واضح إن ردي ضايقك. هراجع اللي قلته وأصلّح الخطأ بدل ما أغيّر الموضوع.");
assert.equal(getSimpleFrustrationReply("إنت غبي"), "واضح إن ردي ضايقك. هراجع اللي قلته وأصلّح الخطأ بدل ما أغيّر الموضوع.");
assert.equal(getSimpleFrustrationReply("اشرح لي ليه ده حصل"), null);
assert.equal(getSimpleFrustrationReply("تبا لك، اشرح لي الخطأ في الكود"), null);
assert.equal(getSimpleConversationReply([
 {role:"assistant",content:"أهلًا بيك! عامل إيه؟"},
 {role:"user",content:"بخير"}
]), "الحمد لله، دايمًا بخير! 😊 تحب نتكلم في إيه؟");
assert.equal(getSimpleConversationReply([
 {role:"assistant",content:"أهلًا بيك! عامل إيه؟"},
 {role:"user",content:"محتاج مساعدة في البرمجة"}
]), null);
assert.equal(getSimpleConversationReply([
 {role:"assistant",content:"أهلًا بيك!"},
 {role:"user",content:"بخير"}
]), null);

const bad = "سعدت جداً بخالقالكلام بينا. UITextViewإذا كملت الأخيرحاجة انتجاهزأساعدكفيها، سواء طلب علمأوحاجة مهنية أوحتىدراستك ومشاكلك،قوليبردك..عادي.";
const assessment = assessAssistantOutput(bad, "اهلا");
assert.equal(assessment.needsRepair, true);
assert.ok(assessment.issues.includes("ui_or_debug_token_leak"));
assert.ok(assessment.issues.includes("joined_arabic_words"));

const repaired = repairAssistantText(bad, "اهلا");
assert.ok(!repaired.text.includes("UITextView"));
assert.ok(repaired.text.includes("أنت جاهز"));
assert.ok(repaired.text.includes("أساعدك فيها"));
assert.ok(repaired.text.includes("أو حاجة"));
assert.ok(repaired.text.includes("أو حتى"));
assert.ok(repaired.text.includes("قولي براحتك"));

const code = "مثال: \x60UITextView\x60 و\x60\x60\x60swift\nlet label = \"UILabel()\";\n\x60\x60\x60";
assert.equal(repairAssistantText(code, "اشرح UITextView").text, code);
assert.equal(repairAssistantText("استخدم UITextView لعرض النص.", "اشرح لي واجهة iOS").text, "استخدم UITextView لعرض النص.");
assert.equal(assessAssistantOutput("رد عربي واضح.", "اهلا").needsRepair, false);
assert.ok(buildAssistantOutputQualityInstruction({userText:"اهلا"}).includes("لا تدمج كلمتين"));
console.log("ECHO assistant output quality tests passed.");
