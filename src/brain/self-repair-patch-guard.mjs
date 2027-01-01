const MAX_FILES = 1;
const MAX_DIFF_BYTES = 80 * 1024;
const MAX_CHANGED_LINES = 1200;

function normalizePath(value) {
  return String(value || "").replaceAll("\\", "/").replace(/^\.\//, "");
}

const SAFE_BRAIN_REPAIR_PATHS = new Set([
  "src/brain/academic-hybrid.js",
  "src/brain/adaptive-hybrid-stack.js",
  "src/brain/agent-orchestrator.js",
  "src/brain/assistant-output-quality.mjs",
  "src/brain/calculator.js",
  "src/brain/capability-router.js",
  "src/brain/conversation-context-hybrid.js",
  "src/brain/dialogue-flow-hybrid.js",
  "src/brain/domain-hybrid-system.js",
  "src/brain/egyptian-correction-eighty.js",
  "src/brain/egyptian-fifty-hybrids.js",
  "src/brain/evidence-trust.js",
  "src/brain/five-response-hybrids.js",
  "src/brain/human-hybrid.js",
  "src/brain/hybrid-entity.mjs",
  "src/brain/islamic-fifty-hybrids.js",
  "src/brain/message-understanding.mjs",
  "src/brain/multilingual-proofreading-fifty.js",
  "src/brain/natural-phrasing-hybrid.js",
  "src/brain/orchestrator.js",
  "src/brain/output-language-integrity.js",
  "src/brain/personality.js",
  "src/brain/response-editing-hybrid.js",
  "src/brain/response-policy.js",
  "src/brain/tone-pragmatics-hybrid.js",
  "src/brain/universal-model-protocol.mjs"
]);

function allowedRepairPath(path) {
  const value = normalizePath(path);
  if (!value || value.startsWith("/") || value.split("/").includes("..")) return false;
  return SAFE_BRAIN_REPAIR_PATHS.has(value);
}

export function validateSelfRepairPatch({ branch, files = [], diff = "" } = {}) {
  const errors = [];
  if (typeof branch !== "string" || !branch.startsWith("echo-self-repair/") && !branch.startsWith("echo-repair-candidate/")) {
    errors.push("repair_branch_prefix_required");
  }
  const normalized = [...new Set(files.map(normalizePath))];
  if (!normalized.length) errors.push("empty_patch");
  if (normalized.length > MAX_FILES) errors.push("too_many_files");
  for (const path of normalized) if (!allowedRepairPath(path)) errors.push("forbidden_path:" + path.slice(0,120));
  const patch = String(diff || "");
  if (new TextEncoder().encode(patch).length > MAX_DIFF_BYTES) errors.push("patch_too_large");
  const changedLines = patch.split("\n").filter(line =>
    (line.startsWith("+") && !line.startsWith("+++")) ||
    (line.startsWith("-") && !line.startsWith("---"))
  ).length;
  if (changedLines > MAX_CHANGED_LINES) errors.push("too_many_changed_lines");
  const dangerous = [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
    /(?:api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["'][^"']{12,}/i,
    /\b(?:DROP|TRUNCATE)\s+(?:TABLE|DATABASE)\b/i,
    /\bALTER\s+TABLE\b/i,
    /\bCREATE\s+TABLE\b/i,
    /\b(?:INSERT\s+INTO|DELETE\s+FROM)\b/i,
    /\.\s*(?:run|exec|batch)\s*\(/i
  ];
  if (dangerous.some(pattern => pattern.test(patch))) errors.push("database_or_secret_mutation_detected");
  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    files: normalized.length,
    changedLines,
    limits: { maxFiles: MAX_FILES, maxDiffBytes: MAX_DIFF_BYTES, maxChangedLines: MAX_CHANGED_LINES },
    databaseChangesAllowed: false,
    autoMergeAfterRequiredChecksAllowed: true,
    productionDeployAfterMergeAllowed: true
  };
}
