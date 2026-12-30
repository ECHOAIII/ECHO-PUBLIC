const MAX_CANDIDATES = 3;

function safeTags(value) {
  return [...new Set((Array.isArray(value) ? value : [...(value || [])])
    .filter(tag => typeof tag === "string")
    .map(tag => tag.trim().toLowerCase())
    .filter(Boolean))];
}

/**
 * Rank only models already present in the caller's approved registry.
 * Preferred task-specific candidates receive a strong deterministic boost;
 * registry tags and priority break ties and improve fallback selection.
 */
export function rankCapabilityModels(registry, taskTags, preferredIds = [], limit = MAX_CANDIDATES) {
  const tags = new Set(safeTags(taskTags));
  const preferred = new Map((Array.isArray(preferredIds) ? preferredIds : [])
    .filter(id => typeof id === "string")
    .map((id, index) => [id, index]));
  const cap = Math.max(1, Math.min(MAX_CANDIDATES, Number(limit) || MAX_CANDIDATES));
  const models = Array.isArray(registry) ? registry : [];
  const ranked = models
    .filter(item => item && typeof item.id === "string" && item.id && Array.isArray(item.tags))
    .map(item => {
      const matches = item.tags.filter(tag => tags.has(String(tag).toLowerCase())).length;
      const preferredIndex = preferred.has(item.id) ? preferred.get(item.id) : Infinity;
      const preferredScore = Number.isFinite(preferredIndex) ? 1000 - preferredIndex * 100 : 0;
      const priority = Math.max(0, Math.min(1000, Number(item.priority) || 0));
      return { id: item.id, score: preferredScore + matches * 40 + priority / 100 };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return ranked.slice(0, cap).map(item => item.id);
}
