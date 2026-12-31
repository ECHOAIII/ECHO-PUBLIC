const MAX_CAUSAL_CLAIMS = 12;
const STOP = new Set(["في","من","على","إلى","الى","عن","أن","إن","كان","كانت","هذا","هذه","ذلك","دي","ده","هو","هي","مع","بعد","قبل","the","and","for","from","with","that","this","because","due","which","when","then","was","were","are","is","to","of","in","on"]);

const CAUSE_PATTERNS = [
  { kind: "because", regex: /\\b(?:because|since|due to)\\s+([^.!?؛،]{4,180})/iu },
  { kind: "because", regex: /(?:لأن|لان|بسبب|علشان|عشان|نتيجة\\s+لـ?|نتيجةً\\s+لـ?)\\s*([^.!?؛،]{4,180})/iu },
  { kind: "led_to", regex: /(?:أدى\\s+إلى|ادت\\s+إلى|تسبب\\s+في|نتج\\s+عنه|ترتب\\s+عليه|resulted\\s+in|led\\s+to|caused)\\s+([^.!?؛،]{4,180})/iu }
];

function clean(value, max = 180) {
  return String(value || "").replace(/\\s+/g, " ").trim().slice(0, max);
}

function tokens(value) {
  return new Set((String(value || "").toLowerCase().match(/[\\p{L}\\p{N}]{2,}/gu) || [])
    .filter(token => !STOP.has(token)));
}

function overlap(left, right) {
  const a = tokens(left), b = tokens(right);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return shared / Math.max(1, Math.min(a.size, b.size));
}

function projectKeys(memory, node) {
  const graphEntities = Array.isArray(node?.entities) ? node.entities : [];
  const explicit = [...String(memory.content || "").matchAll(
    /(?:مشروع|منصة|تطبيق|نظام|شركة|مبادرة|هدف|project|platform|app|system|company|goal)\\s+([\\p{L}A-Za-z0-9][\\p{L}A-Za-z0-9._-]{1,40})/giu
  )].map(match => String(match[1]).toLowerCase());
  return [...new Set([...graphEntities, ...explicit])].slice(0, 8);
}

function extractClaim(memory) {
  const content = String(memory.content || "").slice(0, 600);
  const ledTo = content.match(/(?:أدى|ادت|أدّى)\\s+([^.!?؛،]{2,100})\\s+إلى\\s+([^.!?؛،]{4,180})/iu);
  if (ledTo) return {
    kind: "explicit_causal_statement",
    cause: clean(ledTo[1]),
    effect: clean(ledTo[2]),
    evidence: "أدى ... إلى"
  };
  for (const rule of CAUSE_PATTERNS) {
    const match = content.match(rule.regex);
    if (!match) continue;
    const markerIndex = match.index ?? -1;
    const markerText = match[0].slice(0, Math.max(0, match[0].length - match[1].length));
    const cause = clean(match[1]);
    const effect = clean(content.slice(0, markerIndex >= 0 ? markerIndex : 0));
    if (rule.kind === "led_to") {
      const causeText = clean(content.slice(0, markerIndex));
      return { kind: "explicit_causal_statement", cause: causeText, effect: cause, evidence: markerText };
    }
    if (effect.length < 4 || cause.length < 4) continue;
    return { kind: "explicit_causal_statement", cause, effect, evidence: markerText };
  }
  return null;
}

export function buildCausalMemoryGraph(memories, graph, {
  selectedIds = null,
  maxClaims = MAX_CAUSAL_CLAIMS,
  minLinkOverlap = 0.24
} = {}) {
  const source = Array.isArray(memories) ? memories : [];
  const selected = selectedIds ? new Set([...selectedIds].map(String)) : null;
  const nodeMap = new Map((graph?.nodes || []).map(node => [String(node.id), node]));
  const valid = source.filter(memory => memory && memory.id !== undefined && String(memory.content || "").trim());
  const claims = [];
  for (const memory of valid) {
    const id = String(memory.id);
    if (selected && !selected.has(id)) continue;
    const claim = extractClaim(memory);
    if (!claim) continue;
    claims.push({
      id,
      ...claim,
      projectKeys: projectKeys(memory, nodeMap.get(id)),
      recordedAt: memory.created_at || null,
      confidence: 0.9,
      confidenceBasis: "صياغة سببية صريحة داخل نص الذكرى"
    });
  }

  const links = [];
  for (const claim of claims) {
    const candidates = valid.filter(memory => String(memory.id) !== claim.id &&
      (!selected || selected.has(String(memory.id))));
    const ranked = candidates.map(memory => {
      const keys = projectKeys(memory, nodeMap.get(String(memory.id)));
      const sameProject = claim.projectKeys.length && keys.some(key => claim.projectKeys.includes(key));
      const score = overlap(memory.content, claim.cause);
      return { memory, score, sameProject: Boolean(sameProject) };
    }).filter(item => item.score >= minLinkOverlap && (item.sameProject || !claim.projectKeys.length))
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
    for (const item of ranked) {
      links.push({
        causeMemoryId: String(item.memory.id),
        claimMemoryId: claim.id,
        relation: "cause_supported_by_related_memory",
        confidence: Number(Math.min(0.82, 0.5 + item.score * 0.32).toFixed(3)),
        basis: "تشابه نصي مع السبب المصرح به" + (item.sameProject ? " واشتراك الكيان" : ""),
        isInference: true
      });
    }
  }

  claims.sort((a, b) => {
    const left = Date.parse(a.recordedAt || "");
    const right = Date.parse(b.recordedAt || "");
    return (Number.isFinite(left) ? left : Number.MIN_SAFE_INTEGER) -
      (Number.isFinite(right) ? right : Number.MIN_SAFE_INTEGER);
  });

  return {
    claims: claims.slice(-Math.max(1, Math.min(24, Number(maxClaims) || MAX_CAUSAL_CLAIMS))),
    links: links.slice(-48),
    claimCount: claims.length,
    linkCount: links.length
  };
}

export function formatCausalMemoryContext(result, { maxClaims = 6 } = {}) {
  if (!result || !Array.isArray(result.claims) || !result.claims.length) return "";
  const claims = result.claims.slice(-Math.max(1, Math.min(10, Number(maxClaims) || 6)));
  const lines = claims.map(claim =>
    "- [سبب ونتيجة مذكوران صراحةً] الذكرى (" + claim.id + "): السبب: " + claim.cause +
    "؛ الأثر/النتيجة: " + claim.effect + "؛ الدليل النصي: " + claim.evidence
  );
  const visible = new Set(claims.map(claim => claim.id));
  const links = (result.links || []).filter(link => visible.has(link.claimMemoryId)).slice(0, 8).map(link =>
    "- [ارتباط داعم مستنتج وليس إثباتًا سببيًا] الذكرى (" + link.causeMemoryId + ") ترتبط بسبب الذكرى (" +
    link.claimMemoryId + ")؛ أساس الربط: " + link.basis + "؛ الثقة: " + link.confidence
  );
  return [
    "الذاكرة السببية: ميّز بين السبب والنتيجة اللذين صرّح بهما النص وبين الروابط المستنتجة بين ذكريات مختلفة:",
    ...lines,
    ...links,
    "قواعد صارمة: لا تستنتج السببية من الترتيب الزمني وحده. السبب والنتيجة في السطر الصريح منقولان من صياغة الذكرى، لكنهما يظلان ادعاءً منسوبًا إلى النص لا حقيقة خارجية مثبتة. الروابط بين ذكريات مختلفة احتمالية وليست إثباتًا. لا تخترع أسبابًا أو نتائج أو درجات يقين."
  ].join("\\n");
}
