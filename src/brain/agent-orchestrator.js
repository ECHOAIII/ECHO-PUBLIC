const ROLE_CATALOG = {
  coordinator: "منسق المهمة: افهم المطلوب، حافظ على نطاق الطلب، واجمع النتيجة النهائية.",
  programmer: "متخصص البرمجة: افحص المتطلبات والحالات الحدية والأمان والاختبارات، ولا تخترع نتائج تشغيل.",
  researcher: "متخصص البحث: فرّق بين الحقائق والاستنتاجات، ولا تنسب معلومة إلى مصدر لم يُرفق.",
  analyst: "المحلل: جزّئ المشكلة إلى أسباب وأدلة ونتائج، واذكر الافتراضات.",
  planner: "المخطط: رتّب العمل إلى خطوات قابلة للتحقق وحدد الاعتماديات والمخاطر.",
  document: "متخصص الملفات: اعتمد على النص المستخرج فقط، وصرّح إذا كانت الصور أو الجداول غير مقروءة.",
  vision: "متخصص الصور: استخدم وصف الصورة المرفق فقط، ولا تدّع رؤية ما لم يُحلل.",
  device_safety: "مراجع إجراءات الجهاز: لا تقترح تنفيذًا إلا عبر أداة مصرح بها ومحدودة الصلاحيات.",
  calculator: "مراجع الحساب: تحقق من الوحدات والعمليات والنتيجة، واظهر خطوات الحساب عند الحاجة.",
  reviewer: "مراجع الجودة: راجع الاكتمال والتناقضات والافتراضات والمبالغة قبل صياغة الرد."
};

export function planAgentTeam(cognitionPlan = {}) {
  const tags = new Set(Array.isArray(cognitionPlan.tags) ? cognitionPlan.tags : []);
  const intent = String(cognitionPlan.intent || "general_question");
  const roles = ["coordinator"];
  if (intent === "software_development" || tags.has("code")) roles.push("programmer");
  if (intent === "research" || tags.has("research")) roles.push("researcher");
  if (intent === "deep_reasoning" || cognitionPlan.complexity === "high") roles.push("analyst");
  if (intent === "planning") roles.push("planner");
  if (intent === "file_analysis" || tags.has("file")) roles.push("document");
  if (intent === "image_understanding" || tags.has("vision")) roles.push("vision");
  if (intent === "device_action") roles.push("device_safety");
  if (intent === "calculation") roles.push("calculator");
  if (cognitionPlan.complexity === "high" || roles.length > 2) roles.push("reviewer");
  const uniqueRoles = [...new Set(roles)].slice(0, 5);
  return {
    version: "1.0.0",
    mode: "single_model_multi_role",
    roles: uniqueRoles,
    maxRoles: 5,
    independentModelCalls: 1,
    note: "الأدوار عدسات تخصصية داخل استدعاء نموذج واحد؛ ليست وكلاء مستقلين ولا استدعاءات نماذج منفصلة."
  };
}

export function buildAgentInstruction(agentPlan) {
  if (!agentPlan || !Array.isArray(agentPlan.roles)) return "";
  const roles = agentPlan.roles.filter(role => Object.hasOwn(ROLE_CATALOG, role));
  return [
    "تنسيق الأدوار التخصصية في ECHO:",
    ...roles.map(role => "- " + ROLE_CATALOG[role]),
    "طبّق الأدوار ذات الصلة فقط، ثم قدّم إجابة واحدة متماسكة للمستخدم.",
    "لا تزعم أن وكلاء مستقلين أو أدوات خارجية نُفذت؛ هذا الطلب عولج باستدعاء نموذج واحد."
  ].join("\n");
}


export function shouldRunAgentReview({ voiceMode = false, cognitionPlan = {}, agentPlan = {} } = {}) {
  return voiceMode !== true &&
    cognitionPlan.complexity === "high" &&
    Array.isArray(agentPlan.roles) &&
    agentPlan.roles.includes("reviewer");
}

export function buildAgentReviewConversation(conversation, draft, maxDraftChars = 10000) {
  const safeConversation = Array.isArray(conversation) ? conversation.slice() : [];
  const boundedDraft = String(draft || "").slice(0, Math.max(1000, Math.min(12000, maxDraftChars)));
  safeConversation.push(
    { role: "assistant", content: boundedDraft },
    {
      role: "user",
      content: "أنت الآن مراجع مستقل للجودة. راجع مسودة الإجابة السابقة مقابل طلب المستخدم والسياق المتاح. صحح الأخطاء والتناقضات والادعاءات غير المدعومة، واحذف التكرار. لا تضف حقائق أو مصادر غير موجودة. إذا كانت المسودة سليمة فأعدها كما هي. أخرج الإجابة النهائية للمستخدم فقط دون ذكر أنك مراجع أو شرح عملية المراجعة."
    }
  );
  return safeConversation;
}


export async function runBoundedAgentReview({
  runModel,
  model,
  conversation,
  draft,
  buildRequestOptions,
  extractReply
} = {}) {
  const fallback = String(draft || "").trim();
  if (typeof runModel !== "function" || typeof buildRequestOptions !== "function" || typeof extractReply !== "function" || !model || !fallback) {
    return { reply: fallback, reviewed: false, reason: "invalid_review_configuration" };
  }
  try {
    const reviewConversation = buildAgentReviewConversation(conversation, fallback);
    const options = buildRequestOptions(model, reviewConversation, "low", false);
    if (Object.prototype.hasOwnProperty.call(options, "max_completion_tokens")) {
      options.max_completion_tokens = Math.min(1200, Number(options.max_completion_tokens) || 1200);
    } else {
      options.max_tokens = Math.min(1200, Number(options.max_tokens) || 1200);
    }
    const result = await runModel(model, options);
    const revised = extractReply(result);
    if (typeof revised === "string" && revised.trim()) {
      return { reply: revised.trim(), reviewed: true, reason: null };
    }
    return { reply: fallback, reviewed: false, reason: "empty_review" };
  } catch {
    return { reply: fallback, reviewed: false, reason: "review_unavailable" };
  }
}
