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

// Operational telemetry must remain content-free and expose end-to-end timings.
assert.ok(workerSource.includes('function emitOperationalMetric(event, fields = {})'), "Structured operational telemetry helper is required.");
assert.ok(workerSource.includes('"ECHO_METRIC " + JSON.stringify(metric)'), "Telemetry must use a stable searchable log prefix.");
assert.ok(workerSource.includes('emitOperationalMetric("chat_context_ready"'), "Context-stage metrics are required.");
assert.ok(workerSource.includes('emitOperationalMetric("generation_completed"'), "Generation success metrics are required.");
assert.ok(workerSource.includes('emitOperationalMetric("generation_failed"'), "Generation failure metrics are required.");
assert.ok(workerSource.includes('emitOperationalMetric("stream_completed"'), "Streaming completion metrics are required.");
assert.ok(workerSource.includes('firstTokenEndToEndMs=Date.now()-requestStartedAt'), "Streaming first-token timing must include provider setup.");
assert.ok(workerSource.includes('selectedModel'), "Telemetry must identify the model that actually answered.");
assert.ok(workerSource.includes('fallbackCount: Math.max(0, modelAttempts - 1)'), "Telemetry must expose model fallback count.");
assert.ok(!/emitOperationalMetric\("[^"]+",\s*\{[^}]*\b(?:userText|finalReply|visitorId|conversationId|prompt|reply)\s*:/s.test(workerSource), "Telemetry must not receive user content or identifiers.");
assert.ok(workerSource.includes('"google/gemini-3.8-flash-lite-tts"'), "Gemini cloud TTS model must be available.");
assert.ok(workerSource.includes("async function synthesizeWithGeminiCloudTts"), "Cloud TTS synthesis handler is required.");
assert.ok(workerSource.includes("decodeCloudTtsAudio"), "Cloud TTS audio payload must be decoded server-side.");
assert.ok(workerSource.includes('id: "gemini_cloud_tts"'), "Voice provider discovery must expose Gemini cloud TTS.");
assert.ok(workerSource.includes("synthesizeWithElevenLabs({ env, text, language: locale })"), "ElevenLabs must remain an optional cloud fallback.");
assert.ok(workerSource.includes("text.length > 1800"), "TTS requests must have a bounded per-chunk text size.");


console.log("ECHO model-router regression tests passed.");
