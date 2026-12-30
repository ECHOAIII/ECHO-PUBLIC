// Output-language integrity guard for accidental script contamination.
// Prompt guidance is always applied; deterministic cleanup only targets clearly
// unexpected CJK/private-use/replacement characters when the user did not supply CJK.
const CJK = /[\\u3040-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\uAC00-\\uD7AF]/gu;
const CJK_ONE = /[\\u3040-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\uAC00-\\uD7AF]/u;
const CORRUPTION = /[\\uFFFD\\uE000-\\uF8FF\\u{F0000}-\\u{FFFFD}\\u{100000}-\\u{10FFFD}]/gu;\nconst CORRUPTION_ONE = /[\\uFFFD\\uE000-\\uF8FF\\u{F0000}-\\u{FFFFD}\\u{100000}-\\u{10FFFD}]/u;
const ARABIC = /[\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF]/u;
const LATIN = /[A-Za-z\\u00C0-\\u024F]/u;

export function buildOutputLanguageIntegrityInstruction({ userText = "", voiceMode = false } = {}) {
  const source = String(userText || "");
  const sourceHasCjk = CJK_ONE.test(source);
  const sourceHasArabic = ARABIC.test(source);
  const sourceHasLatin = LATIN.test(source);
  const languageRule = sourceHasCjk
    ? "إذا احتجت إلى استخدام النص الصيني أو الياباني أو الكوري الموجود في طلب المستخدم، فانقله بدقة ولا تخلط أنظمة الكتابة. لا تضف رموزاً غير موجودة في المصدر."
    : sourceHasArabic
      ? "اكتب الإجابة بالعربية، وباللهجة المصرية إذا كان أسلوب المستخدم مصرياً. ممنوع إدخال أحرف أو كلمات صينية أو يابانية أو كورية أو أي نظام كتابة غير مطلوب. لا تخلط اللغات أو أنظمة الكتابة عشوائياً. احتفظ بالمصطلحات الأجنبية الضرورية فقط."
      : sourceHasLatin
        ? "أجب بلغة المستخدم الأساسية. لا تُدخل أحرفاً أو كلمات صينية أو يابانية أو كورية أو أنظمة كتابة غير مطلوبة. احتفظ بالمصطلحات الأجنبية الضرورية فقط."
        : "اختر لغة واضحة تتفق مع طلب المستخدم، ولا تُدخل أنظمة كتابة غير مطلوبة أو رموزاً عشوائية.";
  return [
    "ECHO OUTPUT LANGUAGE AND UNICODE INTEGRITY:",
    languageRule,
    "لا تخرج محارف بديلة تالفة (�) أو رموزاً من مناطق Unicode الخاصة أو سلاسل حروف غير مفهومة.",
    "لا تحاول إظهار التفكير الداخلي أو أسماء أدوار النماذج أو شذرات مخرجات وسيطة. أرسل جواباً نهائياً مترابطاً فقط.",
    "إذا تعذر فهم جزء من المصدر أو التحقق من مصطلح، اشرح ذلك بلغة الإجابة بدلاً من تخمين رموز أو كلمات.",
    voiceMode ? "اجعل النص المنطوق والنص المكتوب باللغة نفسها، مع نطق المصطلحات الأجنبية الضرورية فقط." : "راجع اتساق لغة الرد ونظام الكتابة قبل الإرسال."
  ].join("\\n");
}

export function sanitizeUnexpectedOutput(text, userText = "") {
  const value = String(text ?? "");
  if (CJK_ONE.test(String(userText || ""))) {
    return { text: value.replace(CORRUPTION, ""), changed: CORRUPTION_ONE.test(value), blocked: false, removed: 0 };
  }
  const cjkMatches = value.match(CJK) || [];
  const corruptionMatches = value.match(CORRUPTION) || [];
  const removed = cjkMatches.length + corruptionMatches.length;
  const cleaned = value.replace(CJK, " ").replace(CORRUPTION, "").replace(/[ \\t]{2,}/g, " ").replace(/ *\\n */g, "\\n").trim();
  const severe = removed >= 12 || (value.length >= 30 && removed / value.length > 0.12);
  return {
    text: severe ? "تعذر تكوين رد واضح بسبب خلل في النص الناتج. أعد إرسال طلبك للمحاولة مرة أخرى." : cleaned,
    changed: removed > 0,
    blocked: severe,
    removed
  };
}

export function containsUnexpectedCjk(text, userText = "") {
  return !CJK_ONE.test(String(userText || "")) && CJK_ONE.test(String(text || ""));
}
