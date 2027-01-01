import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  validateSelfRepairDiagnostic,
  validateSelfRepairEdit,
  selectBestRepairCandidate,
  selectRepairTarget,
  createSelfRepairPullRequest,
  getSelfRepairPullRequestStatus
} from "../src/self-repair-pr.js";


function createRepairLeaseBinding() {
  const leases = new Map();
  return {
    idFromName(name) { return name; },
    get(name) {
      return {
        async fetch(url, init = {}) {
          const body = init.body ? JSON.parse(init.body) : {};
          if (url.endsWith("/acquire")) {
            const now = Date.now();
            const current = leases.get(name);
            if (current && current.expiresAt > now) {
              return new Response(JSON.stringify({
                acquired: false, retryAfterMs: current.expiresAt - now
              }), { status: 200 });
            }
            const token = "lease-" + Math.random().toString(16).slice(2);
            leases.set(name, { token, expiresAt: now + Math.min(600000, Math.max(1000, body.leaseMs || 600000)) });
            return new Response(JSON.stringify({ acquired: true, token }), { status: 200 });
          }
          if (url.endsWith("/release")) {
            const current = leases.get(name);
            if (current?.token === body.token) leases.delete(name);
            return new Response(JSON.stringify({ released: current?.token === body.token }), { status: 200 });
          }
          return new Response("Not found", { status: 404 });
        }
      };
    }
  };
}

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
      delivery: "autonomous_merge_after_checks",
      allowedPaths: ["src/brain/**/*.mjs", "src/brain/**/*.js"],
      autoMerge: true,
      autoDeploy: true,
      databaseChangesAllowed: false,
      secretChangesAllowed: false
    },
    ...overrides
  };
}

test("routes incidents only to the matching approved brain modules", () => {
  assert.equal(selectRepairTarget(diagnostic()), "src/brain/orchestrator.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/academic" })), "src/brain/academic-hybrid.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/islamic" })), "src/brain/islamic-fifty-hybrids.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/egyptian" })), "src/brain/egyptian-fifty-hybrids.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/correction" })), "src/brain/egyptian-correction-eighty.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/proofread" })), "src/brain/multilingual-proofreading-fifty.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/conversation" })), "src/brain/conversation-context-hybrid.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/dialogue" })), "src/brain/dialogue-flow-hybrid.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/entity" })), "src/brain/hybrid-entity.mjs");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/human" })), "src/brain/human-hybrid.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/personality" })), "src/brain/personality.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/tone" })), "src/brain/tone-pragmatics-hybrid.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/response-quality" })), "src/brain/assistant-output-quality.mjs");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/response-edit" })), "src/brain/response-editing-hybrid.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/response-policy" })), "src/brain/response-policy.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/response-style" })), "src/brain/five-response-hybrids.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/phrasing" })), "src/brain/natural-phrasing-hybrid.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/search" })), "src/brain/evidence-trust.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/image" })), "src/brain/domain-hybrid-system.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/calculator" })), "src/brain/calculator.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/arabic" })), "src/brain/output-language-integrity.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/model" })), "src/brain/capability-router.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/agent" })), "src/brain/agent-orchestrator.js");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/files/upload" })), "src/brain/message-understanding.mjs");
  assert.equal(selectRepairTarget(diagnostic({ route: "/api/voice" })), "src/brain/adaptive-hybrid-stack.js");
  assert.equal(selectRepairTarget(diagnostic({ category: "provider_capacity" })), "src/brain/capability-router.js");
  assert.equal(selectRepairTarget(diagnostic({ category: "dependency_connectivity" })), "src/brain/universal-model-protocol.mjs");
  assert.equal(selectRepairTarget(diagnostic({ category: "unknown" })), null);
});

test("accepts only the expected constrained repair protocol", () => {
  assert.equal(validateSelfRepairDiagnostic(diagnostic()).ok, true);
  const legacyProtocol = {
    ...diagnostic(),
    repairProtocol: {
      ...diagnostic().repairProtocol,
      delivery: "draft_pull_request_only",
      autoMerge: false,
      autoDeploy: false
    }
  };
  assert.equal(validateSelfRepairDiagnostic(legacyProtocol).ok, true);
  assert.equal(validateSelfRepairDiagnostic(diagnostic({ databaseChangesAllowed: true })).ok, false);
  assert.equal(validateSelfRepairDiagnostic(diagnostic({
    repairProtocol: { ...diagnostic().repairProtocol, autoMerge: false }
  })).ok, false);
  assert.equal(validateSelfRepairDiagnostic(diagnostic({ severity: "low" })).ok, false);
});

test("accepts a unique minimal edit to the single allowlisted source file", () => {
  const before = "const MAX_ROUTE = 96;";
  const source = "const MAX_ROUTE = 96;\nconst MAX_ERROR = 500;\n";
  const result = validateSelfRepairEdit({
    path: "src/brain/orchestrator.js",
    before,
    after: "const MAX_ROUTE = 100;",
    reason: "Raise the bounded route limit to match the accepted route format."
  }, source);
  assert.match(result.updated, /MAX_ROUTE = 100/);
  assert.equal(result.changedLines, 2);
});

test("rejects paths outside the approved brain-module set", () => {
  for (const path of ["worker-cloudflare-editor.js", "src/brain/self-improvement-engine.mjs", "src/brain/self-repair-patch-guard.mjs", "src/brain/task-store.js", "src/brain/entity-lifecycle.mjs"]) {
    assert.throws(() => validateSelfRepairEdit({
      path,
      before: "const MAX_ROUTE = 96;",
      after: "const MAX_ROUTE = 100;",
      reason: "A reason."
    }, "const MAX_ROUTE = 96;"));
  }
});
 
test("accepts an approved JavaScript module beyond the original repair target", () => {
  const result = validateSelfRepairEdit({
    path: "src/brain/response-policy.js",
    before: "const MAX_ROUTE = 96;",
    after: "const MAX_ROUTE = 100;",
    reason: "A reason."
  }, "const MAX_ROUTE = 96;");
  assert.match(result.updated, /MAX_ROUTE = 100/);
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
      path: "src/brain/orchestrator.js",
      before,
      after,
      reason: "A reason."
    }, before));
  }
});

test("rejects ambiguous source matches and database mutations", () => {
  const before = "const MAX_ROUTE = 96;";
  assert.throws(() => validateSelfRepairEdit({
    path: "src/brain/orchestrator.js",
    before,
    after: "const MAX_ROUTE = 100;",
    reason: "A reason."
  }, before + "\n" + before));
  assert.throws(() => validateSelfRepairEdit({
    path: "src/brain/orchestrator.js",
    before,
    after: "await db.prepare('DELETE FROM users').run();",
    reason: "A reason."
  }, before));
});


test("ranks independent repair candidates and rejects unsafe or duplicate variants", () => {
  const source = "const MAX_ROUTE = 96;\nconst MAX_ERROR = 500;\n";
  const result = selectBestRepairCandidate([
    {
      path: "src/brain/orchestrator.js",
      before: "const MAX_ROUTE = 96;",
      after: "const MAX_ROUTE = 100000;",
      reason: "A measured route bound correction."
    },
    {
      path: "src/brain/orchestrator.js",
      before: "const MAX_ROUTE = 96;",
      after: "const MAX_ROUTE = 100000;",
      reason: "Duplicate candidate."
    },
    {
      path: "src/brain/orchestrator.js",
      before: "const MAX_ROUTE = 96;",
      after: "const MAX_ROUTE = 100;\nconst unused = fetch('https://invalid.example');",
      reason: "Unsafe candidate."
    },
    {
      path: "src/brain/orchestrator.js",
      before: "const MAX_ERROR = 500;",
      after: "const MAX_ERROR = 501;",
      reason: "A smaller independent correction."
    }
  ], source);
  assert.equal(result.evaluated, 4);
  assert.equal(result.rejected, 2);
  assert.ok(result.selected);
  assert.match(result.selected.edit.updated, /MAX_ERROR = 501/);
  assert.equal(result.selected.candidateIndex, 3);
});

test("submits three isolated repair candidates without merging or deploying", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let modelCalls = 0;
  const source = "const MAX_ROUTE = 96;\nconst MAX_ERROR = 500;\n";
  const baseSha = "a".repeat(40);
  const fileSha = "b".repeat(40);
  const commitSha = "c".repeat(40);
  const headSha = "d".repeat(40);
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    const parsed = new URL(url);
    calls.push({ method, path: parsed.pathname, body: init.body ? JSON.parse(init.body) : null });
    if (method === "GET" && parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.includes("/git/ref/heads/echo-self-repair%2F")) {
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      return new Response(JSON.stringify({
        type: "file",
        content: Buffer.from(source, "utf8").toString("base64"),
        sha: fileSha
      }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/git/ref/heads/cloudflare-dashboard-build")) {
      return new Response(JSON.stringify({ object: { sha: baseSha } }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/git/refs")) {
      return new Response(JSON.stringify({ ref: "refs/heads/echo-self-repair/test" }), { status: 201 });
    }
    if (method === "PUT" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      return new Response(JSON.stringify({ commit: { sha: commitSha } }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify({
        number: 123,
        html_url: "https://github.com/ECHOAIII/ECHO-PUBLIC/pull/123"
      }), { status: 201 });
    }
    throw new Error("Unexpected mocked GitHub request: " + method + " " + parsed.pathname);
  };
  try {
    const result = await createSelfRepairPullRequest({
      GITHUB_TOKEN: "test-token",
      REPAIR_LEASES: createRepairLeaseBinding(),
      AI: {
        async run(model, options) {
          modelCalls++;
          const prompt = options.messages[1].content;
          const after = prompt.includes("strategy: defensive")
            ? "const MAX_ROUTE = 104;"
            : prompt.includes("strategy: compatibility")
              ? "const MAX_ERROR = 501;"
              : "const MAX_ROUTE = 100;";
          const before = after.includes("MAX_ERROR") ? "const MAX_ERROR = 500;" : "const MAX_ROUTE = 96;";
          return { response: JSON.stringify({
            path: "src/brain/orchestrator.js",
            before,
            after,
            reason: "Align the bounded source value with the verified contract."
          }) };
        }
      }
    }, {
      diagnostic: diagnostic()
    });
    assert.equal(result.accepted, true);
    assert.equal(result.mode, "autonomous_candidate_evaluation");
    assert.equal(result.pendingCandidateEvaluation, true);
    assert.equal(result.candidatesSubmitted, 3);
    assert.equal(result.candidatePullRequests.length, 3);
    assert.equal(result.autoMerge, false);
    assert.equal(result.autoDeploy, false);
    assert.equal(result.databaseChangesAllowed, false);
    assert.equal(result.candidatesEvaluated, 3);
    assert.equal(modelCalls, 3);
    const prCalls = calls.filter(item => item.method === "POST" && item.path.endsWith("/pulls"));
    assert.equal(prCalls.length, 3);
    assert.ok(prCalls.every(item => item.body.draft === false));
    assert.ok(prCalls.every(item => item.body.base === "cloudflare-dashboard-build"));
    assert.ok(prCalls.every(item => item.body.head.startsWith("echo-repair-candidate/")));
    assert.ok(prCalls.every(item => item.body.body.includes("ECHO_REPAIR_CANDIDATE")));
    assert.equal(calls.filter(item => item.method === "POST" && item.path.endsWith("/git/refs")).length, 3);
    assert.equal(calls.filter(item => item.method === "PUT" && item.path.endsWith("/contents/src/brain/orchestrator.js")).length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("reuses an existing incident PR across isolates without invoking the model", async () => {
  const originalFetch = globalThis.fetch;
  let modelCalls = 0;
  let requestedBranch = "";
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/pulls")) {
      requestedBranch = parsed.searchParams.get("head").split(":")[1];
      return new Response(JSON.stringify([{
        number: 456,
        html_url: "https://github.com/ECHOAIII/ECHO-PUBLIC/pull/456",
        head: {
          ref: requestedBranch,
          sha: "f".repeat(40),
          repo: { full_name: "ECHOAIII/ECHO-PUBLIC" }
        },
        base: {
          ref: "cloudflare-dashboard-build",
          repo: { full_name: "ECHOAIII/ECHO-PUBLIC" }
        }
      }]), { status: 200 });
    }
    throw new Error("Unexpected request during existing PR lookup: " + parsed.pathname);
  };
  try {
    const result = await createSelfRepairPullRequest({
      GITHUB_TOKEN: "test-token",
      REPAIR_LEASES: createRepairLeaseBinding(),
      AI: { async run() { modelCalls++; throw new Error("Model must not run for a duplicate."); } }
    }, {
      diagnostic: diagnostic(),
      incidentKey: "inc_0123456789abcdefabcd"
    });
    assert.equal(result.accepted, true);
    assert.equal(result.alreadyExists, true);
    assert.equal(result.pullRequestNumber, 456);
    assert.equal(result.branch, requestedBranch);
    assert.equal(modelCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("suppresses an existing incident branch whose PR is still being created", async () => {
  const originalFetch = globalThis.fetch;
  let modelCalls = 0;
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (parsed.pathname.includes("/git/ref/heads/echo-self-repair%2F")) {
      return new Response(JSON.stringify({ object: { sha: "c".repeat(40) } }), { status: 200 });
    }
    if (parsed.pathname.endsWith("/git/ref/heads/cloudflare-dashboard-build")) {
      return new Response(JSON.stringify({ object: { sha: "c".repeat(40) } }), { status: 200 });
    }
    throw new Error("Unexpected request during branch claim lookup: " + parsed.pathname);
  };
  try {
    const result = await createSelfRepairPullRequest({
      GITHUB_TOKEN: "test-token",
      REPAIR_LEASES: createRepairLeaseBinding(),
      AI: { async run() { modelCalls++; throw new Error("Model must not run for a claimed branch."); } }
    }, {
      diagnostic: diagnostic(),
      incidentKey: "inc_0123456789abcdefabcd"
    });
    assert.equal(result.accepted, false);
    assert.equal(result.suppressed, true);
    assert.equal(result.error, "repair_branch_exists_without_open_pull_request");
    assert.equal(modelCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("recovers a validated orphaned repair commit into a draft PR", async () => {
  const originalFetch = globalThis.fetch;
  const baseSource = "const MAX_ROUTE = 96;\n";
  const repairedSource = "const MAX_ROUTE = 100;\n";
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    const parsed = new URL(url);
    if (method === "GET" && parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.includes("/git/ref/heads/echo-self-repair%2F")) {
      return new Response(JSON.stringify({ object: { sha: "d".repeat(40) } }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/git/ref/heads/cloudflare-dashboard-build")) {
      return new Response(JSON.stringify({ object: { sha: "c".repeat(40) } }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.includes("/compare/")) {
      return new Response(JSON.stringify({
        status: "ahead", total_commits: 1, head_commit: { sha: "d".repeat(40) },
        files: [{ filename: "src/brain/orchestrator.js", status: "modified" }]
      }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      const source = parsed.searchParams.get("ref") === "cloudflare-dashboard-build" ? baseSource : repairedSource;
      return new Response(JSON.stringify({
        type: "file", content: Buffer.from(source, "utf8").toString("base64")
      }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/pulls")) {
      const body = JSON.parse(init.body);
      assert.equal(body.draft, false);
      assert.equal(body.base, "cloudflare-dashboard-build");
      return new Response(JSON.stringify({
        number: 789, html_url: "https://github.com/ECHOAIII/ECHO-PUBLIC/pull/789"
      }), { status: 201 });
    }
    throw new Error("Unexpected orphan recovery request: " + method + " " + parsed.pathname);
  };
  try {
    const result = await createSelfRepairPullRequest({
      GITHUB_TOKEN: "test-token",
      REPAIR_LEASES: createRepairLeaseBinding(),
      AI: { async run() { throw new Error("Model must not rerun during orphan recovery."); } }
    }, {
      diagnostic: diagnostic(),
      incidentKey: "inc_0123456789abcdefabcd"
    });
    assert.equal(result.accepted, true);
    assert.equal(result.recovered, true);
    assert.equal(result.pullRequestNumber, 789);
    assert.equal(result.autoMerge, true);
    assert.equal(result.autoDeploy, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("suppresses the losing isolate when atomic branch creation races", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let modelCalls = 0;
  let branchClaimed = false;
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    const parsed = new URL(url);
    calls.push({ method, path: parsed.pathname });
    if (method === "GET" && parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.includes("/git/ref/heads/echo-self-repair%2F")) {
      return branchClaimed
        ? new Response(JSON.stringify({ object: { sha: "c".repeat(40) } }), { status: 200 })
        : new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      return new Response(JSON.stringify({
        type: "file",
        content: Buffer.from("const MAX_ROUTE = 96;\n", "utf8").toString("base64"),
        sha: "b".repeat(40)
      }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/git/ref/heads/cloudflare-dashboard-build")) {
      return new Response(JSON.stringify({ object: { sha: "c".repeat(40) } }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/git/refs")) {
      branchClaimed = true;
      return new Response(JSON.stringify({ message: "Reference already exists" }), { status: 422 });
    }
    throw new Error("Unexpected mocked race request: " + method + " " + parsed.pathname);
  };
  try {
    const result = await createSelfRepairPullRequest({
      GITHUB_TOKEN: "test-token",
      REPAIR_LEASES: createRepairLeaseBinding(),
      AI: {
        async run() {
          modelCalls++;
          return { response: JSON.stringify({
            path: "src/brain/orchestrator.js",
            before: "const MAX_ROUTE = 96;",
            after: "const MAX_ROUTE = 100;",
            reason: "Align the route bound with the accepted format."
          }) };
        }
      }
    }, {
      diagnostic: diagnostic(),
      incidentKey: "inc_0123456789abcdefabcd"
    });
    assert.equal(result.accepted, false);
    assert.equal(result.suppressed, true);
    // The winning isolate's branch is visible, so this is a non-retryable duplicate claim.
    assert.equal(result.retryable, false);
    assert.equal(result.error, "repair_branch_exists_without_open_pull_request");
    assert.equal(modelCalls, 3);
    assert.equal(calls.some(call => call.method === "POST" && call.path.endsWith("/pulls")), false);
    assert.equal(calls.some(call => call.method === "PUT" && call.path.endsWith("/contents/src/brain/orchestrator.js")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("removes a claimed repair branch when draft PR creation fails", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    const parsed = new URL(url);
    calls.push({ method, path: parsed.pathname });
    if (method === "GET" && parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.includes("/git/ref/heads/echo-self-repair%2F")) {
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      return new Response(JSON.stringify({
        type: "file",
        content: Buffer.from("const MAX_ROUTE = 96;\n", "utf8").toString("base64"),
        sha: "b".repeat(40)
      }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/git/ref/heads/cloudflare-dashboard-build")) {
      return new Response(JSON.stringify({ object: { sha: "c".repeat(40) } }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/git/refs")) {
      return new Response(JSON.stringify({ ref: "refs/heads/echo-self-repair/test" }), { status: 201 });
    }
    if (method === "PUT" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      return new Response(JSON.stringify({ commit: { sha: "d".repeat(40) } }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify({ message: "Temporary GitHub failure" }), { status: 500 });
    }
    if (method === "DELETE" && parsed.pathname.includes("/git/refs/heads/echo-self-repair%2F")) {
      return new Response(null, { status: 204 });
    }
    throw new Error("Unexpected mocked cleanup request: " + method + " " + parsed.pathname);
  };
  try {
    await assert.rejects(
      createSelfRepairPullRequest({
        GITHUB_TOKEN: "test-token",
        REPAIR_LEASES: createRepairLeaseBinding(),
        AI: {
          async run() {
            return { response: JSON.stringify({
              path: "src/brain/orchestrator.js",
              before: "const MAX_ROUTE = 96;",
              after: "const MAX_ROUTE = 100;",
              reason: "Align the route bound with the accepted format."
            }) };
          }
        }
      }, {
        diagnostic: diagnostic(),
        incidentKey: "inc_0123456789abcdefabcd"
      }),
      /GitHub API 500/
    );
    assert.equal(calls.some(call => call.method === "DELETE" && call.path.includes("/git/refs/heads/echo-self-repair/")), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("reports PR checks separately from symptom verification", async () => {
  const originalFetch = globalThis.fetch;
  const sha = "e".repeat(40);
  globalThis.fetch = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/pulls/123")) {
      return new Response(JSON.stringify({
        html_url: "https://github.com/ECHOAIII/ECHO-PUBLIC/pull/123",
        head: {
          ref: "echo-self-repair/inc_test",
          sha,
          repo: { full_name: "ECHOAIII/ECHO-PUBLIC" }
        },
        base: {
          ref: "cloudflare-dashboard-build",
          repo: { full_name: "ECHOAIII/ECHO-PUBLIC" }
        }
      }), { status: 200 });
    }
    if (parsed.pathname.endsWith("/check-runs")) {
      return new Response(JSON.stringify({
        check_runs: [{ name: "validate-repair", status: "completed", conclusion: "success" }]
      }), { status: 200 });
    }
    throw new Error("Unexpected mocked status request: " + parsed.pathname);
  };
  try {
    const result = await getSelfRepairPullRequestStatus({ GITHUB_TOKEN: "test-token" }, 123);
    assert.equal(result.status, "checks_passed");
    assert.equal(result.checksPassed, true);
    assert.equal(result.verified, false);
    assert.equal(result.symptomResolution, "not_measured");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("serializes concurrent repair requests before the AI model call", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let modelCalls = 0;
  let releaseLookup;
  let markLookupStarted;
  const lookupGate = new Promise(resolve => { releaseLookup = resolve; });
  const lookupStarted = new Promise(resolve => { markLookupStarted = resolve; });
  const source = "const MAX_ROUTE = 96;\\n";
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || "GET";
    const parsed = new URL(url);
    calls.push({ method, path: parsed.pathname });
    if (method === "GET" && parsed.pathname.endsWith("/pulls")) {
      markLookupStarted();
      await lookupGate;
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.includes("/git/ref/heads/echo-self-repair%2F")) {
      return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      return new Response(JSON.stringify({
        type: "file",
        content: Buffer.from(source, "utf8").toString("base64"),
        sha: "b".repeat(40)
      }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname.endsWith("/git/ref/heads/cloudflare-dashboard-build")) {
      return new Response(JSON.stringify({ object: { sha: "a".repeat(40) } }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/git/refs")) {
      return new Response(JSON.stringify({ ref: "refs/heads/echo-self-repair/test" }), { status: 201 });
    }
    if (method === "PUT" && parsed.pathname.endsWith("/contents/src/brain/orchestrator.js")) {
      return new Response(JSON.stringify({ commit: { sha: "c".repeat(40) } }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname.endsWith("/pulls")) {
      return new Response(JSON.stringify({
        number: 987,
        html_url: "https://github.com/ECHOAIII/ECHO-PUBLIC/pull/987"
      }), { status: 201 });
    }
    throw new Error("Unexpected concurrent repair request: " + method + " " + parsed.pathname);
  };

  const binding = createRepairLeaseBinding();
  const env = {
    GITHUB_TOKEN: "test-token",
    REPAIR_LEASES: binding,
    AI: {
      async run() {
        modelCalls++;
        return { response: JSON.stringify({
          path: "src/brain/orchestrator.js",
          before: "const MAX_ROUTE = 96;",
          after: "const MAX_ROUTE = 100;",
          reason: "Align the route bound with the documented maximum."
        }) };
      }
    }
  };
  const input = {
    diagnostic: diagnostic(),
    incidentKey: "inc_0123456789abcdefabcd"
  };

  try {
    const firstAttempt = createSelfRepairPullRequest(env, input);
    await lookupStarted;
    const concurrentAttempt = await createSelfRepairPullRequest(env, input);

    assert.equal(concurrentAttempt.accepted, false);
    assert.equal(concurrentAttempt.suppressed, true);
    assert.equal(concurrentAttempt.retryable, true);
    assert.equal(concurrentAttempt.error, "repair_attempt_already_in_progress");
    assert.equal(modelCalls, 0);

    releaseLookup();
    const firstResult = await firstAttempt;
    assert.equal(firstResult.accepted, true);
    assert.equal(firstResult.pullRequestNumber, 987);
    assert.equal(modelCalls, 3);
    assert.equal(calls.filter(call => call.method === "POST" && call.path.endsWith("/git/refs")).length, 1);
    assert.equal(calls.filter(call => call.method === "POST" && call.path.endsWith("/pulls")).length, 1);
  } finally {
    releaseLookup();
    globalThis.fetch = originalFetch;
  }
});
