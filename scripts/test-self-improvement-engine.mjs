import assert from "node:assert/strict";
import { buildSelfImprovementPlan, toEvolutionDiagnostic } from "../src/brain/self-improvement-engine.mjs";

const timeout=buildSelfImprovementPlan({
 status:504,route:"/chat?session=secret",
 errorName:"AbortError",errorMessage:"upstream timed out with bearer token SHOULD_NOT_LEAK"
});
assert.equal(timeout.eligible,true);
assert.equal(timeout.incidentCode,"UPSTREAM_TIMEOUT");
assert.equal(timeout.route,"/chat");
assert.equal(timeout.retryable,true);
assert.equal(timeout.databaseChangesAllowed,false);
assert.equal(timeout.autoPatchAllowed,true);
assert.equal(timeout.autoDeployAllowed,true);
assert.equal(timeout.rawErrorStored,false);
assert.ok(timeout.verificationGates.includes("original_symptom_check"));

const runtime=buildSelfImprovementPlan({
 status:500,route:"/chat",errorName:"TypeError",errorMessage:"Cannot read properties of undefined"
});
assert.equal(runtime.incidentCode,"APPLICATION_RUNTIME_ERROR");
assert.equal(runtime.action,"prepare_code_fix_for_ci");
assert.equal(runtime.codeChangeRequiresTests,true);

const rate=buildSelfImprovementPlan({status:500,route:"/api",errorMessage:"provider rate limit 429"});
assert.equal(rate.incidentCode,"UPSTREAM_RATE_LIMIT");

const unknown=buildSelfImprovementPlan({status:500,route:"/chat",errorMessage:"unrecognized"});
assert.equal(unknown.incidentCode,"UNCLASSIFIED_SERVER_ERROR");
assert.equal(unknown.autoPatchAllowed,true);

const diagnostic=toEvolutionDiagnostic(timeout);
assert.equal(diagnostic.route,"/chat");
assert.equal(diagnostic.databaseChangesAllowed,false);
assert.equal(diagnostic.repairProtocol.repository,"ECHOAIII/ECHO-PUBLIC");
assert.equal(diagnostic.repairProtocol.baseBranch,"cloudflare-dashboard-build");
assert.equal(diagnostic.repairProtocol.delivery,"autonomous_merge_after_checks");
assert.equal(diagnostic.repairProtocol.autoMerge,true);
assert.equal(diagnostic.repairProtocol.autoDeploy,true);
assert.equal(diagnostic.repairProtocol.databaseChangesAllowed,false);
assert.ok(diagnostic.repairProtocol.allowedPaths.every(path=>!path.includes("database")));

assert.equal(JSON.stringify(diagnostic).includes("SHOULD_NOT_LEAK"),false);
assert.equal(JSON.stringify(diagnostic).includes("sensitive-token"),false);
assert.equal(buildSelfImprovementPlan({status:401,route:"/auth",errorMessage:"private"}).eligible,false);
assert.equal(toEvolutionDiagnostic({eligible:false}),null);

console.log("ECHO safe self-improvement engine tests passed.");
