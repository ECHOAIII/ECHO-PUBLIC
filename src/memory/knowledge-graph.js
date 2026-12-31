import { cosineSimilarity, tokenizeMemoryText } from "./semantic-retrieval.js";

const NEGATION = new Set(["لا", "ليس", "مش", "مو", "غير", "never", "not", "no", "without"]);
const UPDATE_MARKERS = [
  "الان", "حاليا", "دلوقتي", "اصبح", "بقي", "تغير", "بدلا", "سابقا",
  "currently", "now", "updated", "changed", "used to", "instead"
];
const MAX_NODES = 100;
const MAX_EDGES = 60;
const ENTITY_MARKERS = /(?:مشروع|منصة|تطبيق|نظام|شركة|جامعة|مبادرة|هدف|project|platform|app|system|company|university|goal)\\s+([\\p{L}A-Za-z0-9][\\p{L}A-Za-z0-9._-]{1,40})/giu;
const ENTITY_STOP_WORDS = new Set(["تطوير","بناء","عمل","جديد","قديم","كبير","صغير","خاص","عام","the","new","old","my","our","your","software","development","system"]);

function tokenSet(content) {
  return new Set(tokenizeMemoryText(content));
}

function overlapRatio(left, right) {
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared++;
  return shared / Math.max(1, Math.min(left.size, right.size));
}

function extractNamedEntities(content) {
  const value = String(content || "").normalize("NFKC");
  const entities = new Set();
  for (const match of value.matchAll(ENTITY_MARKERS)) {
    const entity = String(match[1] || "").trim().toLowerCase();
    if (entity.length >= 2 && !ENTITY_STOP_WORDS.has(entity)) entities.add(entity);
  }
  for (const match of value.matchAll(/\\b[A-Z][A-Za-z0-9._-]{1,30}\\b/g)) {
    const entity = String(match[0]).toLowerCase();
    if (!ENTITY_STOP_WORDS.has(entity)) entities.add(entity);
  }
  return [...entities].slice(0, 12);
}

function hasNegation(content) {
  const words = String(content || "").toLowerCase().match(/[\p{L}]+/gu) || [];
  return words.some(word => NEGATION.has(word));
}

function hasUpdateMarker(content) {
  const value = String(content || "").toLowerCase();
  return UPDATE_MARKERS.some(marker => value.includes(marker));
}

function relationFor(left, right, lexical, semantic, sharedEntities = []) {
  const related = sharedEntities.length > 0 || (semantic !== null
    ? semantic >= 0.76 || (semantic >= 0.66 && lexical >= 0.24)
    : lexical >= 0.34);
  if (!related) return null;

  const leftNegated = hasNegation(left.content);
  const rightNegated = hasNegation(right.content);
  if (leftNegated !== rightNegated && lexical >= 0.30) {
    return {
      type: "possible_conflict",
      confidence: Math.min(0.9, 0.55 + lexical * 0.35),
      warning: "احتمال تعارض يحتاج مراجعة المستخدم"
    };
  }

  if (hasUpdateMarker(left.content) || hasUpdateMarker(right.content)) {
    return {
      type: "possible_update",
      confidence: Math.min(0.88, 0.52 + lexical * 0.3),
      warning: "قد تكون إحدى الذكريات تحديثًا للأخرى"
    };
  }

  if (sharedEntities.length) {
    return {
      type: "same_entity",
      confidence: 0.88,
      warning: "يشير النصان إلى كيان مسمى مشترك",
      sharedEntities
    };
  }

  return {
    type: "related",
    confidence: semantic === null ? Math.min(0.8, 0.5 + lexical * 0.4) : Math.min(0.95, semantic),
    warning: ""
  };
}

export function buildMemoryKnowledgeGraph(memories, { maxEdges = MAX_EDGES } = {}) {
  const nodes = (Array.isArray(memories) ? memories : [])
    .filter(item => item && item.id !== undefined && String(item.content || "").trim())
    .slice(0, MAX_NODES)
    .map(item => ({
      id: String(item.id),
      content: String(item.content).slice(0, 500),
      category: String(item.category || "general"),
      created_at: item.created_at || null,
      embedding: item.embedding || null,
      entities: extractNamedEntities(item.content)
    }));

  const edges = [];
  for (let i = 0; i < nodes.length && edges.length < Math.min(MAX_EDGES, Math.max(1, Number(maxEdges) || MAX_EDGES)); i++) {
    for (let j = i + 1; j < nodes.length && edges.length < Math.min(MAX_EDGES, Math.max(1, Number(maxEdges) || MAX_EDGES)); j++) {
      const left = nodes[i];
      const right = nodes[j];
      const lexical = overlapRatio(tokenSet(left.content), tokenSet(right.content));
      const semantic = left.embedding && right.embedding
        ? cosineSimilarity(left.embedding, right.embedding)
        : null;
      const sharedEntities = left.entities.filter(entity => right.entities.includes(entity));
      const relation = relationFor(left, right, lexical, semantic, sharedEntities);
      if (!relation) continue;
      edges.push({
        source: left.id,
        target: right.id,
        type: relation.type,
        confidence: Number(relation.confidence.toFixed(3)),
        warning: relation.warning,
        sharedEntities: relation.sharedEntities || []
      });
    }
  }

  return {
    nodes: nodes.map(({ embedding, ...node }) => node),
    entityIndex: Object.fromEntries([...new Set(nodes.flatMap(node => node.entities))].map(entity => [
      entity,
      nodes.filter(node => node.entities.includes(entity)).map(node => node.id)
    ]).filter(([, ids]) => ids.length > 1)),
    edges,
    possibleConflicts: edges.filter(edge => edge.type === "possible_conflict"),
    possibleUpdates: edges.filter(edge => edge.type === "possible_update")
  };
}

export function formatMemoryGraphContext(graph, selectedMemories, { maxRelations = 6 } = {}) {
  if (!graph || !Array.isArray(graph.edges) || !Array.isArray(selectedMemories) || !selectedMemories.length) return "";
  const selectedIds = new Set(selectedMemories.map(item => String(item.id)));
  const nodeById = new Map((graph.nodes || []).map(node => [node.id, node]));
  const relations = graph.edges
    .filter(edge => selectedIds.has(edge.source) || selectedIds.has(edge.target))
    .slice(0, Math.max(1, Math.min(12, Number(maxRelations) || 6)));
  if (!relations.length) return "";

  const lines = relations.map(edge => {
    const left = nodeById.get(edge.source);
    const right = nodeById.get(edge.target);
    if (!left || !right) return "";
    const label = edge.type === "possible_conflict" ? "احتمال تعارض"
      : edge.type === "possible_update" ? "احتمال تحديث"
      : edge.type === "same_entity" ? "كيان مشترك"
      : "ارتباط موضوعي";
    const entityNote = Array.isArray(edge.sharedEntities) && edge.sharedEntities.length
      ? "؛ الكيان: " + edge.sharedEntities.join("، ")
      : "";
    return `- [${label}${entityNote}] ذكرى (${edge.source}): ${left.content} | ذكرى (${edge.target}): ${right.content}`;
  }).filter(Boolean);

  return lines.length
    ? "\n\nروابط مستنتجة مؤقتًا بين الذكريات (ليست حقائق مؤكدة ولا تغيّر أي ذكرى):\n" + lines.join("\n") +
      "\nإذا ظهر تعارض محتمل، اذكره للمستخدم بصيغة احتمالية واطلب توضيحًا عند الحاجة. لا تستبدل أو تحذف ذكرى تلقائيًا."
    : "";
}
