const DAY_MS = 24 * 60 * 60 * 1000;
const REVIEW_AFTER_DAYS = 180;
const MAX_REVIEW_ITEMS = 8;

function safeDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

export function assessMemoryLifecycle(memories, graph, now = Date.now()) {
  const conflictIds = new Set();
  const updateIds = new Set();
  for (const edge of graph?.edges || []) {
    if (edge.type === "possible_conflict") {
      conflictIds.add(String(edge.source));
      conflictIds.add(String(edge.target));
    } else if (edge.type === "possible_update") {
      updateIds.add(String(edge.source));
      updateIds.add(String(edge.target));
    }
  }

  return (Array.isArray(memories) ? memories : []).map(memory => {
    const created = safeDate(memory.created_at);
    const confirmed = safeDate(memory.last_confirmed_at);
    const validUntil = safeDate(memory.valid_until);
    const ageDays = created ? Math.max(0, Math.floor((now - created.getTime()) / DAY_MS)) : null;
    const confirmationAgeDays = confirmed ? Math.max(0, Math.floor((now - confirmed.getTime()) / DAY_MS)) : ageDays;
    const persistedStatus = ["active", "pending_review", "outdated", "conflicted", "archived"].includes(memory.status)
      ? memory.status
      : "active";

    let reviewState = "current";
    let reason = "لا توجد إشارة كافية لاعتبار المعلومة قديمة.";
    if (persistedStatus === "pending_review") {
      reviewState = "needs_confirmation";
      reason = "اقتراح جديد مستخرج من المحادثة وينتظر موافقتك قبل استخدامه كذاكرة.";
    } else if (persistedStatus === "archived" || persistedStatus === "outdated") {
      reviewState = "not_current";
      reason = persistedStatus === "archived" ? "مؤرشفة سابقًا." : "معلّمة كقديمة بعد مراجعة سابقة.";
    } else if (persistedStatus === "conflicted" || conflictIds.has(String(memory.id))) {
      reviewState = "needs_confirmation";
      reason = "يوجد تعارض محتمل؛ لا تعتمد على هذه المعلومة وحدها.";
    } else if (validUntil && validUntil.getTime() < now) {
      reviewState = "needs_confirmation";
      reason = "تجاوزت المعلومة تاريخ صلاحيتها.";
    } else if (updateIds.has(String(memory.id))) {
      reviewState = "needs_confirmation";
      reason = "توجد إشارة إلى تحديث محتمل.";
    } else if (confirmationAgeDays !== null && confirmationAgeDays >= REVIEW_AFTER_DAYS) {
      reviewState = "review_recommended";
      reason = "لم تُراجع المعلومة منذ مدة طويلة.";
    }

    return {
      id: String(memory.id),
      category: String(memory.category || "general"),
      status: persistedStatus,
      reviewState,
      reason,
      ageDays,
      confirmationAgeDays,
      confidence: clamp(memory.confidence, 0, 1, 0.65),
      importance: clamp(memory.importance, 0, 1, 0.5),
      sourceType: String(memory.sourceType || "legacy_unknown"),
      sourceRecordedAt: memory.sourceRecordedAt || memory.created_at || null,
      lastConfirmedAt: memory.last_confirmed_at || null,
      validUntil: memory.valid_until || null
    };
  });
}

export function selectMemoryReviewCandidates(assessments, limit = MAX_REVIEW_ITEMS) {
  const priority = { needs_confirmation: 0, review_recommended: 1, current: 2, not_current: 3 };
  return (Array.isArray(assessments) ? assessments : [])
    .filter(item => item.reviewState === "needs_confirmation" || item.reviewState === "review_recommended")
    .sort((a, b) =>
      priority[a.reviewState] - priority[b.reviewState] ||
      b.importance - a.importance ||
      (b.ageDays || 0) - (a.ageDays || 0)
    )
    .slice(0, Math.max(1, Math.min(MAX_REVIEW_ITEMS, Number(limit) || MAX_REVIEW_ITEMS)));
}

export function formatMemoryLifecycleContext(assessments, selectedMemories, limit = 5) {
  if (!Array.isArray(assessments) || !Array.isArray(selectedMemories) || !selectedMemories.length) return "";
  const selectedIds = new Set(selectedMemories.map(item => String(item.id)));
  const selected = assessments
    .filter(item => selectedIds.has(item.id) && item.reviewState !== "current")
    .slice(0, Math.max(1, Math.min(8, Number(limit) || 5)));
  if (!selected.length) return "";

  return "\n\nمراجعة صلاحية الذكريات (تقديرات وليست تغييرات مؤكدة):\n" +
    selected.map(item =>
      `- الذكرى (${item.id}): ${item.reviewState === "needs_confirmation" ? "تحتاج تأكيدًا" : item.reviewState === "review_recommended" ? "يُستحسن مراجعتها" : "ليست حالية"}؛ ${item.reason} لا تعدّلها أو تتجاهلها تلقائيًا.`
    ).join("\n") +
    "\nإذا كان تأثير المعلومة مهمًا والإشارة غير محسومة، اسأل المستخدم قبل اعتماد تحديثها.";
}

export function buildMemoryProvenance(category, now = new Date().toISOString()) {
  const safeCategory = String(category || "general").slice(0, 40);
  return {
    sourceType: "user_message",
    captureMethod: "model_extracted_candidate",
    category: safeCategory,
    recordedAt: String(now).slice(0, 40),
    reviewRequired: true
  };
}
