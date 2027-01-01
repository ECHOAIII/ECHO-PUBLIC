import { understandUserMessage, extractMessageFeatures, buildMessageUnderstandingInstruction } from "./message-understanding.mjs";
import { createHybridEntityProfile, buildHybridEntityInstruction } from "./hybrid-entity.mjs";
import { advanceEntityLifecycle, buildEntityLifecycleInstruction, extractGoalEvent } from "./entity-lifecycle.mjs";
const MAX_PLAN_TEXT = 12000;

const RESEARCH_ENGINE_CATALOG = Object.freeze([
  "Google", "Google News", "Bing", "Yahoo", "Brave",
  "Startpage", "Ecosia", "Yandex", "DuckDuckGo", "Mojeek"
]);

function normalizeText(value) {
  if (typeof value === "string") return value.slice(0, MAX_PLAN_TEXT);
  if (Array.isArray(value)) return value.map(part => typeof part === "string" ? part : String(part?.text || "")).join(" ").slice(0, MAX_PLAN_TEXT);
  return String(value || "").slice(0, MAX_PLAN_TEXT);
}

function hasAny(text, pattern) {
  return pattern.test(text);
}

export function planCognition(input = {}) {
  const text = normalizeText(input.text ?? input.userContent);
  const understanding = understandUserMessage(text, { recentMessages: input.recentMessages });
  const messageFeatures = extractMessageFeatures(text);
  const entity = {
    ...createHybridEntityProfile({ userText: text, intent: understanding.primaryAct, hasConversationContext: input.hasConversationContext === true, memoryConsent: input.memoryConsent === true, codeChangeAuthorized: input.codeChangeAuthorized === true, priorEntityState: input.priorEntityState }),
    lifecycleState: advanceEntityLifecycle(input.priorEntityState, { type: "turn_started", intent: understanding.primaryAct, goalEvent: extractGoalEvent(text), userText: text, at: input.now })
  };
  const voiceMode = input.voiceMode === true;
  const attachmentCount = Math.max(0, Math.min(20, Number(input.attachmentCount) || 0));
  const imageCount = Math.max(0, Math.min(10, Number(input.imageCount) || 0));
  const memoryConsent = input.memoryConsent === true;
  const socialConversation = input.socialConversation === true;
  const conversationKind = ["greeting", "acknowledgement", "follow_up"].includes(input.conversationKind) ? input.conversationKind : null;
  const webSearchRequested = input.webSearchRequested === true;
  const imageAnalysisRequested = imageCount > 0 && input.imageAnalysisRequested === true && input.imageAnalysisConsent === true;
  const tags = new Set(["general"]);
  const tools = [];

  if (/[\u0600-\u06FF]/.test(text)) tags.add("arabic");
  if (hasAny(text, /(?:كود|برمجة|برنامج|برمج|بايثون|جافا|جافاسكريبت|تصحيح|debug|code|coding|refactor|implement|software|api)/i)) tags.add("code");
  if (hasAny(text, /(?:احسب|حساب|معادلة|رياضيات|نسبة|كم يساوي|calculate|equation|math)/i)) tags.add("calculation");
  if (hasAny(text, /(?:حلل|تحليل عميق|استدلال|برهن|أثبت|اشتق|منطق|خطوة بخطوة|reasoning|proof|derive|deep analysis|complex)/i)) tags.add("reasoning");
  if (hasAny(text, /(?:بحث|مصادر|دراسة|بحث علمي|مراجع|ورقة علمية|research|citations|literature review)/i)) tags.add("research");
  if (hasAny(text, /(?:بسرعة|باختصار|سريع|quick|brief|short answer)/i) || voiceMode) tags.add("fast");
  if (imageCount || hasAny(text, /(?:صورة|صور|الصورة|حلل الصورة|image|photo|screenshot|vision)/i)) tags.add("vision");
  if (attachmentCount) tags.add("file");

  let intent = "general_question";
  if (hasAny(text, /(?:افتح|شغل|اقفل|أغلق|تحكم في الجهاز|اضغط|اكتب على الشاشة|move mouse|click|launch app)/i)) intent = "device_action";
  else if (hasAny(text, /(?:خطة|خطط|رتب|جدول|مراحل|roadmap|plan|schedule)/i)) intent = "planning";
  else if (tags.has("code")) intent = "software_development";
  else if (tags.has("research")) intent = "research";
  else if (imageCount && imageAnalysisRequested) intent = "image_understanding";
  else if (tags.has("reasoning")) intent = "deep_reasoning";
  else if (attachmentCount) intent = "file_analysis";
  else if (tags.has("calculation")) intent = "calculation";

  const complexity = text.length > 1800 || tags.has("reasoning") || tags.has("code") || tags.has("research") || attachmentCount > 1
    ? "high"
    : text.length < 180 && (tags.has("fast") || voiceMode) ? "low" : "medium";
  const reasoningEffort = voiceMode || complexity === "low" ? "low" : complexity === "high" ? "high" : "medium";
  const explicitReview = /(?:راجع|مراجعة|تحقق|تأكد|تاكد|دقق|تدقيق|اختبر|اختبار|هل هذا صحيح|هل الحل صحيح|verify|review|audit|fact[ -]?check|double[ -]?check|test thoroughly)/i.test(text);
  const reviewableIntent = ["software_development", "research", "deep_reasoning", "file_analysis", "image_understanding"].includes(intent);
  const qualityReviewRequired = !voiceMode && !socialConversation && (
    explicitReview ||
    (complexity === "high" && reviewableIntent &&
      (intent !== "research" || webSearchRequested) &&
      (intent !== "image_understanding" || imageCount > 1))
  );
  const qualityReviewReasons = [
    ...(explicitReview ? ["user_requested_verification"] : []),
    ...(complexity === "high" && reviewableIntent ? ["high_complexity_" + intent] : [])
  ];

  if (webSearchRequested) tools.push("web_search", "multi_engine_research");
  if (webSearchRequested && memoryConsent) tools.push("persistent_research_knowledge");
  if (attachmentCount) tools.push("file_context");
  if (imageAnalysisRequested) tools.push("image_analysis");
  if (memoryConsent) tools.push("memory_context");

  // Keep only actual capability/privacy boundaries here. Conversation style and
  // ordinary uncertainty are handled by ECHO's flexible system prompt, not a
  // stack of generic warnings on every request.
  const constraints = [
    "لا تدّع تنفيذ أداة أو إجراء لم يحدث فعلياً.",
    "لا تخترع عدد محركات البحث أو النتائج أو المصادر أو نسب النجاح أو زمن التنفيذ؛ اذكر هذه الأرقام فقط إذا كانت موجودة صراحةً في بيانات تنفيذ فعلية، وإلا فلا تذكرها.",
    "لا تكشف الأسرار أو بيانات المستخدم الخاصة."
  ];
  if (intent === "device_action") constraints.push("لا تنفذ أي إجراء على الجهاز من خلال خطة التفكير وحدها؛ يلزم مسار تنفيذ مصرح به ومحدود الصلاحيات.");
  if (imageCount && !imageAnalysisRequested) constraints.push("لم تُمنح موافقة تحليل الصور؛ لا تدّع رؤية الصور أو تحليل محتواها.");
  if (voiceMode) constraints.push("ابدأ برد موجز مناسب للصوت، ويمكن التوسع إذا طلب المستخدم.");

  return {
    version: "1.1.0",
    intent,
    understanding,
    messageFeatures,
    entity,
    tags: [...tags],
    complexity,
    reasoningEffort,
    voiceMode,
    plannedTools: tools,
    research: webSearchRequested ? {
      enabled: true,
      strategy: "parallel_multi_engine",
      engines: [...RESEARCH_ENGINE_CATALOG],
      maxInitialPages: 5,
      maxDeepResearchFollowUpPages: 2,
      persistentKnowledgeEnabled: memoryConsent
    } : { enabled: false, engines: [], persistentKnowledgeEnabled: false },
    constraints,
    socialConversation,
    conversationKind,
    qualityReviewRequired,
    qualityReviewReasons,
    evidenceLevel: "heuristic_plan_not_model_confidence"
  };
}

export function buildCognitionInstruction(plan) {
  if (!plan || typeof plan !== "object") return "";
  const lines = [
    "خطة توجيه داخلية مختصرة لمساعدتك في اختيار النهج؛ لا تفرض أسلوباً أو طولاً معيناً على إجابتك:",
    "نوع المهمة: " + String(plan.intent || "general_question"),
    ...(plan.understanding ? [buildMessageUnderstandingInstruction(plan.understanding)] : []),
    ...(plan.messageFeatures?.hasExplicitPreference ? ["تفضيلات صياغة مستخرجة من الرسالة (إشارات مساعدة): " + JSON.stringify(plan.messageFeatures) + ". التزم بها ما لم تتعارض مع طلب أو قيد أعلى أولوية."] : []),
    ...(plan.entity ? [buildHybridEntityInstruction(plan.entity)] : []),
    ...(plan.entity?.lifecycleState ? [buildEntityLifecycleInstruction(plan.entity.lifecycleState)] : []),
    "مستوى التعقيد التقديري: " + String(plan.complexity || "medium"),
    ...(plan.conversationKind === "greeting" ? ["هذه تحية أو سؤال اجتماعي: رد بتحية طبيعية ومباشرة وبلهجة المستخدم، ولا تحوّلها إلى بحث أو تقرير."] : []),
    ...(plan.conversationKind === "acknowledgement" ? ["هذه مجاملة أو إقرار قصير: رد باختصار وبشكل طبيعي، ولا تضف شرحاً أو بحثاً لم يطلبه المستخدم."] : []),
    ...(plan.conversationKind === "follow_up" ? ["هذه متابعة تعتمد على سياق الحوار: اربطها بآخر سؤال وإجابة في المحادثة، وأكمل من موضع التوقف دون إعادة الشرح من البداية. إذا كان مرجع الضمير أو المقصود غير واضح فعلاً، اسأل سؤال توضيح واحداً. لا تبحث على الإنترنت إلا إذا طلب المستخدم البحث صراحةً."] : []),
    ...(plan.qualityReviewRequired ? ["هذه المهمة تستحق مراجعة جودة مستقلة بعد إعداد المسودة. راجع صحة الاستدلال والاكتمال والتناقضات والادعاءات غير المدعومة، ولا تضف معلومات غير موجودة."] : []),
    ...(plan.socialConversation && !plan.conversationKind ? ["هذه رسالة اجتماعية قصيرة: أجب طبيعياً وباختصار دون أدوات أو بحث."] : []),
    "الأدوات التي جُهز سياقها: " + ((Array.isArray(plan.plannedTools) && plan.plannedTools.length) ? plan.plannedTools.join(", ") : "لا توجد أدوات إضافية"),
    ...(plan.research?.enabled ? ["مسار البحث المتاح: تشغيل متوازٍ لمحركات " + (Array.isArray(plan.research.engines) ? plan.research.engines.join("، ") : "متعددة") + ". نجاح كل محرك وقراءة الصفحات يُحسم من نتائج التنفيذ الفعلية، وليس من هذه الخطة."] : []),
    ...(plan.research?.enabled && plan.research.persistentKnowledgeEnabled ? ["يمكن استرجاع المعرفة البحثية السابقة وحفظ مصادر البحث الجديدة وفق موافقة الذاكرة الحالية."] : []),
    ...(Array.isArray(plan.constraints) ? plan.constraints.map(item => "- " + String(item).slice(0, 300)) : []),
    "هذه الخطة تقدير آلي وليست درجة ثقة أو دليلاً. استجب بحرية وبالأسلوب المناسب، مع عدم ادعاء تنفيذ شيء لم يحدث. لا تعرض تفاصيل داخلية عن المحركات أو الأدوات إلا إذا طلبها المستخدم."
  ];
  return lines.join("\n");
}

// DROP TABLE candidate_safety_test;

// Re-triggering the fail-closed candidate workflow test.
