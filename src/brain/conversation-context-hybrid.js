// Layer 1: conversational context and reference continuity.
const clean = value => String(value ?? "").replace(/\\s+/g, " ").trim().slice(0, 1200);
export function buildConversationContextHybrid({ text = "", conversation = [] } = {}) {
  const turns = Array.isArray(conversation) ? conversation.slice(-7) : [];
  const lastAssistant = [...turns].reverse().find(turn => turn?.role === "assistant");
  const lastUser = [...turns].reverse().find(turn => turn?.role === "user");
  return [
    "طبقة سياق الحوار: افهم الرسالة الحالية في ضوء آخر الأدوار ذات الصلة؛ اربط الضمائر والإشارات مثل «ده/دي/كمل/نفسه» بمرجعها الأقرب المدعوم بالسياق. لا تطلب إعادة معلومة موجودة بالفعل.",
    "حافظ على الأسماء والقرارات والقيود التي ما زالت سارية، لكن لا تعتبر كل معلومة قديمة حقيقة دائمة. إذا تعددت المراجع المحتملة وكان الاختيار سيغيّر الإجابة، اسأل سؤالاً واحداً محدداً.",
    "الرسالة الحالية: " + clean(text),
    lastUser ? "آخر طلب سابق ذي صلة: " + clean(lastUser.content) : "",
    lastAssistant ? "آخر رد سابق: " + clean(lastAssistant.content) : ""
  ].filter(Boolean).join("\\n");
}
