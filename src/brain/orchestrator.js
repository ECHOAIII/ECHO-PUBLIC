const MAX_PLAN_TEXT = 12000;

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
  const voiceMode = input.voiceMode === true;
  const attachmentCount = Math.max(0, Math.min(20, Number(input.attachmentCount) || 0));
  const imageCount = Math.max(0, Math.min(10, Number(input.imageCount) || 0));
  const memoryConsent = input.memoryConsent === true;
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

  if (webSearchRequested) tools.push("web_search");
  if (attachmentCount) tools.push("file_context");
  if (imageAnalysisRequested) tools.push("image_analysis");
  if (memoryConsent) tools.push("memory_context");

  const constraints = [
    "لا تدّع تنفيذ أداة أو إجراء لم يحدث فعليًا.",
    "ميّز بين المعلومات المؤكدة والاستنتاج والاحتمال.",
    "إذا كان السياق أو الدليل غير كافٍ، صرّح بذلك واطلب المعلومة الضرورية.",
    "لا تكشف الأسرار أو بيانات المستخدم الخاصة."
  ];
  if (intent === "device_action") constraints.push("لا تنفذ أي إجراء على الجهاز من خلال خطة التفكير وحدها؛ يلزم مسار تنفيذ مصرح به ومحدود الصلاحيات.");
  if (imageCount && !imageAnalysisRequested) constraints.push("لم تُمنح موافقة تحليل الصور؛ لا تدّع رؤية الصور أو تحليل محتواها.");
  if (voiceMode) constraints.push("ابدأ برد موجز مناسب للصوت، ويمكن التوسع إذا طلب المستخدم.");

  return {
    version: "1.0.0",
    intent,
    tags: [...tags],
    complexity,
    reasoningEffort,
    voiceMode,
    plannedTools: tools,
    constraints,
    evidenceLevel: "heuristic_plan_not_model_confidence"
  };
}

export function buildCognitionInstruction(plan) {
  if (!plan || typeof plan !== "object") return "";
  const lines = [
    "توجيهات العقل المركزي ECHO (خطة توجيه داخلية وليست دليلًا على تنفيذ الأدوات):",
    "نوع المهمة: " + String(plan.intent || "general_question"),
    "مستوى التعقيد التقديري: " + String(plan.complexity || "medium"),
    "الأدوات التي جُهز سياقها: " + ((Array.isArray(plan.plannedTools) && plan.plannedTools.length) ? plan.plannedTools.join(", ") : "لا توجد أدوات إضافية"),
    ...(Array.isArray(plan.constraints) ? plan.constraints.map(item => "- " + String(item).slice(0, 300)) : []),
    "اعتمد فقط على محتوى المحادثة والنتائج التي أُرفقت بالفعل. هذه الخطة تقدير آلي وليست درجة ثقة في صحة الإجابة."
  ];
  return lines.join("\n");
}
