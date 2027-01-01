const SAFE_REPAIR_PATHS = new Set([
  "src/brain/academic-hybrid.js", "src/brain/adaptive-hybrid-stack.js",
  "src/brain/agent-orchestrator.js", "src/brain/assistant-output-quality.mjs",
  "src/brain/calculator.js", "src/brain/capability-router.js",
  "src/brain/conversation-context-hybrid.js", "src/brain/dialogue-flow-hybrid.js",
  "src/brain/domain-hybrid-system.js", "src/brain/egyptian-correction-eighty.js",
  "src/brain/egyptian-fifty-hybrids.js", "src/brain/evidence-trust.js",
  "src/brain/five-response-hybrids.js", "src/brain/human-hybrid.js",
  "src/brain/hybrid-entity.mjs", "src/brain/islamic-fifty-hybrids.js",
  "src/brain/message-understanding.mjs", "src/brain/multilingual-proofreading-fifty.js",
  "src/brain/natural-phrasing-hybrid.js", "src/brain/orchestrator.js",
  "src/brain/output-language-integrity.js", "src/brain/personality.js",
  "src/brain/response-editing-hybrid.js", "src/brain/response-policy.js",
  "src/brain/tone-pragmatics-hybrid.js", "src/brain/universal-model-protocol.mjs"
]);
function validateFinalRepairPatch({ branch, files, diff }) {
  const errors = [];
  if (typeof branch !== "string" || !branch.startsWith("echo-self-repair/")) errors.push("repair_branch_prefix_required");
  const paths = [...new Set((files || []).map(value => String(value || "").replaceAll("\\", "/")))];
  if (paths.length !== 1) errors.push("exactly_one_file_required");
  for (const path of paths) if (!SAFE_REPAIR_PATHS.has(path)) errors.push("forbidden_path:" + path);
  const patch = String(diff || "");
  if (new TextEncoder().encode(patch).length > 80 * 1024) errors.push("patch_too_large");
  const changedLines = patch.split("\\n").filter(line =>
    (line.startsWith("+") && !line.startsWith("+++")) ||
    (line.startsWith("-") && !line.startsWith("---"))
  ).length;
  if (changedLines > 1200) errors.push("too_many_changed_lines");
  const dangerous = [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
    /(?:api[_-]?key|access[_-]?token|client[_-]?secret)\\s*[:=]\\s*["'][^"']{12,}/i,
    /\\b(?:DROP|TRUNCATE)\\s+(?:TABLE|DATABASE)\\b/i,
    /\\bALTER\\s+TABLE\\b/i, /\\bCREATE\\s+TABLE\\b/i,
    /\\b(?:INSERT\\s+INTO|DELETE\\s+FROM)\\b/i,
    /\\.\\s*(?:prepare|run|exec|batch)\\s*\\(/i
  ];
  if (dangerous.some(pattern => pattern.test(patch))) errors.push("database_or_secret_mutation_detected");
  return { ok: errors.length === 0, errors };
}

const REPO = process.env.GITHUB_REPOSITORY || "ECHOAIII/ECHO-PUBLIC";
const BASE = "cloudflare-dashboard-build";
const OWNER = REPO.split("/")[0];
const TOKEN = process.env.GH_TOKEN;
const candidateBranch = process.env.CANDIDATE_BRANCH || "";

if (!TOKEN) throw new Error("GH_TOKEN is required.");
const match = candidateBranch.match(/^echo-repair-candidate\/(incident-[a-f0-9]{20})-[a-z]+$/);
if (!match) throw new Error("Candidate branch identity is invalid.");
const group = match[1];
const candidatePrefix = "echo-repair-candidate/" + group + "-";

async function api(path, options = {}) {
  const response = await fetch("https://api.github.com" + path, {
    ...options,
    headers: {
      accept: "application/vnd.github+json",
      authorization: "Bearer " + TOKEN,
      "x-github-api-version": "2022-11-28",
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });
  const payload = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(payload?.message || "GitHub API request failed").slice(0, 200);
    throw new Error("GitHub API " + response.status + ": " + message);
  }
  return payload;
}

function metadataFrom(pull) {
  const marker = String(pull.body || "").match(/<!-- ECHO_REPAIR_CANDIDATE ([^>]+) -->/);
  if (!marker) throw new Error("Candidate PR is missing its signed-format metadata marker.");
  const fields = Object.fromEntries(marker[1].trim().split(/\s+/).map(item => {
    const index = item.indexOf("=");
    return index > 0 ? [item.slice(0, index), item.slice(index + 1)] : [item, ""];
  }));
  const expected = Number(fields.expected);
  const score = Number(fields.score);
  const index = Number(fields.index);
  if (fields.group !== group ||
      fields.final !== "echo-self-repair/" + group ||
      !/^[a-z-]+$/.test(fields.strategy || "") ||
      !Number.isInteger(expected) || expected < 1 || expected > 3 ||
      !Number.isFinite(score) || score < 0 ||
      !Number.isInteger(index) || index < 0 || index > 2 ||
      typeof fields.path !== "string" || !fields.path.startsWith("src/brain/")) {
    throw new Error("Candidate PR metadata failed validation.");
  }
  return { ...fields, expected, score, index };
}

const pulls = await api("/repos/" + REPO + "/pulls?state=open&base=" + BASE + "&per_page=100");
const candidates = (Array.isArray(pulls) ? pulls : []).filter(pull =>
  pull.head?.ref?.startsWith(candidatePrefix) &&
  pull.head?.repo?.full_name === REPO &&
  pull.base?.ref === BASE &&
  pull.base?.repo?.full_name === REPO
);
if (!candidates.length) {
  console.log("No open candidate pull requests remain; nothing to finalize.");
  process.exit(0);
}

const entries = candidates.map(pull => ({ pull, metadata: metadataFrom(pull) }));
const expected = entries[0].metadata.expected;
if (entries.some(entry => entry.metadata.expected !== expected) || entries.length !== expected) {
  console.log("Candidate set is incomplete; waiting for all independently tested proposals.");
  process.exit(0);
}

const evaluated = [];
for (const entry of entries) {
  const sha = entry.pull.head?.sha;
  if (!/^[a-f0-9]{40}$/.test(sha || "")) throw new Error("Candidate head SHA is invalid.");
  const checks = await api("/repos/" + REPO + "/commits/" + sha + "/check-runs?per_page=100");
  const check = (checks.check_runs || []).find(item => item.name === "validate-candidate");
  if (!check || check.status !== "completed") {
    console.log("Candidate CI is still running; waiting for all proposals.");
    process.exit(0);
  }
  evaluated.push({ ...entry, check, passed: check.conclusion === "success" });
}

const passing = evaluated.filter(item => item.passed)
  .sort((a, b) => a.metadata.score - b.metadata.score || a.metadata.index - b.metadata.index);

async function closeCandidatePRs() {
  for (const item of evaluated) {
    await api("/repos/" + REPO + "/pulls/" + item.pull.number, {
      method: "PATCH", body: JSON.stringify({ state: "closed" })
    });
    const ref = item.pull.head.ref;
    await api("/repos/" + REPO + "/git/refs/heads/" + ref, { method: "DELETE" }).catch(() => null);
  }
}

if (!passing.length) {
  console.log("No candidate passed isolated CI; all candidates are rejected.");
  await closeCandidatePRs();
  process.exit(0);
}

const winner = passing[0];
const finalBranch = winner.metadata.final;
const openFinal = await api("/repos/" + REPO + "/pulls?state=open&head=" + OWNER + ":" + finalBranch + "&base=" + BASE + "&per_page=10");
if (Array.isArray(openFinal) && openFinal.some(pull =>
  pull.head?.ref === finalBranch && pull.head?.repo?.full_name === REPO &&
  pull.base?.ref === BASE && pull.base?.repo?.full_name === REPO
)) {
  console.log("A final repair PR already exists; candidate cleanup only.");
  await closeCandidatePRs();
  process.exit(0);
}

const files = await api("/repos/" + REPO + "/pulls/" + winner.pull.number + "/files?per_page=100");
if (!Array.isArray(files) || files.length !== 1 || files[0].filename !== winner.metadata.path ||
    files[0].status !== "modified") {
  throw new Error("Winning candidate changed an unexpected file set.");
}
const path = files[0].filename;
const baseRef = await api("/repos/" + REPO + "/git/ref/heads/" + BASE);
const baseSha = baseRef?.object?.sha;
if (!/^[a-f0-9]{40}$/.test(baseSha || "")) throw new Error("Current repair base SHA is invalid.");

async function readFile(ref) {
  const item = await api("/repos/" + REPO + "/contents/" + path + "?ref=" + encodeURIComponent(ref));
  if (item.type !== "file" || typeof item.content !== "string" || !item.sha) {
    throw new Error("Candidate source file could not be read.");
  }
  return { content: Buffer.from(item.content.replace(/\s/g, ""), "base64").toString("utf8"), sha: item.sha };
}
const comparison = await api("/repos/" + REPO + "/compare/" +
  encodeURIComponent(BASE) + "..." + encodeURIComponent(winner.pull.head.ref));
if (comparison.status !== "ahead" || comparison.total_commits !== 1 ||
    comparison.merge_base_commit?.sha !== baseSha ||
    !Array.isArray(comparison.files) || comparison.files.length !== 1 ||
    comparison.files[0].filename !== path || comparison.files[0].status !== "modified") {
  throw new Error("Winning candidate is stale or contains an unexpected commit/file set.");
}
const [baseFile, candidateFile] = await Promise.all([
  readFile(baseSha),
  readFile(winner.pull.head.ref)
]);
const beforeSource = baseFile.content;
const afterSource = candidateFile.content;
let prefix = 0;
while (prefix < beforeSource.length && prefix < afterSource.length &&
  beforeSource[prefix] === afterSource[prefix]) prefix++;
let suffix = 0;
while (suffix < beforeSource.length - prefix && suffix < afterSource.length - prefix &&
  beforeSource[beforeSource.length - 1 - suffix] === afterSource[afterSource.length - 1 - suffix]) suffix++;
const beforeStart = beforeSource.lastIndexOf("\\n", Math.max(0, prefix - 1)) + 1;
const afterStart = afterSource.lastIndexOf("\\n", Math.max(0, prefix - 1)) + 1;
let beforeEnd = beforeSource.indexOf("\\n", beforeSource.length - suffix);
let afterEnd = afterSource.indexOf("\\n", afterSource.length - suffix);
beforeEnd = beforeEnd < 0 ? beforeSource.length : beforeEnd + 1;
afterEnd = afterEnd < 0 ? afterSource.length : afterEnd + 1;
const before = beforeSource.slice(beforeStart, beforeEnd);
const after = afterSource.slice(afterStart, afterEnd);
if (before.length < 12 || !after || beforeSource.indexOf(before) < 0 ||
    beforeSource.indexOf(before, beforeSource.indexOf(before) + 1) !== -1 ||
    beforeSource.slice(0, beforeSource.indexOf(before)) + after +
      beforeSource.slice(beforeSource.indexOf(before) + before.length) !== afterSource) {
  throw new Error("Winning candidate could not be represented as one exact safe edit.");
}

const forbidden = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /(?:api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["'][^"']{12,}/i,
  /\b(?:DROP|TRUNCATE)\s+(?:TABLE|DATABASE)\b/i,
  /\bALTER\s+TABLE\b/i, /\bCREATE\s+TABLE\b/i,
  /\b(?:INSERT\s+INTO|DELETE\s+FROM)\b/i,
  /\.\s*(?:prepare|run|exec|batch)\s*\(/i,
  /\b(?:fetch|WebSocket|XMLHttpRequest|eval|Function|require|process|globalThis|Deno|Bun|crypto|document|localStorage|sessionStorage|indexedDB|WebAssembly|importScripts)\b/i,
  /^\s*import\s/m, /\bimport\s*\(/i,
  /\b(?:setTimeout|setInterval|queueMicrotask)\s*\(/i,
  /\b(?:while|for)\s*\(/i, /\b(?:async|await|Promise)\b/i,
  /\b(?:constructor|prototype)\b/i
];
if (forbidden.some(pattern => pattern.test(after))) throw new Error("Winning candidate contains a forbidden capability.");
const diff = "@@\n-" + before + "\n+" + after;
const safe = validateFinalRepairPatch({ branch: finalBranch, files: [path], diff });
if (!safe.ok) throw new Error("Winning candidate failed final patch validation: " + safe.errors.join(", "));

let finalBranchExists = false;
try {
  await api("/repos/" + REPO + "/git/ref/heads/" + finalBranch);
  finalBranchExists = true;
} catch (error) {
  if (!String(error?.message || error).includes("GitHub API 404:")) throw error;
}
if (finalBranchExists) {
  const existingFile = await readFile(finalBranch);
  if (existingFile.content === beforeSource) {
    await api("/repos/" + REPO + "/git/refs/heads/" + finalBranch, { method: "DELETE" });
    finalBranchExists = false;
  } else if (existingFile.content !== afterSource) {
    throw new Error("Existing final repair branch has unexpected content.");
  }
}
if (!finalBranchExists) {
  await api("/repos/" + REPO + "/git/refs", {
    method: "POST",
    body: JSON.stringify({ ref: "refs/heads/" + finalBranch, sha: baseSha })
  });
  const commit = await api("/repos/" + REPO + "/contents/" + path, {
    method: "PUT",
    body: JSON.stringify({
      message: "ECHO self-repair: promote independently tested " + winner.metadata.strategy + " candidate",
      content: Buffer.from(afterSource, "utf8").toString("base64"),
      sha: baseFile.sha,
      branch: finalBranch
    })
  });
  if (!/^[a-f0-9]{40}$/.test(commit?.commit?.sha || "")) throw new Error("Final repair commit SHA could not be verified.");
}

const finalPull = await api("/repos/" + REPO + "/pulls", {
  method: "POST",
  body: JSON.stringify({
    title: "[ECHO Self-Repair] " + winner.pull.title.replace(/^\[ECHO Repair Candidate\]\s*/, "").replace(/\s+\([^)]+\)$/, ""),
    head: finalBranch,
    base: BASE,
    draft: false,
    maintainer_can_modify: false,
    body: [
      "## Automated repair promoted after isolated candidate testing",
      "",
      "- Winning strategy: " + winner.metadata.strategy,
      "- Winning candidate PR: #" + winner.pull.number,
      "- Candidate CI: " + winner.check.html_url,
      "- Passing candidates: " + passing.length + "/" + evaluated.length,
      "- Static change score: " + winner.metadata.score,
      "- Changed file: " + path,
      "",
      "The winning candidate passed its isolated regression workflow. The final repair PR must still pass the full production self-repair validation and Worker build before automatic merge and deployment.",
      "Database schema and records, secrets, workflow definitions, deployment configuration, and runtime control-plane files remain excluded.",
      "The original symptom remains unverified until independently reproduced."
    ].join("\n")
  })
});
if (!Number.isInteger(finalPull.number) || typeof finalPull.html_url !== "string") {
  throw new Error("Final repair PR could not be verified.");
}
console.log("Promoted passing candidate #" + winner.pull.number + " to final repair PR #" + finalPull.number + ": " + finalPull.html_url);
await closeCandidatePRs();
