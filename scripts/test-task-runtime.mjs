import assert from "node:assert/strict";
import {createTaskPlan,transitionTaskStep,executeTaskPlan,buildTaskExecutionInstruction} from "../src/brain/task-runtime.js";

const plan=createTaskPlan({goal:"بناء ميزة",intent:"software_development"});
assert.equal(plan.status,"planned");
assert.equal(plan.automaticExecution,false);
assert.equal(plan.schemaVersion,"1.1");
assert.ok(plan.steps.length<=8);
assert.ok(plan.steps[1].dependsOn.includes("step-1"));
assert.ok(plan.steps.every(step=>step.expectedOutput&&step.verificationCriterion));
assert.throws(()=>transitionTaskStep(plan,"step-2","running"),/dependencies are not complete/);
const started=transitionTaskStep(plan,"step-1","running");
assert.equal(started.status,"running");
assert.equal(started.steps[0].attempts,1);
const completed=transitionTaskStep(started,"step-1","completed",{result:"تم الفحص"});
assert.equal(completed.completedSteps,1);
assert.throws(()=>transitionTaskStep(completed,"step-1","running"),/Invalid task step transition/);
const next=transitionTaskStep(completed,"step-2","running");
assert.equal(next.steps[1].status,"running");

const blocked=await executeTaskPlan(createTaskPlan({goal:"إجراء",intent:"device_action",steps:[{key:"click",title:"نقرة",capability:"device_action",requiresApproval:true}]}),{handlers:{device_action:async()=>"clicked"},allowedCapabilities:["device_action"]});
assert.equal(blocked.steps[0].status,"blocked");

let ran=0;
const allowed=await executeTaskPlan(createTaskPlan({goal:"حساب",intent:"calculation",steps:[{key:"calc",title:"حساب",capability:"calculator",maxRetries:0}]}),{handlers:{calculator:async()=>{ran++;return {value:42};}},allowedCapabilities:["calculator"]});
assert.equal(ran,1);
assert.equal(allowed.status,"completed");
assert.equal(allowed.steps[0].attempts,1);

const denied=await executeTaskPlan(createTaskPlan({goal:"مرفوض",steps:[{key:"shell",title:"أمر",capability:"shell"}]}),{handlers:{shell:async()=>{throw Error("must not run");}},allowedCapabilities:[]});
assert.equal(denied.steps[0].status,"blocked");

let attempts=0;
const recovered=await executeTaskPlan(createTaskPlan({goal:"تعاف",steps:[{key:"recover",title:"خطوة قابلة لإعادة المحاولة",capability:"recover",maxRetries:1}]}),{
  handlers:{recover:async()=>{attempts++;if(attempts===1)throw Error("temporary");return "recovered";}},
  allowedCapabilities:["recover"],
  maxRetries:1
});
assert.equal(attempts,2);
assert.equal(recovered.status,"completed");
assert.equal(recovered.steps[0].attempts,2);

let failedAttempts=0;
const failed=await executeTaskPlan(createTaskPlan({goal:"فشل",steps:[{key:"fail",title:"خطوة تفشل",capability:"fail",maxRetries:1}]}),{
  handlers:{fail:async()=>{failedAttempts++;throw Error("persistent");}},
  allowedCapabilities:["fail"],
  maxRetries:1
});
assert.equal(failedAttempts,2);
assert.equal(failed.steps[0].status,"failed");
assert.equal(failed.steps[0].attempts,2);

const instruction=buildTaskExecutionInstruction(plan);
assert.ok(instruction.includes("معيار تحقق"));
assert.ok(instruction.includes("لا تحاكِ التنفيذ"));
console.log("ECHO bounded multi-step planner and task runtime tests passed.");

import {createDynamicTaskPlan} from "../src/brain/task-runtime.js";

const dynamicResearch=createDynamicTaskPlan({
  goal:"ابحث عن أحدث حلول التخزين\n- قارن الأسعار\n- راجع الأمان",
  intent:"research",
  webSearchEnabled:true,
  explicitReview:true,
  availableCapabilities:["web_search","model_reasoning"]
});
assert.equal(dynamicResearch.schemaVersion,"1.2");
assert.equal(dynamicResearch.strategy,"adaptive_request_specific_plan");
assert.equal(dynamicResearch.planner.mode,"adaptive_signal_plus_model_refinement");
assert.ok(dynamicResearch.steps.some(step=>step.key==="collect"&&step.capabilityAvailability==="available"));
assert.ok(dynamicResearch.steps.some(step=>step.key==="cross_check"));
assert.ok(dynamicResearch.steps.some(step=>step.key.startsWith("deliverable-")));
assert.ok(dynamicResearch.steps.length<=8);

const noSearch=createDynamicTaskPlan({goal:"ابحث عن موضوع",intent:"research",webSearchEnabled:false,availableCapabilities:["model_reasoning"]});
assert.equal(noSearch.steps.find(step=>step.key==="collect").capabilityAvailability,"unavailable");
assert.notDeepEqual(dynamicResearch.steps.map(step=>step.key),noSearch.steps.map(step=>step.key));

const filePlan=createDynamicTaskPlan({goal:"حلل الملف",intent:"file_analysis",attachmentCount:2,availableCapabilities:["file_reader","model_reasoning"]});
assert.ok(filePlan.steps.some(step=>step.key==="extract"));
assert.equal(filePlan.planner.signals.attachmentCount,2);

const mixedPlan=createDynamicTaskPlan({goal:"اشرح السؤال",intent:"general_question",attachmentCount:1,availableCapabilities:["file_reader","model_reasoning"]});
assert.ok(mixedPlan.steps.some(step=>step.key==="attachment_context"));

const imagePlan=createDynamicTaskPlan({goal:"ما الموجود في الصورة؟",intent:"image_understanding",imageCount:1,availableCapabilities:["image_analysis","model_reasoning"]});
assert.ok(imagePlan.steps.some(step=>step.key==="analyze"&&step.capability==="image_analysis"));

const codePlan=createDynamicTaskPlan({goal:"عدل الكود واختبره",intent:"software_development",availableCapabilities:["model_reasoning"]});
assert.equal(codePlan.steps.find(step=>step.key==="implement").capabilityAvailability,"unavailable");
assert.equal(codePlan.steps.find(step=>step.key==="test").capabilityAvailability,"unavailable");

console.log("ECHO adaptive request-specific planning tests passed.");
