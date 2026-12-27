const NEGATION = /(?:^|\s)(?:مش|موش|ليس|لا|لم|لن|غير|مبقاش)(?:\s|$)|(?:^|\s)ما\s+عدتش(?:\s|$)|\b(?:never|not|no longer|isn't|aren't|don't|doesn't|didn't)\b/i;
const UPDATE = /(?:دلوقتي|حاليًا|حاليا|الآن|اصبح|أصبح|اتغير|تغير|بدل|بدلاً|بدلا|منذ|انتقلت|currently|now|updated|changed|instead|no longer)/i;

function normalized(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[ة]/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function tokens(value) {
  return new Set(normalized(value).split(" ").filter(token => token.length > 1));
}

function overlapScore(left, right) {
  const a = tokens(left);
  const b = tokens(right);
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Finds one conservative relationship for a newly extracted memory.
 * It never edits or confirms the existing record.
 */
export function analyzeMemoryCandidate(candidate, existingMemories = []) {
  const content = normalized(candidate?.content);
  if (!content) return { type: "new", relatedMemoryId: null, score: 0 };

  let best = null;
  for (const memory of Array.isArray(existingMemories) ? existingMemories.slice(0, 100) : []) {
    if (!memory?.content || memory.status === "archived" || memory.status === "outdated") continue;
    const previous = normalized(memory.content);
    const score = overlapScore(content, previous);
    if (previous === content || score >= 0.92) {
      if (!best || score > best.score) best = { type: "duplicate", relatedMemoryId: memory.id, score };
      continue;
    }
    if (score < 0.30) continue;

    const oppositePolarity = NEGATION.test(content) !== NEGATION.test(previous);
    const type = oppositePolarity && score >= 0.30
      ? "possible_conflict"
      : UPDATE.test(content) && score >= 0.30
        ? "possible_update"
        : score >= 0.42
          ? "related"
          : null;
    if (type && (!best || score > best.score || (best.type === "related" && type !== "related"))) {
      best = { type, relatedMemoryId: memory.id, score };
    }
  }

  return best || { type: "new", relatedMemoryId: null, score: 0 };
}
