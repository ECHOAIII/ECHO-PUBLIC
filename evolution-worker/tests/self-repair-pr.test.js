import test from "node:test";
import assert from "node:assert/strict";
import {
  validateSelfRepairDiagnostic,
  validateSelfRepairEdit
} from "../src/self-repair-pr.js";

function diagnostic(overrides = {}) {
  return {
    incidentCode: "APPLICATION_RUNTIME_ERROR",
    category: "application_defect",
    severity: "critical",
    action: "prepare_code_fix_for_ci",
    confidence: 0.82,
    route: "/api/chat",
    databaseChangesAllowed: false,
    codeChangeRequiresTests: true,
    repairProtocol: {
      repository: "ECHOAIII/ECHO-PUBLIC",
      baseBranch: "cloudflare-dashboard-build",
      proposalBranchPrefix: "echo-self-repair/",
      delivery: "draft_pull_request_only",
      allowedPaths: ["src/brain/**/*.mjs"],
      autoMerge: false,
      autoDeploy: false,
      databaseChangesAllowed: false,
      secretChangesAllowed: false
    },
    ...overrides
  };
}

test("accepts only the expected constrained repair protocol", () => {
  assert.equal(validateSelfRepairDiagnostic(diagnostic()).ok, true);
  assert.equal(validateSelfRepairDiagnostic(diagnostic({ databaseChangesAllowed: true })).ok, false);
  assert.equal(validateSelfRepairDiagnostic(diagnostic({
    repairProtocol: { ...diagnostic().repairProtocol, autoMerge: true }
  })).ok, false);
  assert.equal(validateSelfRepairDiagnostic(diagnostic({ severity: "low" })).ok, false);
});

test("accepts a unique minimal edit to the single allowlisted source file", () => {
  const before = "const MAX_ROUTE = 96;";
  const source = "const MAX_ROUTE = 96;\nconst MAX_ERROR = 500;\n";
  const result = validateSelfRepairEdit({
    path: "src/brain/self-improvement-engine.mjs",
    before,
    after: "const MAX_ROUTE = 100;",
    reason: "Raise the bounded route limit to match the accepted route format."
  }, source);
  assert.match(result.updated, /MAX_ROUTE = 100/);
  assert.equal(result.changedLines, 2);
});

test("rejects paths outside the self-improvement engine", () => {
  assert.throws(() => validateSelfRepairEdit({
    path: "worker-cloudflare-editor.js",
    before: "const MAX_ROUTE = 96;",
    after: "const MAX_ROUTE = 100;",
    reason: "A reason."
  }, "const MAX_ROUTE = 96;"));
});

test("rejects external runtime capabilities and dynamic imports", () => {
  const before = "const MAX_ROUTE = 96;";
  for (const after of [
    "const endpoint = await fetch('https://example.com');",
    "const run = eval('1 + 1');",
    "import('node:fs');",
    "const rows = await db.prepare('SELECT 1').all();"
  ]) {
    assert.throws(() => validateSelfRepairEdit({
      path: "src/brain/self-improvement-engine.mjs",
      before,
      after,
      reason: "A reason."
    }, before));
  }
});

test("rejects ambiguous source matches and database mutations", () => {
  const before = "const MAX_ROUTE = 96;";
  assert.throws(() => validateSelfRepairEdit({
    path: "src/brain/self-improvement-engine.mjs",
    before,
    after: "const MAX_ROUTE = 100;",
    reason: "A reason."
  }, before + "\n" + before));
  assert.throws(() => validateSelfRepairEdit({
    path: "src/brain/self-improvement-engine.mjs",
    before,
    after: "await db.prepare('DELETE FROM users').run();",
    reason: "A reason."
  }, before));
});
