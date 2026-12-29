import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  getReasoningEffort,
  getModelRoutingText,
  classifyModelTask,
  selectModelRoute,
  getModelRequestOptions,
  isGlobalQuotaError,
  extractModelReply
} from "../worker-cloudflare-editor.js";

assert.equal(getReasoningEffort("ما عاصمة مصر؟"), "medium");
assert.equal(getReasoningEffort("حلل الكود واكتشف الخطأ"), "high");
assert.equal(getModelRoutingText([{ text: "اكتب " }, { text: "برنامج" }]), "اكتب  برنامج");

const arabicTags = classifyModelTask("اشرح لي هذا الموضوع باختصار");
assert.equal(arabicTags.has("arabic"), true);
assert.equal(arabicTags.has("fast"), true);

const imageTags = classifyModelTask([
  { type: "text", text: "ما الموجود هنا؟" },
  { type: "image", image_url: "data:image/png;base64,AA==" }
]);
assert.equal(imageTags.has("vision"), true);

const codeRoute = selectModelRoute("اكتب كود JavaScript");
assert.equal(codeRoute.task.includes("code"), true);
assert.equal(codeRoute.primary, "@cf/qwen/qwen2.5-coder-32b-instruct");
assert.equal(new Set(codeRoute.models).size, codeRoute.models.length);
assert.ok(codeRoute.models.length <= 3, "Model fallback chain must stay bounded to protect response latency.");

const voiceRoute = selectModelRoute("اشرح لي بسرعة", true);
assert.equal(voiceRoute.task, "voice_fast");
assert.equal(voiceRoute.tier, "fast_response");
assert.equal(voiceRoute.reasoningEffort, "low");
assert.equal(voiceRoute.primary, "@cf/zai-org/glm-4.7-flash");
assert.equal(voiceRoute.models[0], voiceRoute.primary);
assert.ok(voiceRoute.models.length <= 3, "Voice route must keep a short fallback chain.");

const conversation = [{ role: "user", content: "مرحبا" }];
const voiceOptions = getModelRequestOptions(
  "@cf/zai-org/glm-4.7-flash",
  conversation,
  "high",
  true
);
assert.equal(voiceOptions.max_completion_tokens, 1024);
assert.equal(voiceOptions.reasoning_effort, "low");
assert.equal(voiceOptions.chat_template_kwargs.enable_thinking, false);

const normalOptions = getModelRequestOptions(
  "@cf/zai-org/glm-4.7-flash",
  conversation,
  "medium",
  false
);
assert.equal(normalOptions.max_completion_tokens, 4096);
assert.equal(normalOptions.chat_template_kwargs.enable_thinking, false);

const deepOptions = getModelRequestOptions(
  "@cf/zai-org/glm-4.7-flash",
  conversation,
  "high",
  false
);
assert.equal(deepOptions.max_completion_tokens, 8192);
assert.equal(deepOptions.chat_template_kwargs.enable_thinking, true);

const fallbackOptions = getModelRequestOptions(
  "@cf/openai/gpt-oss-20b",
  conversation,
  "low",
  true
);
assert.equal(fallbackOptions.max_tokens, 1024);

assert.equal(isGlobalQuotaError(new Error("Daily neuron quota exceeded")), true);
assert.equal(isGlobalQuotaError(new Error("Temporary network timeout")), false);
assert.equal(extractModelReply({ choices: [{ message: { content: "hello" } }] }), "hello");
assert.equal(extractModelReply({ response: "fallback" }), "fallback");

const workerSource = readFileSync(fileURLToPath(new URL("../worker-cloudflare-editor.js", import.meta.url)), "utf8");
assert.ok(workerSource.includes("options.enableSpecialists === true"), "JSON specialist fan-out must be opt-in.");
assert.ok(workerSource.includes('env.ECHO_ENABLE_SPECIALISTS === "true" && streamSpecialistRoles.length'), "Streaming specialist fan-out must be opt-in.");
assert.ok(workerSource.includes("options.enableQualityReview === true"), "Second-pass quality review must be opt-in.");
assert.ok(workerSource.includes("[...new Set([...preferredIds, ...remainingIds])].slice(0, 3)"), "Fallback chain must be capped at three models.");

console.log("ECHO model-router regression tests passed.");
