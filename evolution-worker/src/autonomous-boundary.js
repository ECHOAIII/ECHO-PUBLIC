/**
 * ECHO Evolution autonomous-edit boundary.
 *
 * This module is part of the trusted runtime. Model-generated proposals may
 * target only isolated extension modules. Core runtime, CI, tests, manifests,
 * deployment configuration, secrets, and all database-related paths are
 * never writable by the autonomous editor.
 *
 * Keep this policy outside the model-editable extension directory.
 */
const ALLOWED_PREFIX = "evolution-worker/extensions/";
const ALLOWED_FILE = /^evolution-worker\/extensions\/[a-z0-9][a-z0-9._/-]*\.js$/;
const FORBIDDEN_SEGMENTS = new Set(["node_modules", ".git", "test", "tests", "__tests__"]);

export function isAutonomousEditablePath(path) {
  if (typeof path !== "string" || path.length > 240) return false;
  if (!path.startsWith(ALLOWED_PREFIX) || !ALLOWED_FILE.test(path)) return false;
  if (path.includes("..") || path.includes("\\") || path.includes("//")) return false;

  const segments = path.split("/");
  if (segments.some(segment => FORBIDDEN_SEGMENTS.has(segment))) return false;

  // Explicitly deny sensitive concepts even if a future allowlist is broadened.
  const lower = path.toLowerCase();
  const denied = [
    "database", "db.", "d1", "migration", "schema", "sql",
    "secret", "credential", "token", "auth", "session",
    "security", "policy", "workflow", "wrangler", "package",
    "index.js", "repair.js", "dependency-manager", "dependency-policy"
  ];
  if (denied.some(term => lower.includes(term))) return false;
  return true;
}

export function validateAutonomousEdit({ path, before, after, source }) {
  if (!isAutonomousEditablePath(path)) {
    throw new Error("Target path is outside the isolated extension allowlist.");
  }
  if (typeof source !== "string" || typeof before !== "string" ||
      typeof after !== "string" || !before || !after ||
      before.length > 12000 || after.length > 12000) {
    throw new Error("Invalid or oversized autonomous edit.");
  }
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + 1) !== -1) {
    throw new Error("Edit must match exactly one unique source section.");
  }
  const updated = source.slice(0, first) + after + source.slice(first + before.length);
  if (updated === source || updated.length > 50000) {
    throw new Error("Updated extension is unchanged or exceeds its size limit.");
  }
  return updated;
}
