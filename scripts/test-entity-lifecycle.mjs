import assert from "node:assert/strict";
import { advanceEntityLifecycle, buildEntityLifecycleInstruction } from "../src/brain/entity-lifecycle.mjs";
import { planCognition, buildCognitionInstruction } from "../src/brain/orchestrator.js";
import { saveOwnedEntityState, getOwnedEntityState } from "../src/brain/task-store.js";

const first = advanceEntityLifecycle(null,{type:"turn_started",intent:"planning",at:"2026-12-31T20:00:00.000Z"});
assert.equal(first.identity,"ECHO");
assert.equal(first.turnCount,1);
assert.deepEqual(first.recentIntents,["planning"]);
const next = advanceEntityLifecycle(first,{type:"turn_started",intent:"software_development",taskId:"task-1",at:"2026-12-31T20:01:00.000Z"});
assert.equal(next.turnCount,2);
assert.deepEqual(next.recentTaskIds,["task-1"]);
assert.ok(buildEntityLifecycleInstruction(next).includes("عدد الأدوار المسجلة: 2"));
const plan = planCognition({text:"كمل تطوير المشروع",priorEntityState:next,memoryConsent:true});
assert.equal(plan.entity.lifecycleState.turnCount,3);
assert.ok(buildCognitionInstruction(plan).includes("ECHO LIFECYCLE CONTINUITY"));

const calls=[];
let stored=null;
const fakeDB={prepare(sql){return {bind(...args){return {
 async run(){calls.push({kind:"run",sql,args});stored={payload_json:args[3]};return {success:true,meta:{changes:1}};},
 async first(){calls.push({kind:"first",sql,args});return stored;}
};}};}};
const env={DB:fakeDB};
const saved=await saveOwnedEntityState(env,"visitor-123",next);
assert.equal(saved.saved,true);
const loaded=await getOwnedEntityState(env,"visitor-123");
assert.equal(loaded.turnCount,2);
assert.ok(calls[0].sql.includes("background_jobs"));
assert.ok(calls[0].sql.includes("ON CONFLICT(job_id)"));
assert.ok(!calls[0].sql.toLowerCase().includes("create table"));
console.log("ECHO persistent entity lifecycle tests passed.");
