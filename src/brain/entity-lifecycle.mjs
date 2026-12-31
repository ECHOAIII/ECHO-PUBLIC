// ECHO persistent lifecycle state. Stores operational metadata only; never message contents.
export const ENTITY_LIFECYCLE_VERSION = "1.0.0";
const MAX_INTENTS = 12;
const MAX_TASKS = 12;
const MAX_GOALS = 8;
const MAX_GOAL_TITLE = 140;

function goalId(title) {
  let hash = 2166136261;
  for (const char of clean(title, MAX_GOAL_TITLE).toLowerCase()) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return "goal-" + (hash >>> 0).toString(36);
}

export function extractGoalEvent(value = "") {
  const text = clean(value, 500);
  let match = text.match(/(?:هدفي(?:\s+طويل\s+المدى)?|هدف\s+طويل\s+المدى|عايز\s+أتابع\s+هدف|أريد\s+متابعة\s+هدف)\s*[:：-]?\s*(.{5,140})/i);
  if (match) return { action: "create", title: clean(match[1], MAX_GOAL_TITLE) };
  match = text.match(/(?:أنهيت|أكملت|اكتمل)\s+(?:الهدف|هدف)\s*[:：-]?\s*(.{3,140})/i);
  if (match) return { action: "complete", title: clean(match[1], MAX_GOAL_TITLE) };
  match = text.match(/(?:أوقف|علّق|علق)\s+(?:الهدف|هدف)\s*[:：-]?\s*(.{3,140})/i);
  if (match) return { action: "pause", title: clean(match[1], MAX_GOAL_TITLE) };
  match = text.match(/(?:استأنف|استكمل)\s+(?:الهدف|هدف)\s*[:：-]?\s*(.{3,140})/i);
  if (match) return { action: "resume", title: clean(match[1], MAX_GOAL_TITLE) };
  return null;
}

function applyGoalEvent(goals, event) {
  if (!event || !["create","complete","pause","resume"].includes(event.action)) return goals;
  const title = clean(event.title, MAX_GOAL_TITLE);
  if (title.length < 3) return goals;
  const id = goalId(title);
  const list = Array.isArray(goals) ? goals.map(goal => ({
    id: clean(goal?.id,64), title: clean(goal?.title,MAX_GOAL_TITLE),
    status: ["active","paused","completed"].includes(goal?.status) ? goal.status : "active",
    createdAt: clean(goal?.createdAt,40), updatedAt: clean(goal?.updatedAt,40)
  })).filter(goal=>goal.id && goal.title) : [];
  const index = list.findIndex(goal=>goal.id===id);
  if (event.action==="create") {
    if (index>=0) return list;
    list.push({id,title,status:"active",createdAt:clean(event.at || new Date().toISOString(),40),updatedAt:clean(event.at || new Date().toISOString(),40)});
    return list.slice(-MAX_GOALS);
  }
  if (index<0) return list;
  const status = event.action==="complete" ? "completed" : event.action==="pause" ? "paused" : "active";
  list[index] = {...list[index],status,updatedAt:clean(event.at || new Date().toISOString(),40)};
  return list;
}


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
    goals: (applyGoalEvent(source.goals, event.goalEvent) || []).slice(-MAX_GOALS),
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
    "الأهداف طويلة المدى المسجلة: " + (Array.isArray(state.goals) && state.goals.length ? state.goals.map(goal => clean(goal.title,MAX_GOAL_TITLE) + " [" + clean(goal.status,16) + "]").join("؛ ") : "لا توجد أهداف مسجلة"),
    "لا تعتبر الهدف منجزاً أو متقدماً إلا إذا سُجل ذلك صراحةً؛ لا تخترع تقدماً أو مواعيد نهائية.",
    "استخدم هذه البيانات للاستمرارية فقط؛ لا تستنتج منها تفاصيل أو تفضيلات لم تُسجل."
  ].join("\n");
}
