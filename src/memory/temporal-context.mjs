const MAX_TIMELINE_EVENTS = 12;
const EVENT_RULES = [
  { type: "completion", label: "إنجاز", pattern: /(?:انتهيت|خلصت|أكملت|تم\s+(?:العمل|التنفيذ|الإنجاز)|اكتمل|completed|finished|done)/iu },
  { type: "decision", label: "قرار", pattern: /(?:قررت|اعتمدت|اخترت|اتفقنا|القرار|قررنا|decided|decision|chosen)/iu },
  { type: "change", label: "تغيير", pattern: /(?:غيرت|غيّرت|بدلت|استبدلت|أصبح|بقى|بدلا من|تحديث|تغير|changed|replaced|updated|instead of)/iu },
  { type: "blocker", label: "عائق", pattern: /(?:مشكلة|متعطل|تعطل|فشل|خطأ|عائق|blocked|failed|issue|error)/iu },
  { type: "start", label: "بداية", pattern: /(?:بدأت|ابتديت|شرعت|بدأنا|انطلقت|started|began|launched)/iu },
  { type: "plan", label: "خطة", pattern: /(?:سوف|هبدأ|ناوي|مخطط|الخطة|سأقوم|ينبغي|لازم|plan(?:ned)?|will\s+)/iu }
];
const RELATIVE_CUES = [
  { pattern: /(?:امبارح|أمس|yesterday)/iu, label: "اليوم السابق (غير محسوب كتاريخ دقيق)" },
  { pattern: /(?:النهارده|اليوم|today)/iu, label: "اليوم (بحسب سياق الرسالة)" },
  { pattern: /(?:بكره|غدا|غدًا|tomorrow)/iu, label: "اليوم التالي (غير محسوب كتاريخ دقيق)" },
  { pattern: /(?:الأسبوع اللي فات|الأسبوع الماضي|last week)/iu, label: "الأسبوع السابق" },
  { pattern: /(?:الشهر اللي فات|الشهر الماضي|last month)/iu, label: "الشهر السابق" },
  { pattern: /(?:حاليا|دلوقتي|الآن|currently|right now)/iu, label: "حاليًا بحسب نص الذكرى" },
  { pattern: /(?:سابقا|قبل كده|من قبل|formerly|previously|used to)/iu, label: "سابقًا بحسب نص الذكرى" }
];

function parseIsoEventDate(content) {
  const match = String(content || "").match(/\b(20\d{2})-(0[1-9]|1[0-2])-([0-2]\d|3[01])\b/);
  if (!match) return null;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === match[0]
    ? match[0]
    : null;
}

function safeTimestamp(value) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractTemporalCue(content) {
  return RELATIVE_CUES.find(item => item.pattern.test(String(content || "")))?.label || "";
}

function classifyEvent(content) {
  const value = String(content || "");
  return EVENT_RULES.find(rule => rule.pattern.test(value)) || {
    type: "note",
    label: "معلومة"
  };
}

function extractProjectKeys(content, graphNode) {
  const fromGraph = Array.isArray(graphNode?.entities) ? graphNode.entities : [];
  const explicit = [];
  const pattern = /(?:مشروع|منصة|تطبيق|نظام|شركة|مبادرة|هدف|project|platform|app|system|company|goal)\s+([\p{L}A-Za-z0-9][\p{L}A-Za-z0-9._-]{1,40})/giu;
  for (const match of String(content || "").matchAll(pattern)) explicit.push(String(match[1]).toLowerCase());
  return [...new Set([...fromGraph, ...explicit])].slice(0, 8);
}

export function buildTemporalMemoryTimeline(memories, graph, {
  now = Date.now(),
  maxEvents = MAX_TIMELINE_EVENTS,
  selectedIds = null
} = {}) {
  const source = Array.isArray(memories) ? memories : [];
  const nodeMap = new Map((graph?.nodes || []).map(node => [String(node.id), node]));
  const selected = selectedIds ? new Set([...selectedIds].map(String)) : null;
  const events = source
    .filter(memory => memory && memory.id !== undefined && String(memory.content || "").trim())
    .filter(memory => !selected || selected.has(String(memory.id)))
    .map(memory => {
      const content = String(memory.content).slice(0, 500);
      const recordedAt = memory.created_at || null;
      const recordedTimestamp = safeTimestamp(recordedAt);
      const eventDate = parseIsoEventDate(content);
      const event = classifyEvent(content);
      const relativeCue = extractTemporalCue(content);
      const node = nodeMap.get(String(memory.id));
      return {
        id: String(memory.id),
        content,
        category: String(memory.category || "general"),
        eventType: event.type,
        eventLabel: event.label,
        recordedAt,
        recordedTimestamp,
        eventDate,
        timelineTimestamp: eventDate ? Date.parse(eventDate + "T00:00:00.000Z") : recordedTimestamp,
        orderBasis: eventDate ? "explicit_event_date" : recordedTimestamp !== null ? "recorded_at" : "unknown",
        relativeCue,
        projectKeys: extractProjectKeys(content, node),
        temporalConfidence: eventDate ? 0.95 : recordedTimestamp !== null ? 0.65 : 0.25,
        isFutureDated: eventDate ? Date.parse(eventDate + "T00:00:00.000Z") > now : false
      };
    });

  events.sort((a, b) =>
    (a.timelineTimestamp ?? Number.MIN_SAFE_INTEGER) - (b.timelineTimestamp ?? Number.MIN_SAFE_INTEGER) ||
    Number(a.id) - Number(b.id)
  );

  const byProject = {};
  for (const event of events) {
    for (const key of event.projectKeys) {
      if (!byProject[key]) byProject[key] = [];
      byProject[key].push(event.id);
    }
  }

  const transitions = (graph?.edges || [])
    .filter(edge => edge.type === "possible_update" || edge.type === "same_entity")
    .map(edge => {
      const left = events.find(event => event.id === String(edge.source));
      const right = events.find(event => event.id === String(edge.target));
      if (!left || !right) return null;
      const leftTime = left.timelineTimestamp;
      const rightTime = right.timelineTimestamp;
      return {
        earlierId: leftTime !== null && rightTime !== null && leftTime > rightTime ? right.id : left.id,
        laterId: leftTime !== null && rightTime !== null && leftTime > rightTime ? left.id : right.id,
        type: edge.type,
        orderBasis: left.orderBasis === "explicit_event_date" || right.orderBasis === "explicit_event_date" ? "event_date_or_recorded_date" : "recorded_at",
        confidence: Number(edge.confidence) || 0
      };
    }).filter(Boolean);

  return {
    events: events.slice(-Math.max(1, Math.min(30, Number(maxEvents) || MAX_TIMELINE_EVENTS))),
    byProject,
    transitions,
    eventCount: events.length
  };
}

export function formatTemporalMemoryContext(timeline, selectedIds = null, { maxEvents = 6 } = {}) {
  if (!timeline || !Array.isArray(timeline.events) || !timeline.events.length) return "";
  const selected = selectedIds ? new Set([...selectedIds].map(String)) : null;
  const events = timeline.events
    .filter(event => !selected || selected.has(event.id))
    .slice(-Math.max(1, Math.min(10, Number(maxEvents) || 6)));
  if (!events.length) return "";

  const lines = events.map(event => {
    const recorded = event.recordedAt ? String(event.recordedAt).slice(0, 10) : "تاريخ التسجيل غير متاح";
    const orderBasis = event.orderBasis === "explicit_event_date" ? "؛ ترتيب زمني حسب تاريخ حدث صريح" : "";
    const actual = event.eventDate ? `؛ تاريخ الحدث المذكور: ${event.eventDate}` : "";
    const relative = event.relativeCue ? `؛ إشارة زمنية بالنص: ${event.relativeCue}` : "";
    const projects = event.projectKeys.length ? `؛ الكيان/المشروع: ${event.projectKeys.join("، ")}` : "";
    const future = event.isFutureDated ? "؛ تاريخ مستقبلي مذكور، لا تعتبره حدثًا وقع" : "";
    return `- [${event.eventLabel}] ذكرى (${event.id})؛ تاريخ تسجيلها: ${recorded}${actual}${relative}${projects}${future}${orderBasis}: ${event.content}`;
  });

  const transitions = (timeline.transitions || [])
    .filter(item => events.some(event => event.id === item.earlierId || event.id === item.laterId))
    .slice(0, 4)
    .map(item => `- تسلسل محتمل: الذكرى (${item.earlierId}) أقدم تسجيلًا من الذكرى (${item.laterId})؛ العلاقة: ${item.type}، وليست إثباتًا أن الثانية ألغت الأولى.`);

  return "\n\\nالتسلسل الزمني المستنتج من الذكريات (ميّز بين تاريخ التسجيل وتاريخ الحدث):\\n" +
    lines.join("\n") +
    (transitions.length ? "\nعلاقات التغيير المحتملة:\\n" + transitions.join("\n") : "") +
    "\nلا تستنتج أن خطة نُفذت أو أن قرارًا أُلغي لمجرد وجوده في ذكرى أحدث. إذا لم يكن الترتيب أو التاريخ واضحًا، صرّح بذلك واسأل المستخدم عند تأثيره على الإجابة.";
}
