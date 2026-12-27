import assert from "node:assert/strict";
import { planAgentTeam, buildAgentInstruction } from "../src/brain/agent-orchestrator.js";
import { planCognition } from "../src/brain/orchestrator.js";

const coding = planAgentTeam(planCognition({ text: "اكتب كود JavaScript مع اختبارات" }));
assert.ok(coding.roles.includes("programmer"));
assert.ok(coding.roles.includes("reviewer"));
assert.equal(coding.mode, "single_model_multi_role");
assert.equal(coding.independentModelCalls, 1);

const research = planAgentTeam(planCognition({ text: "ابحث عن مصادر علمية موثوقة" }));
assert.ok(research.roles.includes("researcher"));

const file = planAgentTeam(planCognition({ text: "لخص الملف", attachmentCount: 1 }));
assert.ok(file.roles.includes("document"));

const vision = planAgentTeam(planCognition({ text: "حلل الصورة", imageCount: 1 }));
assert.ok(vision.roles.includes("vision"));

const device = planAgentTeam(planCognition({ text: "افتح المتصفح على الجهاز" }));
assert.ok(device.roles.includes("device_safety"));

const calculation = planAgentTeam(planCognition({ text: "احسب 25 في 4" }));
assert.ok(calculation.roles.includes("calculator"));

const instruction = buildAgentInstruction(coding);
assert.ok(instruction.includes("متخصص البرمجة"));
assert.ok(instruction.includes("استدعاء نموذج واحد"));

const unknown = buildAgentInstruction({ roles: ["evil_role", "coordinator"] });
assert.ok(!unknown.includes("evil_role"));
assert.ok(unknown.includes("منسق المهمة"));


import { shouldRunAgentReview, buildAgentReviewConversation } from "../src/brain/agent-orchestrator.js";

assert.equal(shouldRunAgentReview({
  cognitionPlan: { complexity: "high" },
  agentPlan: { roles: ["coordinator", "reviewer"] }
}), true);
assert.equal(shouldRunAgentReview({
  voiceMode: true,
  cognitionPlan: { complexity: "high" },
  agentPlan: { roles: ["reviewer"] }
}), false);
assert.equal(shouldRunAgentReview({
  cognitionPlan: { complexity: "medium" },
  agentPlan: { roles: ["reviewer"] }
}), false);
assert.equal(shouldRunAgentReview({
  cognitionPlan: { complexity: "high" },
  agentPlan: { roles: ["coordinator"] }
}), false);

const reviewInput = buildAgentReviewConversation(
  [{ role: "system", content: "system" }, { role: "user", content: "question" }],
  "draft answer"
);
assert.equal(reviewInput.length, 4);
assert.equal(reviewInput[2].content, "draft answer");
assert.ok(reviewInput[3].content.includes("مراجع مستقل"));
assert.ok(reviewInput[3].content.includes("لا تضف حقائق"));

console.log("ECHO specialist agent orchestration tests passed.");
