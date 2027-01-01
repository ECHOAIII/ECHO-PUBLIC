const MAX_FILES = 12;
const MAX_DIFF_BYTES = 80 * 1024;
const MAX_CHANGED_LINES = 1200;

function normalizePath(value) {
  return String(value || "").replaceAll("\\", "/").replace(/^\.\//, "");
}

function allowedRepairPath(path) {
  const value = normalizePath(path);
  if (!value || value.startsWith("/") || value.split("/").includes("..")) return false;
  if (/^(?:wrangler|package(?:-lock)?|pnpm-lock|yarn\.lock|\.github\/|dist\/|public\/|index\.html)/i.test(value)) return false;
  if (/(?:^|\/)(?:db|database|migrations?|schema|storage|task-store|entity-lifecycle)(?:\/|\.|$)/i.test(value)) return false;
  if (/\.(?:sql|sqlite|db)$/i.test(value)) return false;
  return /^src\/brain\/[a-z0-9._/-]+\.(?:mjs|js)$/i.test(value) ||
    /^scripts\/test-[a-z0-9._/-]+\.mjs$/i.test(value) ||
    /^tests\/[a-z0-9._/-]+\.mjs$/i.test(value);
}

export function validateSelfRepairPatch({ branch, files = [], diff = "" } = {}) {
  const errors = [];
  if (typeof branch !== "string" || !branch.startsWith("echo-self-repair/")) {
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
