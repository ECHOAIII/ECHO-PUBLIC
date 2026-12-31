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
    .replace(/(.)\1{2,}/gu, "$1$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEXT);
}

const patterns = [
  ["correction", /(?:لا مش|مش قصدي|اقصد|قصدي|غلط|مش كده|مش ده|عد\s*ل|صحح|بدل ذلك|actually|i meant|not that)/u],
  ["continuation", /^(?:كمل|كمل بقى|تابع|استمر|كم\s*ل|continue|go on|next|وبعدين|بعد كده)[.!؟?\s]*$/u],
  ["comparison", /(?:قارن|مقارنه|الفرق بين|ايهما افضل|انهي احسن|مميزات وعيوب|compare|versus|\bvs\b)/u],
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

function analyzeConversationContext(messages = [], currentText = "") {
  const history = Array.isArray(messages)
    ? messages.filter(item => item && (item.role === "user" || item.role === "assistant")).slice(-8)
    : [];
  const previousUser = [...history].reverse().find(item => item.role === "user");
  const previousAssistant = [...history].reverse().find(item => item.role === "assistant");
  const current = normalizeUserMessage(currentText);
  const hasHistory = Boolean(previousUser || previousAssistant);
  const referencesPrior = /(?:^|\s)(?:ده|دي|دا|دول|هو|هي|هم|هما|التاني|التانيه|الاول|الاولى|نفسه|نفسها|كده|هناك|ذلك|هذا|اللي|السابق|it|that|them|the other|same)(?:\s|$|[؟?])/u.test(current);
  const continuation = /^(?:كمل|كمل بقى|تابع|استمر|وسع|زود|كمل من هنا|continue|go on|next)(?:[.!؟?\s]*)$/u.test(current);
  const formatChange = /(?:اختصر|بالتفصيل|في جدول|على شكل نقاط|بالمصري|بالعربي|بالانجليزي|من غير مقدمات|بدون مقدمات|بمثال|مثال عملي|simpler|shorter|in a table|bullet points)/u.test(current);
  const correction = /(?:لا مش قصدي|مش قصدي|قصدي|اقصد|انا اقصد|ده مش اللي طلبته|مش ده اللي عايزه|فهمتني غلط|انت فهمت غلط|not what i meant|i meant|you misunderstood)/u.test(current);
  const assistantAskedQuestion = Boolean(previousAssistant && /[؟?]\s*$/.test(String(previousAssistant.content || "").trim()));
  const previousTopic = previousUser ? String(previousUser.content || "").trim().slice(0, 320) : "";
  const previousAnswer = previousAssistant ? String(previousAssistant.content || "").trim().slice(0, 320) : "";
  let followUpKind = "none";
  if (correction) followUpKind = "correction";
  else if (continuation) followUpKind = "continuation";
  else if (formatChange) followUpKind = "format_change";
  else if (referencesPrior || /(?:^|\\s)(?:طب|طيب|وبعدين|ليه|ازاي|والتاني|والباقي)(?:\\s|[؟?]|$)/u.test(current)) followUpKind = "contextual_reference";
  else if (assistantAskedQuestion && current.length <= 80) followUpKind = "answer_to_assistant_question";
  return { hasHistory, followUpKind, referencesPrior, assistantAskedQuestion, previousTopic, previousAnswer, shouldUseRecentContext: hasHistory && followUpKind !== "none" };
}

function detectArabicDialect(value = "") {
  const text = normalizeUserMessage(value);
  const scores = {
    egyptian: (text.match(/(?:^|[^\\p{L}\\p{N}])(?:عايز|عاوزه|عاوز|ازاي|دلوقتي|بتاع|بتاعة|كده|بقى|معلش|لسه|اوي|مش|انت|احنا)(?=$|[^\\p{L}\\p{N}])/gu) || []).length,
    gulf: (text.match(/(?:^|[^\\p{L}\\p{N}])(?:ابغى|وش|شلون|الحين|تبغى|كذا|مو|وايد|زين)(?=$|[^\\p{L}\\p{N}])/gu) || []).length,
    levantine: (text.match(/(?:^|[^\\p{L}\\p{N}])(?:بدي|شو|هلأ|هلق|كتير|هيك|بدك|كيفك)(?=$|[^\\p{L}\\p{N}])/gu) || []).length,
    maghrebi: (text.match(/(?:^|[^\\p{L}\\p{N}])(?:بغيت|واش|دابا|علاش|بزاف|شنو)(?=$|[^\\p{L}\\p{N}])/gu) || []).length
  };
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return ranked[0][1] > 0 && ranked[0][1] > ranked[1][1]
    ? { name: ranked[0][0], confidence: ranked[0][1] >= 2 ? "moderate" : "low" }
    : { name: "undetermined", confidence: "low" };
}

export function understandUserMessage(value = "", options = {}) {
  const normalized = normalizeUserMessage(value);
  const conversation = analyzeConversationContext(options.recentMessages, value);
  const dialect = detectArabicDialect(value);
  const signals = [];
  for (const [name, pattern] of patterns) if (pattern.test(normalized)) signals.push(name);
  const question = /[؟?]/u.test(normalized) || /^(?:هل|ماذا|ما|من|متى|اين|فين|ازاي|ليه|how|what|when|where|who)(?=$|[^\\p{L}\\p{N}])/u.test(normalized);
  const negation = /(?:^|[^\\p{L}\\p{N}])(?:مش|ليس|لا|مفيش|بدون|never|not|no)(?=$|[^\\p{L}\\p{N}])/u.test(normalized);
  const urgency = /(?:حالاً|فورا|بسرعه|مستعجل|دلوقتي|urgent|asap|right now)/u.test(normalized);
  const hasReference = /(?:ده|دي|دا|دول|هو|هي|هم|نفسه|نفسها|السابق|اللي فات|ذلك|هذا|it|that|them|same)/u.test(normalized);
  const multiRequest = /(?: وكمان | بالاضافه | وبعدها | ثم | also | and then | as well as )/u.test(" " + normalized + " ");
  const primaryAct = signals[0] || (question ? "question" : "general_request");
  const quotedOrPlayful = /(?:معنى\s+(?:ال)?(?:كلمه|عباره)|ترجم\s+(?:ال)?(?:كلمه|عباره)|واحد\s+قال|حد\s+قال|اقتباس|بهزر|بضحك|😂|🤣|😅)/u.test(normalized);
  const directInsult = /(?:^|\s)(?:تبا\s+لك|تباً?\s+لك|اللعنه\s+عليك|يا\s+(?:غبي|حمار|فاشل)|انت\s+(?:غبي|فاشل)|ردك\s+(?:زفت|سيئ|وحش)|كلامك\s+(?:زفت|فارغ)|انت\s+مش\s+فاهم|مش\s+بتفهم)(?:[.!؟،\s]|$)/u.test(normalized);
  const frustrationWords = /(?:زهقت|اتخنقت|مستفز|مستفزه|ده\s+كلام\s+فارغ|مش\s+معقول|الرد\s+(?:ده\s+)?(?:سيئ|وحش|زفت)|ردك\s+(?:سيئ|وحش|زفت)|مش\s+بتسمعني|انت\s+مش\s+بتسمع|مش\s+بتفهمني|ضيعت\s+وقتي|waste\s+of\s+time|this\s+is\s+wrong|you\s+are\s+not\s+listening)/u.test(normalized);
  const directedHostility = directInsult && !quotedOrPlayful;
  const frustration = (directedHostility || frustrationWords) && !quotedOrPlayful;
  const tone = { state: quotedOrPlayful ? "quoted_or_playful" : frustration ? "frustrated" : "neutral", directedAtAssistant: directedHostility, quotedOrPlayful };
  return {
    normalized,
    signals,
    tone,
    dialect,
    conversation,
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


function detectPreference(text, patterns) {
  for (const [value, pattern] of patterns) if (pattern.test(text)) return value;
  return null;
}

export function extractMessageFeatures(value = "") {
  const text = normalizeUserMessage(value);
  const outputFormat = detectPreference(text, [
    ["table", /(?:في جدول|جدول مقارن|على شكل جدول|as a table)/u],
    ["list", /(?:نقاط|في شكل نقاط|قائمة|bullet points|as a list)/u],
    ["steps", /(?:خطوه بخطوه|خطوات مرقمه|step by step|numbered steps)/u],
    ["code", /(?:اكتب الكود|الكود كامل|اعطني الكود|code only|full code)/u],
    ["prose", /(?:في فقرة|شرح نصي|paragraph|prose)/u]
  ]);
  const responseLength = detectPreference(text, [
    ["brief", /(?:باختصار|مختصر|من غير تفاصيل|quickly|briefly|short answer)/u],
    ["detailed", /(?:بالتفصيل|شرح كامل|بعمق|تفصيلي|in detail|comprehensive)/u]
  ]);
  const tone = detectPreference(text, [
    ["formal", /(?:رسمي|بصيغه رسميه|professional|formal tone)/u],
    ["simple", /(?:ببساطه|بشكل بسيط|فهمني|simple words|beginner)/u],
    ["casual", /(?:بالعاميه|بالمصري|بطريقه عاديه|casual|conversational)/u]
  ]);
  const language = detectPreference(text, [
    ["english", /(?:بالانجليزي|باللغة الانجليزيه|in english|english only)/u],
    ["arabic", /(?:بالعربي|باللغة العربيه|in arabic|arabic only)/u],
    ["same_as_user", /(?:بنفس اللغه|نفس لغة السؤال|same language)/u]
  ]);
  const audience = detectPreference(text, [
    ["beginner", /(?:للمبتدئين|انا مبتدئ|من الصفر|beginner|starting from scratch)/u],
    ["expert", /(?:للمتخصصين|مستوى متقدم|expert audience|advanced level)/u],
    ["academic", /(?:للدكتور|للدكتور الجامعي|للامتحان|بحث جامعي|academic|university)/u]
  ]);
  const questionKinds = [];
  if (/(?:ليه|لماذا|سبب|why|reason)/u.test(text)) questionKinds.push("why");
  if (/(?:ازاي|كيف|طريقه|how to|how do)/u.test(text)) questionKinds.push("how");
  if (/(?:امتى|متى|موعد|when)/u.test(text)) questionKinds.push("when");
  if (/(?:فين|اين|مكان|where)/u.test(text)) questionKinds.push("where");
  const constraints = [];
  if (/(?:مجانا|مجاني|بدون فلوس|من غير دفع|free|no cost)/u.test(text)) constraints.push("no_cost");
  if (/(?:بدون انترنت|اوفلاين|محلي|local only|offline)/u.test(text)) constraints.push("offline");
  if (/(?:من غير ما تغير|لا تغير|ممنوع التعديل|do not change)/u.test(text)) constraints.push("preserve_existing");
  if (/(?:من غير اسئله|لا تسالني|without asking)/u.test(text)) constraints.push("avoid_clarification");
  const negatedAction = /(?:ما تعملش|متعملش|لا تقم ب|لا تنفذ|ممنوع|dont|do not|never)/u.test(text);
  return {
    outputFormat, responseLength, tone, language, audience,
    questionKinds, constraints, negatedAction,
    hasExplicitPreference: Boolean(outputFormat || responseLength || tone || language || audience || constraints.length)
  };
}

export function buildMessageUnderstandingInstruction(result) {
  if (!result || typeof result !== "object") return "";
  const lines = [
    "طبقة فهم الرسالة: افهم مقصد المستخدم لا الكلمات المفتاحية وحدها. اعتبر تصنيف النية إشارات مساعدة وليس حكماً نهائياً، واقرأ الرسالة كاملة مع سياق الأدوار السابقة.",
    "الفعل التواصلي المحتمل: " + String(result.primaryAct || "general_request"),
    ...(result.signals?.length > 1 ? ["توجد مقاصد متعددة محتملة: " + result.signals.join("، ") + ". نفّذ كل الأجزاء المطلوبة بالترتيب ولا تختزلها في نية واحدة."] : []),
    ...(result.shortFollowUp ? ["يبدو أن الرسالة متابعة قصيرة أو إحالة إلى شيء سابق؛ اربطها بالسياق الأقرب قبل تفسيرها كطلب مستقل."] : []),
    ...(result.conversation?.shouldUseRecentContext ? [
      "نوع المتابعة من سياق المحادثة: " + String(result.conversation.followUpKind || "contextual_reference") + ".",
      result.conversation.followUpKind === "correction"
        ? "التصحيح الحالي يغيّر فهم الطلب السابق؛ اعتمد الصياغة الجديدة ولا تتمسك بتفسيرك السابق."
        : result.conversation.followUpKind === "format_change"
          ? "المستخدم يعدّل شكل الإجابة أو مستوى التفصيل؛ حافظ على نفس الموضوع وغيّر طريقة العرض فقط."
          : result.conversation.followUpKind === "continuation"
            ? "أكمل من آخر نقطة فعلية توقفت عندها، ولا تعِد البداية."
            : result.conversation.followUpKind === "answer_to_assistant_question"
              ? "فسّر الرسالة كإجابة محتملة عن سؤالك السابق، واستخدمها لتقدم الحوار."
              : "حلّ الإشارات والضمائر بالرجوع إلى آخر موضوع وردّ ذي صلة؛ لا تخترع مرجعاً إذا تعددت الاحتمالات."
    ] : []),
    ...(result.dialect?.name && result.dialect.name !== "undetermined" ? [
      "مؤشر اللهجة من ألفاظ المستخدم: " + result.dialect.name + " (الثقة: " + result.dialect.confidence + "). استخدمها بصورة طبيعية دون مبالغة أو تحويل اللهجة إلى قالب مصطنع."
    ] : []),
    ...(result.negation ? ["انتبه للنفي والتصحيح: لا تقلب معنى الجملة ولا تتجاهل ما نفاه المستخدم."] : []),
    ...(result.urgency ? ["هناك إشارة استعجال؛ ابدأ بالنتيجة أو الإجراء المطلوب مباشرةً دون مقدمات طويلة."] : []),
    ...(result.tone?.state === "frustrated" ? [
      "تظهر في الرسالة علامة إحباط أو غضب. لا تتعامل معها كتحية أو مجاملة أو طلب تهنئة؛ اعترف بسبب الانزعاج الظاهر باختصار، وابقَ في موضوع المحادثة، ثم أصلح الخطأ أو اسأل عما يحتاج تصحيحاً.",
      ...(result.tone.directedAtAssistant ? ["الغضب موجّه إلى المساعد على الأرجح: لا تجادل المستخدم ولا ترد بإهانة أو مزاح أو تبرير دفاعي. تحمّل مسؤولية الرد السابق إذا كان هو السبب، وقدم رداً هادئاً ومباشراً باللهجة نفسها."] : [])
    ] : []),
    ...(result.question ? ["إذا كان السؤال يطلب معلومة، أجب عن السؤال نفسه قبل إضافة أي اقتراح."] : []),
    "إذا كانت النية غير محسومة وكان اختلاف التفسير سيغيّر التنفيذ أو النتيجة، اسأل سؤالاً واحداً محدداً؛ وإلا تابع بأقرب تفسير معقول واذكر الافتراض عند الحاجة.",
    "لا تعتبر أخطاء الإملاء أو اللهجة المصرية أو اختصارات الكتابة دليلاً على ضعف المعنى، ولا تطلب من المستخدم إعادة صياغة رسالة مفهومة."
  ];
  return lines.join("\n");
}
