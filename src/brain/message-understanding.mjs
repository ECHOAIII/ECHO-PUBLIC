// ECHO Message Understanding Layer: normalize informal Arabic and identify the user's communicative act.
// This is a lightweight routing aid; the language model remains responsible for full semantic interpretation.
const MAX_TEXT = 12000;

export function normalizeUserMessage(value = "") {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/[ىي]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ـ]/g, "")
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/(.)\\1{2,}/gu, "$1$1")
    .replace(/\\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT);
}

const patterns = [
  ["correction", /(?:لا مش|مش قصدي|اقصد|قصدي|غلط|مش كده|مش ده|عد\\s*ل|صحح|بدل ذلك|actually|i meant|not that)/u],
  ["continuation", /^(?:كمل|كمل بقى|تابع|استمر|كم\\s*ل|continue|go on|next|وبعدين|بعد كده)[.!؟?\\s]*$/u],
  ["comparison", /(?:قارن|مقارنه|الفرق بين|ايهما افضل|انهي احسن|مميزات وعيوب|compare|versus|\\bvs\\b)/u],
  ["explanation", /(?:اشرح|فهمني|وضح|يعني ايه|ما معنى|ازاي|كيف|ليه|لماذا|explain|what does|how does|why)/u],
  ["troubleshooting", /(?:مش شغال|مش بيشتغل|فيه مشكله|حل المشكله|اصلح|صلح|خطا|ايرور|error|bug|debug|not working|fails?)/u],
  ["creation", /(?:اعمل|انشئ|اكتب|صمم|ابني|طور|نفذ|ضيف|اضف|جهز|create|build|write|design|develop|implement|add)/u],
  ["summarization", /(?:لخص|ملخص|اختصر|الخلاصه|summari[sz]e|tldr)/u],
  ["translation", /(?:ترجم|ترجمه|بالانجليزي|بالعربي|translate|translation)/u],
  ["extraction", /(?:استخرج|طلع لي|هات من الملف|اجمع البيانات|extract|pull out)/u],
  ["opinion", /(?:رايك|ايه رأيك|تنصحني|افضل|اختار ايه|should i|recommend|your opinion)/u],
  ["research", /(?:ابحث|دور على|اخر اخبار|احدث|مصادر|مراجع|دراسات|research|look up|latest)/u],
  ["planning", /(?:خطه|خطة|رتب|جدول|خطوات|مراحل|roadmap|schedule|plan)/u]
];

export function understandUserMessage(value = "") {
  const normalized = normalizeUserMessage(value);
  const signals = [];
  for (const [name, pattern] of patterns) if (pattern.test(normalized)) signals.push(name);
  const question = /[؟?]/u.test(normalized) || /^(?:هل|ماذا|ما|من|متى|اين|فين|ازاي|ليه|how|what|when|where|who)\\b/u.test(normalized);
  const negation = /(?:مش|ليس|لا|مفيش|بدون|never|not|no)\\b/u.test(normalized);
  const urgency = /(?:حالاً|فورا|بسرعه|مستعجل|دلوقتي|urgent|asap|right now)/u.test(normalized);
  const hasReference = /(?:ده|دي|دا|دول|هو|هي|هم|نفسه|نفسها|السابق|اللي فات|ذلك|هذا|it|that|them|same)/u.test(normalized);
  const multiRequest = /(?: وكمان | بالاضافه | وبعدها | ثم | also | and then | as well as )/u.test(" " + normalized + " ");
  const primaryAct = signals[0] || (question ? "question" : "general_request");
  return {
    normalized,
    signals,
    primaryAct,
    question,
    negation,
    urgency,
    hasReference,
    multiRequest,
    shortFollowUp: normalized.length <= 48 && (hasReference || ["continuation", "correction"].includes(primaryAct)),
    confidence: signals.length > 1 ? "mixed_intent" : signals.length === 1 || question ? "heuristic_signal" : "undetermined"
  };
}

export function buildMessageUnderstandingInstruction(result) {
  if (!result || typeof result !== "object") return "";
  const lines = [
    "طبقة فهم الرسالة: افهم مقصد المستخدم لا الكلمات المفتاحية وحدها. اعتبر تصنيف النية إشارات مساعدة وليس حكماً نهائياً، واقرأ الرسالة كاملة مع سياق الأدوار السابقة.",
    "الفعل التواصلي المحتمل: " + String(result.primaryAct || "general_request"),
    ...(result.signals?.length > 1 ? ["توجد مقاصد متعددة محتملة: " + result.signals.join("، ") + ". نفّذ كل الأجزاء المطلوبة بالترتيب ولا تختزلها في نية واحدة."] : []),
    ...(result.shortFollowUp ? ["يبدو أن الرسالة متابعة قصيرة أو إحالة إلى شيء سابق؛ اربطها بالسياق الأقرب قبل تفسيرها كطلب مستقل."] : []),
    ...(result.negation ? ["انتبه للنفي والتصحيح: لا تقلب معنى الجملة ولا تتجاهل ما نفاه المستخدم."] : []),
    ...(result.urgency ? ["هناك إشارة استعجال؛ ابدأ بالنتيجة أو الإجراء المطلوب مباشرةً دون مقدمات طويلة."] : []),
    ...(result.question ? ["إذا كان السؤال يطلب معلومة، أجب عن السؤال نفسه قبل إضافة أي اقتراح."] : []),
    "إذا كانت النية غير محسومة وكان اختلاف التفسير سيغيّر التنفيذ أو النتيجة، اسأل سؤالاً واحداً محدداً؛ وإلا تابع بأقرب تفسير معقول واذكر الافتراض عند الحاجة.",
    "لا تعتبر أخطاء الإملاء أو اللهجة المصرية أو اختصارات الكتابة دليلاً على ضعف المعنى، ولا تطلب من المستخدم إعادة صياغة رسالة مفهومة."
  ];
  return lines.join("\\n");
}
