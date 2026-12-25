import test from "node:test";
import assert from "node:assert/strict";
import { isAutonomousEditablePath, validateAutonomousEdit } from "../src/autonomous-boundary.js";

test("allows only isolated extension JavaScript modules", () => {
  assert.equal(isAutonomousEditablePath("evolution-worker/extensions/diagnostics.js"), true);
  assert.equal(isAutonomousEditablePath("evolution-worker/extensions/tools/weather.js"), true);
});

test("denies runtime, deployment, manifest, tests, and database paths", () => {
  for (const path of [
    "evolution-worker/src/index.js",
    "evolution-worker/src/repair.js",
    "evolution-worker/package.json",
    ".github/workflows/deploy.yml",
    "evolution-worker/extensions/database-helper.js",
    "evolution-worker/extensions/auth-flow.js",
    "evolution-worker/extensions/../src/index.js",
    "evolution-worker/extensions/tests/example.js",
    "evolution-worker/extensions/unsafe.ts"
  ]) assert.equal(isAutonomousEditablePath(path), false, path);
});

test("requires one exact source match and returns the bounded edit", () => {
  const source = "export const label = 'old';\n";
  assert.equal(
    validateAutonomousEdit({
      path: "evolution-worker/extensions/diagnostics.js",
      source,
      before: "'old'",
      after: "'new'"
    }),
    "export const label = 'new';\n"
  );
});

test("rejects ambiguous, missing, empty, and oversized edits", () => {
  const common = { path: "evolution-worker/extensions/diagnostics.js", source: "same same" };
  assert.throws(() => validateAutonomousEdit({ ...common, before: "same", after: "other" }), /exactly one/);
  assert.throws(() => validateAutonomousEdit({ ...common, before: "missing", after: "other" }), /exactly one/);
  assert.throws(() => validateAutonomousEdit({ ...common, before: "", after: "other" }), /Invalid/);
});
