const PROTECTED = /\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]*\x60|https?:\/\/[^\s)]+|\[[^\]]+\]\([^)]+\)/gu;
const UI_TOKEN = /\b(?:UITextView|UIView|UIButton|UILabel|UITableView|UICollectionView|NSLog|console\.log|TypeError|ReferenceError|SyntaxError|StackTrace)\b/gu;
const ARABIC_GLUE_PATTERNS = [
  /(?:أنت|انت|أنا|انا|إحنا|احنا|هو|هي)(?:جاهز|محتاج|تقدر|ممكن|عايز|عاوز|بتقدر|هتقدر)/u,
  /(?:أساعدك|اساعدك|ساعدك|أقدر|اقدر|تقدر|ممكن)(?:فيها|في|مع|علي|على|بها|من)/u,
  /(?:أو|او|حتى|لكن|بس|عشان|لأن|لان)(?:حاجة|شيء|أي|اي|حتى|تقدر|ممكن|تعمل)/u,
  /(?:قول|قولي|قوليلي|ابعت|ابعث|اكتب|احكي)(?:لي|لنا|بردك|براحتك|التفاصيل)/u,
  /(?:مش|ما|لا)(?:عارف|فاهم|محتاج|تقدر|ينفع|عندك)/u
];
const TECHNICAL_REQUEST = /(?:برمج|كود|شفرة|تطبيق|واجهة|iOS|Swift|UIKit|React|JavaScript|Python|API|مكوّن|مكون)/iu;
const GREETING = /^(?:(?:السلام\s+عليكم(?:\s+ورحمة\s+الله(?:\s+وبركاته)?)?)|(?:أهلا|اهلا|أهلًا|اهلًا|مرحبا|مرحبًا|هاي|هلا|صباح\s+الخير|مساء\s+الخير|hello|hi|hey|good\s+morning|good\s+evening))(?:\s*[!.،؟]*)$/iu;

function maskProtected(value) {
  const spans = [];
  const text = String(value ?? "").replace(PROTECTED, span => {
    const token = "ECHOPROTECTED" + spans.length + "TOKEN";
    spans.push([token, span]);
    return token;
  });
  return { text, spans };
}
function restoreProtected(value, spans) {
  let result = value;
  for (const [token, span] of spans) result = result.split(token).join(span);
  return result;
}
export function getSimpleIdentityReply(userText = "") {
  const source = String(userText ?? "").normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "").trim()
    .replace(/[؟?!.,،؛:]+$/u, "").trim();
  if (/^(?:(?:ما|ايه|إيه)\s+)?اسمك(?:\s+(?:ايه|إيه|ما))?$|^(?:انت|أنت)\s+(?:مين|من)\s*(?:انت|أنت)?$|^(?:مين|من)\s+(?:انت|أنت)$/u.test(source)) {
    return "اسمي ECHO.";
  }
  return null;
}

export function getSimpleFrustrationReply(userText = "") {
  const source = String(userText ?? "").normalize("NFKC")
    .replace(/[\\u064B-\\u065F\\u0670\\u06D6-\\u06ED]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/[ىي]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ـ]/g, "")
    .replace(/[.!؟،؛]+/g, " ")
    .replace(/\\s+/g, " ")
    .trim();
  if (!/^(?:تبا لك|تباً? لك|اللعنه عليك|يا غبي|يا حمار|يا فاشل|انت غبي|انت فاشل|ردك زفت|ردك سيئ|كلامك زفت|كلامك فارغ|انت مش فاهم|مش بتفهم)$/u.test(source)) return null;
  return "واضح إن ردي ضايقك. هراجع اللي قلته وأصلّح الخطأ بدل ما أغيّر الموضوع.";
}

export function getSimpleConversationReply(messages = []) {
  if (!Array.isArray(messages) || messages.length < 2) return null;
  const last = messages[messages.length - 1];
  const previous = messages[messages.length - 2];
  if (last?.role !== "user" || previous?.role !== "assistant") return null;
  const userText = String(last.content ?? "").normalize("NFC").trim();
  const assistantText = String(previous.content ?? "").normalize("NFC").trim();
  const askedHow = /(?:عامل|عاملة)\s+(?:إيه|ايه|إزاي|ازاي)\s*\??|كيف\s+حالك/u.test(assistantText);
  const wellbeingReply = /^(?:بخير|الحمد\s+لله|تمام|كويس|كويسة|زي\s+الفُل|زي\s+الفل|ماشي\s+الحمد\s+لله)(?:\s*[!.،؟]*)$/u.test(userText);
  if (askedHow && wellbeingReply) return "الحمد لله، دايمًا بخير! 😊 تحب نتكلم في إيه؟";
  return null;
}

export function getSimpleGreetingReply(userText = "") {
  const source = String(userText ?? "").normalize("NFC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  if (!GREETING.test(source)) return null;
  if (/^(?:السلام\s+عليكم)/iu.test(source)) return "وعليكم السلام ورحمة الله وبركاته. أهلًا بيك!";
  if (/^(?:صباح\s+الخير)/iu.test(source)) return "صباح النور! أهلًا بيك.";
  if (/^(?:مساء\s+الخير)/iu.test(source)) return "مساء النور! أهلًا بيك.";
  return "أهلًا بيك! عامل إيه؟";
}
export function repairAssistantText(value, userText = "") {
  const original = String(value ?? "");
  const masked = maskProtected(original);
  let text = masked.text.normalize("NFC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  const userSource = String(userText ?? "");
  if (!/\b(?:UITextView|UIView|UIButton|UILabel|UITableView|UICollectionView|NSLog|console\.log|TypeError|ReferenceError|SyntaxError|StackTrace)\b/i.test(userSource) && !TECHNICAL_REQUEST.test(userSource)) {
    text = text.replace(UI_TOKEN, "");
  }
  const safeArabicCorrections = [
    [/(^|[\s،؛.!؟])(?:انت|أنت)جاهز/gu, "$1أنت جاهز"],
    [/(^|[\s،؛.!؟])(?:انت|أنت)محتاج/gu, "$1أنت محتاج"],
    [/أساعدكفيها/gu, "أساعدك فيها"],
    [/اساعدكفيها/gu, "أساعدك فيها"],
    [/أوحاجة/gu, "أو حاجة"],
    [/اوحاجة/gu, "أو حاجة"],
    [/أوحتى/gu, "أو حتى"],
    [/اوحتى/gu, "أو حتى"],
    [/قوليبردك/gu, "قولي براحتك"],
    [/قوليليبردك/gu, "قوليلي براحتك"]
  ];
  for (const [pattern, replacement] of safeArabicCorrections) text = text.replace(pattern, replacement);
  text = text
    .replace(/[ \t]+([،؛:!?؟])/g, "$1")
    .replace(/([،؛:!?؟])(?=\S)/g, "$1 ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  text = restoreProtected(text, masked.spans);
  return { text, changed: text !== original };
}
export function assessAssistantOutput(value, userText = "") {
  const original = String(value ?? "");
  const masked = maskProtected(original);
  const prose = masked.text;
  const userSource = String(userText ?? "");
  const uiPattern = /\b(?:UITextView|UIView|UIButton|UILabel|UITableView|UICollectionView|NSLog|console\.log|TypeError|ReferenceError|SyntaxError|StackTrace)\b/gu;
  const uiLeaks = uiPattern.test(prose) && !/\b(?:UITextView|UIView|UIButton|UILabel|UITableView|UICollectionView|NSLog|console\.log|TypeError|ReferenceError|SyntaxError|StackTrace)\b/i.test(userSource) && !TECHNICAL_REQUEST.test(userSource);
  let glueCount = 0;
  for (const pattern of ARABIC_GLUE_PATTERNS) if (pattern.test(prose)) glueCount++;
  const punctuationRuns = (prose.match(/[،؛:!?؟][^\s\n]/gu) || []).length;
  const emptyOrTiny = original.trim().length > 0 && original.trim().length < 2;
  const issues = [];
  if (uiLeaks) issues.push("ui_or_debug_token_leak");
  if (glueCount) issues.push("joined_arabic_words");
  if (punctuationRuns >= 2) issues.push("missing_punctuation_spacing");
  if (emptyOrTiny) issues.push("incomplete_output");
  return { ok: issues.length === 0, needsRepair: uiLeaks || glueCount >= 2 || punctuationRuns >= 3 || emptyOrTiny, issues, glueCount, uiLeaks };
}
export function buildAssistantOutputQualityInstruction({ userText = "", voiceMode = false } = {}) {
  return [
    "ECHO FINAL OUTPUT QUALITY GATE:",
    "اكتب الكلمات العربية منفصلة بمسافات طبيعية؛ لا تدمج كلمتين مستقلتين.",
    "لا تُظهر أسماء مكونات الواجهة أو متغيرات البرمجة أو رسائل التصحيح داخل إجابة عادية إلا إذا سأل المستخدم عنها.",
    "لا تكرر نصوص الأزرار أو عناصر الواجهة في الرد.",
    "راجع الإملاء والنحو وعلامات الترقيم مع الحفاظ على المعنى واللهجة المقصودة.",
    "لا تغيّر أسماء أو أرقام أو اقتباسات أو شيفرات صحيحة.",
    voiceMode ? "اجعل الإجابة طبيعية عند النطق، بجمل قصيرة واضحة." : "اجعل الرد النهائي واضحاً ومباشراً وسهل القراءة.",
    "إذا كان الطلب تحية فقط، أجب بتحية قصيرة طبيعية."
  ].join("\n");
}
