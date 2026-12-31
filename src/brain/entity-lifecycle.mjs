// ECHO persistent lifecycle state. Stores operational metadata only; never message contents.
export const ENTITY_LIFECYCLE_VERSION = "1.0.0";
const MAX_INTENTS = 12;
const MAX_TASKS = 12;

function clean(value, max=100) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0,max);
}

export function advanceEntityLifecycle(previous, event={}) {
  const source = previous && typeof previous === "object" ? previous : {};
  const priorIntents = Array.isArray(source.recentIntents) ? source.recentIntents : [];
  const priorTasks = Array.isArray(source.recentTaskIds) ? source.recentTaskIds : [];
  const intent = clean(event.intent || "general_question", 64) || "general_question";
  const taskId = clean(event.taskId || "", 100);
  return {
    version: ENTITY_LIFECYCLE_VERSION,
    identity: "ECHO",
    turnCount: Math.max(0, Number(source.turnCount) || 0) + (event.type === "turn_started" ? 1 : 0),
    recentIntents: [...priorIntents.map(x=>clean(x,64)).filter(Boolean), ...(event.type === "turn_started" ? [intent] : [])].slice(-MAX_INTENTS),
    recentTaskIds: [...priorTasks.map(x=>clean(x,100)).filter(Boolean), ...(taskId ? [taskId] : [])].slice(-MAX_TASKS),
    lastIntent: event.type === "turn_started" ? intent : clean(source.lastIntent || intent,64),
    lastOutcome: clean(event.outcome || source.lastOutcome || "initialized",64),
    updatedAt: clean(event.at || new Date().toISOString(),40)
  };
}

export function buildEntityLifecycleInstruction(state) {
  if (!state || state.identity !== "ECHO") return "";
  return [
    "ECHO LIFECYCLE CONTINUITY:",
    "هذه بيانات تشغيلية مختصرة مستعادة من جلسات سابقة، وليست ذاكرة لنصوص المحادثات.",
    "عدد الأدوار المسجلة: " + String(Math.max(0,Number(state.turnCount)||0)),
    "آخر نوع مهمة: " + clean(state.lastIntent || "غير معروف",64),
    "آخر نتيجة مسجلة: " + clean(state.lastOutcome || "غير معروف",64),
    "المهام الأخيرة المتتبعة: " + (Array.isArray(state.recentTaskIds) ? state.recentTaskIds.slice(-5).map(x=>clean(x,100)).join(", ") : "لا توجد"),
    "استخدم هذه البيانات للاستمرارية فقط؛ لا تستنتج منها تفاصيل أو تفضيلات لم تُسجل."
  ].join("\n");
}
