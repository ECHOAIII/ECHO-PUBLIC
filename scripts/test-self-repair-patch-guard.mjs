import assert from "node:assert/strict";
import { validateSelfRepairPatch } from "../src/brain/self-repair-patch-guard.mjs";

const good = validateSelfRepairPatch({
 branch:"echo-self-repair/incident-123",
 files:["src/brain/response-policy.js"],
 diff:"--- a/src/brain/response-policy.js\n+++ b/src/brain/response-policy.js\n@@ -1 +1 @@\n-old\n+new\n"
});
assert.equal(good.ok,true);
assert.equal(good.databaseChangesAllowed,false);
assert.equal(good.autoMergeAfterRequiredChecksAllowed,true);
assert.equal(good.productionDeployAfterMergeAllowed,true);

assert.equal(validateSelfRepairPatch({
 branch:"echo-self-repair/esm",
 files:["src/brain/message-understanding.mjs"],
 diff:"+const safe = true;"
}).ok,true);

for (const path of [
 "worker-cloudflare-editor.js",
 "wrangler.jsonc",
 ".github/workflows/build.yml",
 "src/brain/task-store.js",
 "src/brain/self-improvement-engine.mjs",
 "src/brain/self-repair-patch-guard.mjs",
 "src/brain/entity-lifecycle.mjs",
 "src/brain/initiative-engine.mjs",
 "src/memory/database.mjs",
 "migrations/001.sql",
 "package.json",
 "../outside.mjs"
]) {
 const result=validateSelfRepairPatch({
  branch:"echo-self-repair/unsafe",
  files:[path],
  diff:"--- a/"+path+"\n+++ b/"+path+"\n@@ -1 +1 @@\n-a\n+b\n"
 });
 assert.equal(result.ok,false,path);
}

assert.equal(validateSelfRepairPatch({
 branch:"feature/ordinary",
 files:["src/brain/example.mjs"],
 diff:"+safe"
}).ok,false);

assert.equal(validateSelfRepairPatch({
 branch:"echo-self-repair/sql",
 files:["src/brain/example.mjs"],
 diff:"+await db.prepare(\"DELETE FROM users\").run();"
}).ok,false);

assert.equal(validateSelfRepairPatch({
 branch:"echo-self-repair/d1-write",
 files:["src/brain/example.mjs"],
 diff:"+await env.DB.prepare(\"UPDATE users SET role=?\").bind(role).run();"
}).ok,false);

assert.equal(validateSelfRepairPatch({
 branch:"echo-self-repair/schema",
 files:["src/brain/example.mjs"],
 diff:"+ALTER TABLE users ADD COLUMN admin INTEGER;"
}).ok,false);

const tooMany=["src/brain/response-policy.js","src/brain/orchestrator.js"];
assert.equal(validateSelfRepairPatch({
 branch:"echo-self-repair/large",
 files:tooMany,
 diff:"+safe"
}).ok,false);

console.log("ECHO self-repair patch safety gate tests passed.");
