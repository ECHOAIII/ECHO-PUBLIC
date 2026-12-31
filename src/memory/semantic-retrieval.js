const DEFAULT_LIMIT = 8;
const MAX_BACKFILL = 5;
const MAX_VECTOR_DIMENSIONS = 2048;

export function normalizeEmbeddingVector(value) {
  if (!Array.isArray(value) || value.length < 64 || value.length > MAX_VECTOR_DIMENSIONS) return null;
  const vector = value.map(Number);
  if (!vector.every(Number.isFinite)) return null;
  const magnitude = Math.sqrt(vector.reduce((sum, item) => sum + item * item, 0));
  return magnitude > 0 ? vector : null;
}

export function extractEmbeddingRows(result) {
  const rows = Array.isArray(result) ? result : result?.data || result?.response;
  if (!Array.isArray(rows)) return [];
  return rows.map(normalizeEmbeddingVector);
}

export function cosineSimilarity(left, right) {
  const a = normalizeEmbeddingVector(left);
  const b = normalizeEmbeddingVector(right);
  if (!a || !b || a.length !== b.length) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return null;
  return Math.max(-1, Math.min(1, dot / Math.sqrt(normA * normB)));
}

const STOP_WORDS = new Set([
  "في", "من", "على", "الى", "إلى", "عن", "مع", "ما", "ماذا", "هل", "هو", "هي",
  "هذا", "هذه", "ذلك", "تلك", "كان", "كانت", "يكون", "يكون", "انا", "أنا", "انت",
  "أنت", "احنا", "نحن", "الذي", "التي", "ثم", "او", "أو", "و", "يا", "ده", "دي",
  "the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "is", "are", "was",
  "were", "what", "which", "who", "how", "with", "my", "your", "it"
]);

export function tokenizeMemoryText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[ة]/g, "ه")
    .match(/[\p{L}\p{N}]{2,}/gu) || []
    .filter(token => !STOP_WORDS.has(token));
}

export function keywordSimilarity(query, content) {
  const queryTokens = [...new Set(tokenizeMemoryText(query))];
  if (!queryTokens.length) return 0;
  const contentTokens = new Set(tokenizeMemoryText(content));
  const matched = queryTokens.filter(token => contentTokens.has(token)).length;
  return matched / queryTokens.length;
}

export function rankMemories(memories, query, queryVector = null, limit = DEFAULT_LIMIT) {
  const ranked = (Array.isArray(memories) ? memories : []).map(memory => {
    const lexical = keywordSimilarity(query, memory.content);
    const semantic = queryVector && memory.embedding
      ? cosineSimilarity(queryVector, memory.embedding)
      : null;
    const semanticScore = semantic === null ? null : Math.max(0, semantic);
    const score = semanticScore === null
      ? lexical
      : semanticScore * 0.82 + lexical * 0.18;
    return { ...memory, relevanceScore: score, semanticScore, lexicalScore: lexical };
  });
  ranked.sort((a, b) => b.relevanceScore - a.relevanceScore || Number(b.id || 0) - Number(a.id || 0));
  const threshold = queryVector ? 0.16 : 0.08;
  return ranked.filter(item => item.relevanceScore >= threshold).slice(0, Math.max(1, Math.min(20, Number(limit) || DEFAULT_LIMIT)));
}

export async function retrieveRelevantMemories({
  query,
  memories,
  embed,
  persistEmbedding,
  limit = DEFAULT_LIMIT,
  backfillLimit = MAX_BACKFILL
} = {}) {
  const source = Array.isArray(memories) ? memories.slice(0, 100) : [];
  if (!source.length) return { memories: [], method: "keyword", embedded: 0 };

  let queryVector = null;
  let embedded = 0;
  const missing = source.filter(item => !normalizeEmbeddingVector(item.embedding)).slice(0, Math.max(0, Math.min(MAX_BACKFILL, Number(backfillLimit) || 0)));
  if (typeof embed === "function" && String(query || "").trim().length >= 2) {
    try {
      const texts = [String(query).slice(0, 2000), ...missing.map(item => String(item.content || "").slice(0, 1500))];
      const rows = extractEmbeddingRows(await embed(texts));
      queryVector = rows[0] || null;
      const persistenceTasks = [];
      for (let index = 0; index < missing.length; index++) {
        const vector = rows[index + 1];
        if (!vector) continue;
        missing[index].embedding = vector;
        embedded++;
        if (typeof persistEmbedding === "function") {
          persistenceTasks.push(Promise.resolve().then(() => persistEmbedding(missing[index], vector)));
        }
      }
      // Backfill writes are independent. Run them concurrently instead of
      // adding one database round-trip after another to the response path.
      if (persistenceTasks.length) await Promise.allSettled(persistenceTasks);
    } catch {
      queryVector = null;
    }
  }

  const ranked = rankMemories(source, query, queryVector, limit);
  // Keep a wider, still relevance-ranked set for relationship discovery.
  // The assistant receives only the smaller selected memory set as direct facts.
  const graphMemories = rankMemories(source, query, queryVector, 40);
  return {
    memories: ranked,
    graphMemories,
    method: queryVector ? "hybrid" : "keyword",
    embedded
  };
}
