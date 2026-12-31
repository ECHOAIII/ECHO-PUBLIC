import assert from "node:assert/strict";
import { advanceEntityLifecycle, buildEntityLifecycleInstruction, extractGoalEvent } from "../src/brain/entity-lifecycle.mjs";
import { planCognition, buildCognitionInstruction } from "../src/brain/orchestrator.js";
import { saveOwnedEntityState, getOwnedEntityState } from "../src/brain/task-store.js";


const goalCreate = extractGoalEvent("هدفي طويل المدى: تطوير ECHO ليصبح مساعدًا مستقلًا ومستمرًا");
assert.equal(goalCreate.action,"create");
const withGoal = advanceEntityLifecycle(null,{type:"turn_started",intent:"planning",goalEvent:goalCreate,at:"2026-12-31T20:00:00.000Z"});
assert.equal(withGoal.goals.length,1);
assert.equal(withGoal.goals[0].status,"active");
assert.ok(buildEntityLifecycleInstruction(withGoal).includes("تطوير ECHO"));
const pause = extractGoalEvent("أوقف الهدف: تطوير ECHO ليصبح مساعدًا مستقلًا ومستمرًا");
assert.equal(pause.action,"pause");
const paused = advanceEntityLifecycle(withGoal,{type:"turn_started",intent:"general_question",goalEvent:pause});
assert.equal(paused.goals[0].status,"paused");
const resume = extractGoalEvent("استأنف الهدف: تطوير ECHO ليصبح مساعدًا مستقلًا ومستمرًا");
assert.equal(resume.action,"resume");
const resumed = advanceEntityLifecycle(paused,{type:"turn_started",intent:"general_question",goalEvent:resume});
assert.equal(resumed.goals[0].status,"active");
const complete = extractGoalEvent("أنهيت الهدف: تطوير ECHO ليصبح مساعدًا مستقلًا ومستمرًا");
const completed = advanceEntityLifecycle(resumed,{type:"turn_started",intent:"general_question",goalEvent:complete});
assert.equal(completed.goals[0].status,"completed");

const stablePreference = advanceEntityLifecycle(null,{
  type:"turn_started",
  intent:"general_question",
  userText:"من دلوقتي رد عليا بالمصري ودايما اشرح من الصفر وباختصار"
});
assert.deepEqual(stablePreference.preferences,{
  language:"egyptian_arabic",
  responseLength:"brief",
  explanationLevel:"beginner"
});
assert.ok(buildEntityLifecycleInstruction(stablePreference).includes("egyptian_arabic"));
const oneTimePreference = advanceEntityLifecycle(null,{
  type:"turn_started",
  intent:"general_question",
  userText:"اختصر الإجابة دي"
});
assert.deepEqual(oneTimePreference.preferences,{});
const preferenceUpdated = advanceEntityLifecycle(stablePreference,{
  type:"turn_started",
  intent:"general_question",
  userText:"From now on, always answer in English and be detailed"
});
assert.equal(preferenceUpdated.preferences.language,"english");
assert.equal(preferenceUpdated.preferences.responseLength,"detailed");
assert.equal(preferenceUpdated.preferences.explanationLevel,"beginner");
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
assert.equal(loaded.goals.length,0);
assert.ok(calls[0].sql.includes("background_jobs"));
assert.ok(calls[0].sql.includes("ON CONFLICT(job_id)"));
assert.ok(!calls[0].sql.toLowerCase().includes("create table"));
console.log("ECHO persistent entity lifecycle tests passed.");
