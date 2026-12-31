import assert from "node:assert/strict";
import { createHmac, webcrypto } from "node:crypto";
import worker, { reportErrorToEchoEvolution } from "../worker-cloudflare-editor.js";
import { buildSelfImprovementPlan } from "../src/brain/self-improvement-engine.mjs";
import {
  extractRepairTracking,
  fetchRepairStatusFromEvolution,
  formatRepairStatusForChat
} from "../src/evolution/repair-status.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const commitSha = "a".repeat(40);
const incidentKey = "inc_" + "b".repeat(20);
const secret = "test-evolution-secret-with-at-least-32-bytes";

assert.deepEqual(extractRepairTracking({
  repairTracking: { commitSha, incidentKey, statusPath: "/repair/status" }
}), {
  commitSha,
  incidentKey,
  verification: "pending_ci_and_deployment"
});
assert.equal(extractRepairTracking({ repairTracking: { commitSha: "bad", incidentKey } }), null);
const pullRequestUrl = "https://github.com/ECHOAIII/ECHO-PUBLIC/pull/41";
assert.deepEqual(extractRepairTracking({
  repairTracking: { pullRequestNumber: 41, pullRequestUrl, incidentKey, statusPath: "/repair/status" }
}), {
  pullRequestNumber: 41,
  pullRequestUrl,
  incidentKey,
  verification: "pending_pr_checks"
});
assert.match(formatRepairStatusForChat({ status: "checks_passed" }), /مراجعة بشرية/);
assert.match(formatRepairStatusForChat({ status: "deployment_verified" }), /لم يثبت بعد زوال العطل الأصلي/);
assert.match(formatRepairStatusForChat({ status: "pending" }), /لم يتم اعتبار المشكلة محلولة/);

let capturedRequest = null;
const env = {
  EVOLUTION_REPORT_URL: "https://echo-evolution.example/report",
  EVOLUTION_INGEST_SECRET: secret,
  EVOLUTION: {
    async fetch(request) {
      capturedRequest = request;
      return new Response(JSON.stringify({
        status: "pending",
        verified: false,
        checks: "pending",
        deployment: "pending",
        liveHealth: "not_checked"
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  }
};

const pending = await fetchRepairStatusFromEvolution(env, commitSha);
assert.equal(pending.status, "pending");
assert.equal(pending.symptomResolution, "not_measured");
assert.equal(capturedRequest.url, "https://echo-evolution/repair/status");
const requestBody = await capturedRequest.clone().text();
const timestamp = capturedRequest.headers.get("x-echo-timestamp");
const expectedSignature = createHmac("sha256", secret)
  .update(timestamp + "." + requestBody)
  .digest("hex");
assert.equal(capturedRequest.headers.get("x-echo-signature"), expectedSignature);
let capturedPrRequest = null;
const prStatus = await fetchRepairStatusFromEvolution({
  EVOLUTION_REPORT_URL: env.EVOLUTION_REPORT_URL,
  EVOLUTION_INGEST_SECRET: secret,
  EVOLUTION: {
    async fetch(request) {
      capturedPrRequest = request;
      return new Response(JSON.stringify({
        status: "checks_passed",
        verified: false,
        pullRequestUrl,
        checks: [{ name: "validate-repair", status: "completed", conclusion: "success" }],
        symptomResolution: "not_measured"
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  }
}, { pullRequestNumber: 41 });
assert.equal(prStatus.status, "checks_passed");
assert.equal(prStatus.verified, false);
assert.equal(prStatus.pullRequestNumber, 41);
assert.equal(prStatus.symptomResolution, "not_measured");
assert.deepEqual(JSON.parse(await capturedPrRequest.clone().text()), { pullRequestNumber: 41 });



let capturedIncident = null;
const incidentPlan = buildSelfImprovementPlan({
  status:500,
  route:"/chat?private=query",
  errorName:"TypeError",
  errorMessage:"sensitive-token-must-not-leak"
});
const reported = await reportErrorToEchoEvolution({
  EVOLUTION_REPORT_URL:env.EVOLUTION_REPORT_URL,
  EVOLUTION_INGEST_SECRET:secret,
  EVOLUTION:{
    async fetch(request) {
      capturedIncident=request;
      return new Response(JSON.stringify({ accepted:true, repairAccepted:true, repair:{accepted:true}, repairTracking:{pullRequestNumber:41,pullRequestUrl,incidentKey}, nextStep:"draft_pr_created_required_checks_pending_no_merge_no_deploy" }), {
        status:200, headers:{"content-type":"application/json"}
      });
    }
  }
},{status:500,route:"/chat?private=query",diagnostic:incidentPlan});
assert.equal(reported.accepted,true);
assert.equal(reported.repairAccepted,true);
assert.equal(reported.repairTracking.pullRequestNumber,41);
const incidentBody=JSON.parse(await capturedIncident.clone().text());
assert.equal(incidentBody.diagnostic.incidentCode,"APPLICATION_RUNTIME_ERROR");
assert.equal(incidentBody.diagnostic.route,"/chat");
assert.equal(incidentBody.diagnostic.databaseChangesAllowed,false);
assert.equal(JSON.stringify(incidentBody).includes("sensitive-token-must-not-leak"),false);
assert.equal(JSON.stringify(incidentBody).includes("private=query"),false);
const incidentTimestamp=capturedIncident.headers.get("x-echo-timestamp");
const incidentSignature=createHmac("sha256",secret)
  .update(incidentTimestamp+"."+JSON.stringify(incidentBody))
  .digest("hex");
assert.equal(capturedIncident.headers.get("x-echo-signature"),incidentSignature);

let networkCalls = 0;
const invalid = await fetchRepairStatusFromEvolution({
  ...env,
  EVOLUTION: { async fetch() { networkCalls++; throw new Error("must not be called"); } }
}, "invalid");
assert.equal(invalid.status, "invalid");
assert.equal(networkCalls, 0);

// The public status route is protected by a valid ECHO session.
const fakeDb = {
  prepare() {
    return {
      bind() {
        return {
          async first() {
            return {
              visitor_id: "visitor-1",
              device_id: "device-1",
              expires_at: new Date(Date.now() + 86400000).toISOString(),
              session_revoked: null,
              device_revoked: null
            };
          }
        };
      }
    };
  }
};
const workerEnv = {
  AI: { async run() { return {}; } },
  DB: fakeDb,
  TURNSTILE_SECRET: "turnstile-test",
  ECHO_SESSION_SECRET: "session-test-secret",
  EVOLUTION_REPORT_URL: env.EVOLUTION_REPORT_URL,
  EVOLUTION_INGEST_SECRET: secret,
  EVOLUTION: env.EVOLUTION
};
const unauthenticated = await worker.fetch(new Request(
  "https://echo-api.example/evolution/repair-status?commitSha=" + commitSha
), workerEnv);
assert.equal(unauthenticated.status, 401);

const authenticated = await worker.fetch(new Request(
  "https://echo-api.example/evolution/repair-status?commitSha=" + commitSha,
  { headers: { Authorization: "Bearer " + "session-token-that-is-long-enough" } }
), workerEnv);
assert.equal(authenticated.status, 200);
const authenticatedBody = await authenticated.json();
assert.equal(authenticatedBody.repairStatus.status, "pending");

const authenticatedPr = await worker.fetch(new Request(
  "https://echo-api.example/evolution/repair-status?pullRequestNumber=41",
  { headers: { Authorization: "Bearer " + "session-token-that-is-long-enough" } }
), workerEnv);
assert.equal(authenticatedPr.status, 200);
const authenticatedPrBody = await authenticatedPr.json();
assert.equal(authenticatedPrBody.repairStatus.status, "pending");
assert.equal(authenticatedPrBody.repairStatus.pullRequestNumber, 41);

console.log("ECHO repair-status bridge and authenticated route tests passed.");
