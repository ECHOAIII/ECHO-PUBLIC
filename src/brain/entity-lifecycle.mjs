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


const DURABLE_PREFERENCE_MARKER = /(?:من دلوقتي|دايما|دائما|في كل مرة|كل مرة|always|from now on|going forward)/iu;

function extractStablePreferences(text = "", previous = {}) {
  const source = clean(text, 1200);
  if (!DURABLE_PREFERENCE_MARKER.test(source)) return sanitizePreferences(previous);
  const next = sanitizePreferences(previous);
  if (/(?:بالمصري|باللهجه المصريه|بالعاميه المصريه)/iu.test(source)) next.language = "egyptian_arabic";
  else if (/(?:بالعربي|باللغه العربيه)/iu.test(source)) next.language = "arabic";
  else if (/(?:بالانجليزي|باللغه الانجليزيه|english)/iu.test(source)) next.language = "english";
  if (/(?:اختصر|اختصار|باختصار|مختصر|من غير تفاصيل|brief|concise)/iu.test(source)) next.responseLength = "brief";
  else if (/(?:بالتفصيل|شرح مفصل|بعمق|detailed)/iu.test(source)) next.responseLength = "detailed";
  if (/(?:من الصفر|للمبتدئين|ببساطه|بشكل بسيط|beginner)/iu.test(source)) next.explanationLevel = "beginner";
  else if (/(?:مستوى متقدم|للمتخصصين|advanced)/iu.test(source)) next.explanationLevel = "advanced";
  if (/(?:من غير مقدمات|بدون مقدمات|ادخل في الموضوع|مباشره|directly)/iu.test(source)) next.openingStyle = "direct";
  return sanitizePreferences(next);
}

function sanitizePreferences(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const allowed = {
    language: ["egyptian_arabic", "arabic", "english"],
    responseLength: ["brief", "detailed"],
    explanationLevel: ["beginner", "advanced"],
    openingStyle: ["direct"]
  };
  const result = {};
  for (const [key, values] of Object.entries(allowed)) {
    if (values.includes(source[key])) result[key] = source[key];
  }
  return result;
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
    preferences: extractStablePreferences(event.userText || "", source.preferences),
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
    "تفضيلات التفاعل الدائمة التي طلبها المستخدم صراحةً: " + (Object.keys(sanitizePreferences(state.preferences)).length ? JSON.stringify(sanitizePreferences(state.preferences)) : "لا توجد تفضيلات دائمة مسجلة"),
    "التزم بالتفضيلات الدائمة ما لم يطلب المستخدم خلافها في الرسالة الحالية.",
    "لا تعتبر الهدف منجزاً أو متقدماً إلا إذا سُجل ذلك صراحةً؛ لا تخترع تقدماً أو مواعيد نهائية.",
    "استخدم هذه البيانات للاستمرارية فقط؛ لا تستنتج منها تفاصيل أو تفضيلات لم تُسجل."
  ].join("\n");
}
