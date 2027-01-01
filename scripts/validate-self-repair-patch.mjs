import { spawnSync } from "node:child_process";
import { validateSelfRepairPatch } from "../src/brain/self-repair-patch-guard.mjs";

function git(args) {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 2 * 1024 * 1024 });
  if (result.status !== 0) throw new Error((result.stderr || "git command failed").slice(0,1200));
  return result.stdout;
}
const event = process.env.GITHUB_EVENT_NAME || "";
const branch = process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || "";
if (event !== "pull_request" || !branch.startsWith("echo-self-repair/") && !branch.startsWith("echo-repair-candidate/")) {
  console.log("No Evolution self-repair PR detected; patch gate skipped.");
  process.exit(0);
}
const base = process.env.GITHUB_BASE_REF || "cloudflare-dashboard-build";
git(["fetch","origin",base,"--depth=1"]);
const changed = git(["diff","--name-only","origin/"+base+"...HEAD"]).split("\n").filter(Boolean);
const diff = git(["diff","--no-ext-diff","--unified=0","origin/"+base+"...HEAD"]);
const result = validateSelfRepairPatch({ branch, files: changed, diff });
console.log(JSON.stringify(result,null,2));
if (!result.ok) {
  console.error("Self-repair patch rejected by the safety gate.");
  process.exit(1);
}
console.log("Self-repair patch passed the bounded source-only safety gate.");
