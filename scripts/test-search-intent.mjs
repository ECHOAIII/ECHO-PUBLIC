import assert from "node:assert/strict";
import { buildSearchQueryVariants, classifyConversationMessage, isConversationalMessage, shouldSearchWeb } from "../src/research/search-intent.mjs";

const yes = [
  "ابحث عن نتيجة الزمالك ضد بيراميدز",
  "ما آخر أخبار كوبا اليوم؟",
  "ما آخر الأخبار؟",
  "ابحث عن أخبار التكنولوجيا",
  "كم سعر الدولار الآن؟",
  "قارن أسعار اللابتوبات الحالية",
  "حالة الطقس اليوم في القاهرة",
  "latest Cloudflare Workers AI models",
  "Who won the match yesterday?",
  "افتح الرابط https://example.com",
  "ما أحدث إصدار من Node.js؟",
  "موعد مباراة الأهلي القادمة",
  "فيه ايه في كوبا؟",
  "Compare current prices for laptops",
  "ما آخر تطورات الذكاء الاصطناعي؟",
  "نتيجة الزمالك وبيراميدز"
];
for (const value of yes) assert.equal(shouldSearchWeb(value), true, "Expected search: " + value);

const no = [
  "اشرح لي مفهوم قواعد البيانات",
  "اكتب لي برنامج جافا بسيط",
  "ما الفرق بين RAM و ROM؟",
  "اكتب قصة قصيرة عن السفر",
  "حل المعادلة 2 + 2",
  "اشرح لي هذا المفهوم من معرفتك فقط",
  "ما هو التفكير المنطقي؟",
  "إيه أخبارك؟",
  "اش اخبارك؟",
  "أخبارك إيه؟",
  "ما أخبارك؟",
  "وش أخبارك؟",
  "شخبارك؟",
  "كيف حالك؟",
  "شلونك؟",
  "يا واحشنا وش أخبارك؟",
  "يا وحشنا وش أخبارك؟",
  "اش اخبارك؟ انتو وهل ما يسألون؟",
  "اش اخبارك؟ انتو وهل ما يسولون؟",
  "عامل إيه؟",
  "إزيك؟",
  "السلام عليكم",
  "صباح الخير",
  "مساء الخير",
  "شكرا",
  "تمام",
  "انت عامل ايه؟",
  "How are you?",
  "Hello!",
  "Thanks!",
  "كمل",
  "كمّل من حيث توقفنا",
  "تابع",
  "وضح أكتر",
  "اشرح أكثر",
  "مش فاهم",
  "ازاي يعني؟",
  "طب وبعدين؟",
  "وإنت؟",
  "وانت؟",
  "تمام كمل",
  "قول تاني",
  "اختصر",
  "بالتفصيل",
  "continue",
  "tell me more"
];
for (const value of no) assert.equal(shouldSearchWeb(value), false, "Expected no search: " + value);
for (const value of no.slice(7)) assert.equal(isConversationalMessage(value), true, "Expected conversational: " + value);
for (const value of ["كمل", "تابع", "وضح أكتر", "وإنت؟", "طب وبعدين؟"]) assert.equal(classifyConversationMessage(value), "follow_up");
assert.equal(classifyConversationMessage("إزيك؟"), "greeting");
assert.equal(classifyConversationMessage("شكرا"), "acknowledgement");
assert.equal(classifyConversationMessage("ما هو الذكاء الاصطناعي؟"), null);
assert.equal(classifyConversationMessage("ليه أسعار الذهب ارتفعت اليوم؟"), null);

assert.equal(isConversationalMessage("إيه أخبارك؟ ابحث عن أخبار التكنولوجيا"), false);
assert.equal(shouldSearchWeb("إيه أخبارك؟ ابحث عن أخبار التكنولوجيا"), true);
assert.equal(isConversationalMessage("عايز أعرف آخر أخبار التكنولوجيا"), false);
assert.equal(shouldSearchWeb("عايز أعرف آخر أخبار التكنولوجيا"), true);
assert.equal(shouldSearchWeb("ابحث عن سعر الذهب بدون بحث"), false);
assert.equal(shouldSearchWeb("سؤال عادي", { force: true }), true);
assert.equal(shouldSearchWeb("", { force: true }), false);
assert.equal(shouldSearchWeb(null), false);

console.log("ECHO automatic web-search intent and social conversation tests passed.");

const variants = buildSearchQueryVariants("ابحث عن آخر أخبار الذكاء الاصطناعي اليوم");
assert.equal(variants[0], "ابحث عن آخر أخبار الذكاء الاصطناعي اليوم");
assert(variants.length <= 2 && variants.some(query => query.includes("الذكاء الاصطناعي")), "Search planner should create a compact, topic-preserving alternative.");
assert.equal(buildSearchQueryVariants("").length, 0);
