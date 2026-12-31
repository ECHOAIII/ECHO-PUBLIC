import assert from "node:assert/strict";
import { evaluateInitiative, shouldInspectTaskCheckpoint } from "../src/brain/initiative-engine.mjs";

const now=Date.parse("2026-12-31T12:00:00.000Z");
const recent={identity:"ECHO",goals:[{id:"g1",title:"تطوير ECHO ليصبح مساعدًا مستقلًا",status:"active",createdAt:"2026-12-20T12:00:00.000Z",updatedAt:"2026-12-30T12:00:00.000Z"}]};
assert.equal(shouldInspectTaskCheckpoint(recent,"كمل"),true);
const continuation=evaluateInitiative({state:recent,userText:"كمل",now});
assert.equal(continuation.mode,"continue");
assert.equal(continuation.continuationGoal.title,"تطوير ECHO ليصبح مساعدًا مستقلًا");
assert.ok(continuation.instruction.includes("لا تعدّل قاعدة البيانات"));

const ambiguous={identity:"ECHO",goals:[
 {id:"g1",title:"تطوير ECHO",status:"active",updatedAt:"2026-12-30T12:00:00.000Z"},
 {id:"g2",title:"تعلم Java",status:"active",updatedAt:"2026-12-30T12:00:00.000Z"}
]};
const unclear=evaluateInitiative({state:ambiguous,userText:"اكمل",now});
assert.equal(unclear.continuationGoal,null);
assert.equal(unclear.selectedGoals.length,2);
assert.ok(unclear.instruction.includes("عدة أهداف نشطة"));
const chosen=evaluateInitiative({state:ambiguous,userText:"كمل تطوير ECHO",now});
assert.equal(chosen.continuationGoal.title,"تطوير ECHO");

const stale={identity:"ECHO",goals:[{id:"old",title:"تطوير منصة ECHO",status:"active",createdAt:"2026-12-01T00:00:00.000Z",updatedAt:"2026-12-01T00:00:00.000Z"}]};
const staleReview=evaluateInitiative({state:stale,userText:"راجع أهدافي",now});
assert.equal(staleReview.needsReviewGoals.length,1);
assert.ok(staleReview.instruction.includes("لا يثبت التعطل"));

const blocked=evaluateInitiative({
 state:recent,userText:"كمل تطوير ECHO",now,
 lastTask:{taskId:"task-1",goal:"تطوير ECHO ليصبح مساعدًا مستقلًا",status:"failed",steps:[{title:"نشر Worker",status:"failed",error:"deploy failed"}]}
});
assert.equal(blocked.blockedTask.taskId,"task-1");
assert.ok(blocked.instruction.includes("deploy failed"));

const unrelated=evaluateInitiative({state:recent,userText:"ما عاصمة فرنسا؟",now});
assert.equal(unrelated.mode,"observe");
assert.equal(unrelated.instruction,"");
assert.equal(unrelated.needsReviewGoals.length,0);

const noGoals=evaluateInitiative({state:null,userText:"اكمل",now});
assert.equal(noGoals.mode,"inactive");
assert.equal(noGoals.instruction,"");
console.log("ECHO proactive initiative engine tests passed.");
