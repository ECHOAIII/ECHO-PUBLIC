const MAX_DECISIONS = 16;

const DECISION_PATTERNS = {
  explicitDecision: /(?:قررت|قررنا|اعتمدت|اعتمدنا|اخترت|اخترنا|اتفقنا على|القرار النهائي|أثبت على|استقر رأيي على|decided to|we decided|selected|approved)/iu,
  proposal: /(?:أقترح|ممكن نختار|نفكر في|قد نستخدم|الخيار المقترح|اقتراح|consider|propose|might use|could choose)/iu,
  rejection: /(?:رفضت|رفضنا|استبعدت|استبعدنا|مش هنستخدم|لن نستخدم|لا نريد استخدام|تم رفض|rejected|ruled out|will not use|won't use)/iu,
  explicitSupersession: /(?:غيرت قراري|غيّرت قراري|تراجعت عن قراري|ألغيت القرار السابق|استبدلت القرار السابق|بدلا من القرار السابق|بدل القرار السابق|القرار الجديد يلغي القديم|غيرنا القرار السابق|reversed my decision|changed the previous decision|replaced the previous decision|supersedes the old decision)/iu,
  pause: /(?:علقت القرار|أجلت القرار|تأجيل القرار|وقفنا القرار مؤقتا|قرار مؤجل|put the decision on hold|deferred the decision)/iu,
  reason: /(?:لأن|بسبب|علشان|عشان|والسبب|حتى|لكي|because|since|due to|so that)\s+(.{4,180})/iu,
  alternatives: /(?:بدائل|البديل|بدلا من|بدل|الخيار الآخر|خيارات أخرى|alternatives|instead of|option)\s*[:：]?\s*(.{3,160})/iu
};

function clean(value, max = 180) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function getProjectKeys(memory, graphNode) {
  const entities = Array.isArray(graphNode?.entities) ? graphNode.entities : [];
  const matches = [...String(memory.content || "").matchAll(
    /(?:مشروع|منصة|تطبيق|نظام|شركة|مبادرة|هدف|project|platform|app|system|company|goal)\s+([\p{L}A-Za-z0-9][\p{L}A-Za-z0-9._-]{1,40})/giu
  )].map(match => String(match[1]).toLowerCase());
  return [...new Set([...entities, ...matches])].slice(0, 8);
}

function classifyDecision(content) {
  const value = String(content || "");
  if (DECISION_PATTERNS.explicitSupersession.test(value)) return "superseded_explicitly";
  if (DECISION_PATTERNS.rejection.test(value)) return "rejected";
  if (DECISION_PATTERNS.pause.test(value)) return "paused";
  if (DECISION_PATTERNS.explicitDecision.test(value)) return "confirmed";
  if (DECISION_PATTERNS.proposal.test(value)) return "proposed";
  return null;
}

function statusLabel(status) {
  return ({
    confirmed: "قرار مؤكد بالنص",
    proposed: "اقتراح غير معتمد",
    rejected: "بديل مرفوض بالنص",
    paused: "قرار مؤجل بالنص",
    superseded_explicitly: "تغيير صريح للقرار"
  })[status] || "حالة غير محددة";
}

export function buildDecisionEvolution(memories, graph, { selectedIds = null, maxDecisions = MAX_DECISIONS } = {}) {
  const source = Array.isArray(memories) ? memories : [];
  const selected = selectedIds ? new Set([...selectedIds].map(String)) : null;
  if (selected && Array.isArray(graph?.edges)) {
    for (const edge of graph.edges) {
      if (selected.has(String(edge.source)) || selected.has(String(edge.target))) {
        selected.add(String(edge.source));
        selected.add(String(edge.target));
      }
    }
  }
  const nodeMap = new Map((graph?.nodes || []).map(node => [String(node.id), node]));
  const decisions = source.map(memory => {
    if (!memory || memory.id === undefined) return null;
    const content = clean(memory.content, 500);
    const status = classifyDecision(content);
    if (!status) return null;
    const reason = content.match(DECISION_PATTERNS.reason)?.[1] || "";
    const alternatives = content.match(DECISION_PATTERNS.alternatives)?.[1] || "";
    return {
      id: String(memory.id),
      content,
      status,
      statusLabel: statusLabel(status),
      reason: clean(reason),
      alternatives: clean(alternatives),
      projectKeys: getProjectKeys(memory, nodeMap.get(String(memory.id))),
      recordedAt: memory.created_at || null
    };
  }).filter(item => item && (!selected || selected.has(item.id)));

  decisions.sort((a, b) => {
    const left = Date.parse(a.recordedAt || "");
    const right = Date.parse(b.recordedAt || "");
    return (Number.isFinite(left) ? left : Number.MIN_SAFE_INTEGER) -
      (Number.isFinite(right) ? right : Number.MIN_SAFE_INTEGER);
  });

  const supersessions = [];
  for (let index = 0; index < decisions.length; index++) {
    const decision = decisions[index];
    if (decision.status !== "superseded_explicitly") continue;
    // Only link to a decision that predates this explicit change.
    const prior = decisions.slice(0, index).reverse().find(candidate =>
      candidate.status === "confirmed" &&
      (!decision.projectKeys.length || !candidate.projectKeys.length ||
        decision.projectKeys.some(key => candidate.projectKeys.includes(key)))
    );
    if (prior) supersessions.push({ previousDecisionId: prior.id, changingDecisionId: decision.id, basis: "explicit_user_wording" });
  }

  return {
    decisions: decisions.slice(-Math.max(1, Math.min(30, Number(maxDecisions) || MAX_DECISIONS))),
    supersessions,
    count: decisions.length
  };
}

export function formatDecisionEvolutionContext(evolution, { maxDecisions = 8 } = {}) {
  if (!evolution || !Array.isArray(evolution.decisions) || !evolution.decisions.length) return "";
  const decisions = evolution.decisions.slice(-Math.max(1, Math.min(12, Number(maxDecisions) || 8)));
  const lines = decisions.map(decision => {
    const project = decision.projectKeys.length ? "؛ المشروع/الكيان: " + decision.projectKeys.join("، ") : "";
    const reason = decision.reason ? "؛ السبب المذكور: " + decision.reason : "";
    const alternatives = decision.alternatives ? "؛ البدائل المذكورة: " + decision.alternatives : "";
    const date = decision.recordedAt ? "؛ تاريخ التسجيل: " + String(decision.recordedAt).slice(0, 10) : "";
    return "- [" + decision.statusLabel + "] ذكرى (" + decision.id + ")" + date + project + reason + alternatives + ": " + decision.content;
  });
  const changes = evolution.supersessions.map(item =>
    "- استبدال صريح: القرار (" + item.previousDecisionId + ") تغيّر صراحةً في الذكرى (" + item.changingDecisionId + ")."
  );
  return [
    "سجل تطور القرارات المستخرج من نصوص الذكريات:",
    ...lines,
    ...changes,
    "قواعد التعامل: لا تعتبر القرار مؤكدًا إلا إذا كان النص صريحًا. لا تعتبر الاقتراح قرارًا. لا تعتبر القرار القديم ملغيًا لمجرد وجود قرار أحدث؛ الاستبدال لا يُسجل إلا بعبارة صريحة. لا تخترع أسبابًا أو بدائل غير مذكورة. إذا كانت الحالة غامضة، قل إنها غير محددة."
  ].join("\n");
}
