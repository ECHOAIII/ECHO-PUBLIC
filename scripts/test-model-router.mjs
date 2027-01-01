import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  getReasoningEffort,
  getModelRoutingText,
  classifyModelTask,
  getCentralRouteTask,
  getPreferredCapabilityModelIds,
  selectModelRoute,
  getModelRequestOptions,
  isGlobalQuotaError,
  classifyModelGenerationFailure,
  extractModelReply,
  resolveCentralModelRoute,
  generateWithGeminiFallback,
  generateWithGroqFallback,
  generateWithOpenRouterFallback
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

const fileTags = classifyModelTask("حلل ملف PDF وملف Excel");
assert.equal(fileTags.has("files"), true);
const translationTags = classifyModelTask("ترجم هذا النص إلى الإنجليزية");
assert.equal(translationTags.has("translation"), true);
const teachingTags = classifyModelTask("علمني Java خطوة بخطوة");
assert.equal(teachingTags.has("teaching"), true);
const planningTags = classifyModelTask("ضع خطة وجدول للمشروع");
assert.equal(planningTags.has("planning"), true);
const dataTags = classifyModelTask("حلل بيانات وإحصائيات المبيعات");
assert.equal(dataTags.has("data"), true);

assert.equal(getCentralRouteTask("استخرج محتويات ملف PDF"), "files");
assert.equal(getCentralRouteTask("حلل بيانات وإحصائيات المبيعات"), "data");
assert.equal(getCentralRouteTask("علمني Java خطوة بخطوة"), "teaching");
assert.equal(getCentralRouteTask("ترجم هذا النص إلى الإنجليزية"), "translation");
assert.equal(getCentralRouteTask("ضع خطة وجدول للمشروع"), "planning");

const mixedPreferences = getPreferredCapabilityModelIds(new Set(["files", "code"]));
assert.equal(mixedPreferences[0], "@cf/qwen/qwen2.5-coder-32b-instruct");
assert.equal(mixedPreferences.includes("@cf/openai/gpt-oss-120b"), true);
assert.equal(new Set(mixedPreferences).size, mixedPreferences.length);
const mixedRoute = selectModelRoute("اكتب كود JavaScript لتحليل ملف PDF");
assert.equal(mixedRoute.primary, "@cf/qwen/qwen2.5-coder-32b-instruct");
assert.ok(mixedRoute.models.length <= 3);

const fileRoute = selectModelRoute("استخرج محتويات ملف PDF وملف Excel");
assert.equal(fileRoute.primary, "@cf/google/gemma-4-26b-a4b-it");
const dataRoute = selectModelRoute("حلل بيانات وإحصائيات المبيعات");
assert.equal(dataRoute.primary, "@cf/qwen/qwen2.5-coder-32b-instruct");
const teachingRoute = selectModelRoute("علمني Java خطوة بخطوة");
assert.equal(teachingRoute.primary, "@cf/zai-org/glm-4.7-flash");
const translationRoute = selectModelRoute("ترجم هذا النص إلى الإنجليزية");
assert.equal(translationRoute.primary, "@cf/zai-org/glm-4.7-flash");
const planningRoute = selectModelRoute("ضع خطة وجدول للمشروع");
assert.equal(planningRoute.primary, "@cf/google/gemma-4-26b-a4b-it");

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

const gemmaDeepOptions = getModelRequestOptions(
  "@cf/google/gemma-4-26b-a4b-it",
  conversation,
  "high",
  false
);
assert.equal(gemmaDeepOptions.chat_template_kwargs.enable_thinking, true);
assert.equal(gemmaDeepOptions.chat_template_kwargs.clear_thinking, true);
assert.equal(gemmaDeepOptions.max_completion_tokens, 8192);

const gemmaFastOptions = getModelRequestOptions(
  "@cf/google/gemma-4-26b-a4b-it",
  conversation,
  "medium",
  false
);
assert.equal(gemmaFastOptions.chat_template_kwargs.enable_thinking, false);

const qwenDeepOptions = getModelRequestOptions(
  "@cf/qwen/qwen3.8-27b",
  conversation,
  "high",
  false
);
assert.equal(qwenDeepOptions.reasoning_effort, "xhigh");
assert.equal(qwenDeepOptions.max_completion_tokens, 8192);

const qwenFastOptions = getModelRequestOptions(
  "@cf/qwen/qwen3.8-27b",
  conversation,
  "low",
  false
);
assert.equal(qwenFastOptions.reasoning_effort, "low");

assert.equal(isGlobalQuotaError(new Error("Daily neuron quota exceeded")), true);
assert.equal(isGlobalQuotaError(new Error("Temporary network timeout")), false);
const quotaFailure = classifyModelGenerationFailure({ candidateCount: 3, quotaExhausted: true });
assert.equal(quotaFailure.code, "workers_ai_daily_quota_exhausted");
assert.equal(quotaFailure.status, 429);
assert.match(quotaFailure.message, /الحصة المجانية اليومية/);
const emptyRouteFailure = classifyModelGenerationFailure({ candidateCount: 0 });
assert.equal(emptyRouteFailure.code, "no_eligible_model_route");
assert.equal(emptyRouteFailure.status, 503);
const emptyModelFailure = classifyModelGenerationFailure({ candidateCount: 3 });
assert.equal(emptyModelFailure.code, "models_returned_no_usable_text");
assert.equal(emptyModelFailure.status, 502);
assert.equal(extractModelReply({ choices: [{ message: { content: "hello" } }] }), "hello");
assert.equal(extractModelReply({ response: "fallback" }), "fallback");

assert.equal(await generateWithGeminiFallback({}, conversation), "", "Gemini fallback must remain inactive without its API key.");
let geminiRequest = null;
const geminiFallbackReply = await generateWithGeminiFallback(
  { GEMINI_API_KEY: "test-key" },
  [
    { role: "system", content: "System rules" },
    { role: "user", content: "مرحبا" },
    { role: "assistant", content: "أهلاً" },
    { role: "user", content: "كيف حالك؟" }
  ],
  {
    fetchImpl: async (url, init) => {
      geminiRequest = { url, init, body: JSON.parse(init.body) };
      return Response.json({
        candidates: [{ content: { parts: [{ text: "أنا بخير، شكرًا لسؤالك." }] } }]
      });
    }
  }
);
assert.equal(geminiFallbackReply, "أنا بخير، شكرًا لسؤالك.");
assert.match(geminiRequest.url, /generativelanguage\.googleapis\.com/);
assert.equal(geminiRequest.init.headers["x-goog-api-key"], "test-key");
assert.equal(geminiRequest.body.systemInstruction.parts[0].text, "System rules");
assert.deepEqual(geminiRequest.body.contents.map(item => item.role), ["user", "model", "user"]);
assert.ok(geminiRequest.body.generationConfig.maxOutputTokens > 0);
const failedGeminiFallback = await generateWithGeminiFallback(
  { GEMINI_API_KEY: "test-key" },
  conversation,
  { fetchImpl: async () => new Response("{}", { status: 429 }) }
);
assert.equal(failedGeminiFallback, "", "Gemini quota or provider errors must fail safely without fabricated output.");
let geminiDiagnostic = null;
let normalizedGeminiBody = null;
const normalizedGeminiReply = await generateWithGeminiFallback(
  { GEMINI_API_KEY: "test-key" },
  [
    { role: "system", content: "Rules" },
    { role: "user", content: "First user part" },
    { role: "user", content: "Second user part" }
  ],
  {
    onDiagnostic: value => { geminiDiagnostic = value; },
    fetchImpl: async (_url, init) => {
      normalizedGeminiBody = JSON.parse(init.body);
      return Response.json({ candidates: [{ content: { parts: [{ text: "Normalized response" }] } }] });
    }
  }
);
assert.equal(normalizedGeminiReply, "Normalized response");
assert.deepEqual(normalizedGeminiBody.contents.map(item => item.role), ["user"]);
assert.ok(normalizedGeminiBody.contents[0].parts[0].text.includes("First user part") && normalizedGeminiBody.contents[0].parts[0].text.includes("Second user part"));
assert.equal(geminiDiagnostic.reason, "ok");
let rejectedGeminiDiagnostic = null;
await generateWithGeminiFallback(
  { GEMINI_API_KEY: "test-key" },
  conversation,
  {
    onDiagnostic: value => { rejectedGeminiDiagnostic = value; },
    fetchImpl: async () => Response.json({ error: { status: "PERMISSION_DENIED", message: "API key rejected" } }, { status: 403 })
  }
);
assert.equal(rejectedGeminiDiagnostic.reason, "http_error");
assert.equal(rejectedGeminiDiagnostic.status, 403);
assert.equal(rejectedGeminiDiagnostic.googleStatus, "PERMISSION_DENIED");


assert.equal(await generateWithGroqFallback({}, conversation), "", "Groq fallback must remain inactive without its API key.");
let groqRequest = null;
let groqDiagnostic = null;
const groqFallbackReply = await generateWithGroqFallback(
  { GROQ_API_KEY: "test-groq-key" },
  [
    { role: "system", content: "System rules" },
    { role: "user", content: "مرحبا" },
    { role: "assistant", content: "أهلاً" },
    { role: "user", content: "كيف حالك؟" }
  ],
  {
    onDiagnostic: value => { groqDiagnostic = value; },
    fetchImpl: async (url, init) => {
      groqRequest = { url, init, body: JSON.parse(init.body) };
      return Response.json({ choices: [{ message: { content: "أنا بخير، شكرًا لك." } }] });
    }
  }
);
assert.equal(groqFallbackReply, "أنا بخير، شكرًا لك.");
assert.equal(groqRequest.url, "https://api.groq.com/openai/v1/chat/completions");
assert.equal(groqRequest.init.headers.Authorization, "Bearer test-groq-key");
assert.equal(groqRequest.body.model, "openai/gpt-oss-120b");
assert.deepEqual(groqRequest.body.messages.map(item => item.role), ["system", "user", "assistant", "user"]);
assert.equal(groqDiagnostic.reason, "ok");
assert.ok(new TextEncoder().encode(groqRequest.init.body).byteLength <= 96 * 1024, "Groq request must stay below the bounded payload size.");
let oversizedGroqRequest = null;
const oversizedHistory = [
  { role: "system", content: "Keep the essential system rules." },
  ...Array.from({ length: 24 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: "سجل قديم ".repeat(5000) + index })),
  { role: "user", content: "هذا هو السؤال الأحدث ويجب الاحتفاظ به." }
];
const compactedGroqReply = await generateWithGroqFallback(
  { GROQ_API_KEY: "test-groq-key" },
  oversizedHistory,
  {
    fetchImpl: async (url, init) => {
      oversizedGroqRequest = JSON.parse(init.body);
      return Response.json({ choices: [{ message: { content: "تم." } }] });
    }
  }
);
assert.equal(compactedGroqReply, "تم.");
assert.ok(new TextEncoder().encode(JSON.stringify(oversizedGroqRequest)).byteLength <= 96 * 1024, "Oversized history must be compacted before calling Groq.");
assert.equal(oversizedGroqRequest.messages.at(-1).content, "هذا هو السؤال الأحدث ويجب الاحتفاظ به.");
let failedGroqDiagnostic = null;
const failedGroqReply = await generateWithGroqFallback(
  { GROQ_API_KEY: "test-groq-key" },
  conversation,
  {
    onDiagnostic: value => { failedGroqDiagnostic = value; },
    fetchImpl: async () => Response.json({ error: { code: "rate_limit_exceeded" } }, { status: 429 })
  }
);
assert.equal(failedGroqReply, "", "Groq quota errors must fail safely without fabricated output.");
assert.equal(failedGroqDiagnostic.reason, "http_error");
assert.equal(failedGroqDiagnostic.status, 429);


assert.equal(await generateWithOpenRouterFallback({}, conversation), "", "OpenRouter fallback must remain inactive without its API key.");
let openRouterRequest = null;
let openRouterDiagnostic = null;
const openRouterReply = await generateWithOpenRouterFallback(
  { OPENROUTER_API_KEY: "test-openrouter-key" },
  [
    { role: "system", content: "System rules" },
    { role: "user", content: "مرحبا" },
    { role: "assistant", content: "أهلاً" },
    { role: "user", content: "كيف حالك؟" }
  ],
  {
    onDiagnostic: value => { openRouterDiagnostic = value; },
    fetchImpl: async (url, init) => {
      openRouterRequest = { url, init, body: JSON.parse(init.body) };
      return Response.json({ choices: [{ message: { content: "أنا بخير." } }] });
    }
  }
);
assert.equal(openRouterReply, "أنا بخير.");
assert.equal(openRouterRequest.url, "https://openrouter.ai/api/v1/chat/completions");
assert.equal(openRouterRequest.init.headers.Authorization, "Bearer test-openrouter-key");
assert.equal(openRouterRequest.body.model, "openrouter/free");
assert.equal(openRouterRequest.body.provider.allow_fallbacks, false, "OpenRouter must not route this free fallback to paid providers.");
assert.deepEqual(openRouterRequest.body.messages.map(item => item.role), ["system", "user", "assistant", "user"]);
assert.equal(openRouterDiagnostic.reason, "ok");
let failedOpenRouterDiagnostic = null;
const failedOpenRouterReply = await generateWithOpenRouterFallback(
  { OPENROUTER_API_KEY: "test-openrouter-key" },
  conversation,
  {
    onDiagnostic: value => { failedOpenRouterDiagnostic = value; },
    fetchImpl: async () => Response.json({ error: { code: 429, message: "rate limit" } }, { status: 429 })
  }
);
assert.equal(failedOpenRouterReply, "");
assert.equal(failedOpenRouterDiagnostic.reason, "http_error");
assert.equal(failedOpenRouterDiagnostic.status, 429);

const workerSource = readFileSync(fileURLToPath(new URL("../worker-cloudflare-editor.js", import.meta.url)), "utf8");
assert.ok(workerSource.includes('const automaticSpecialistReview = env.ECHO_ENABLE_SPECIALISTS === "true" && !voiceMode') && workerSource.includes('cognitionPlan.complexity === "high"'), "Specialist fan-out must be explicitly enabled to protect first-token latency.");
assert.ok(workerSource.includes('env.ECHO_ENABLE_SPECIALISTS === "true" && streamSpecialistRoles.length'), "Streaming specialist fan-out must be opt-in.");
assert.ok(workerSource.includes("options.enableQualityReview === true"), "Second-pass quality review must be opt-in.");
assert.ok(workerSource.includes("rankCapabilityModels(MODEL_REGISTRY, taskTags, preferredIds, 3)"), "Capability-aware routing must keep a bounded three-model fallback chain.");

// Operational telemetry must remain content-free and expose end-to-end timings.
assert.ok(workerSource.includes('function emitOperationalMetric(event, fields = {})'), "Structured operational telemetry helper is required.");
assert.ok(workerSource.includes('"ECHO_METRIC " + JSON.stringify(metric)'), "Telemetry must use a stable searchable log prefix.");
assert.ok(workerSource.includes('emitOperationalMetric("chat_context_ready"'), "Context-stage metrics are required.");
assert.ok(workerSource.includes('emitOperationalMetricWithContext("generation_completed"'), "Generation success metrics are required.");
assert.ok(workerSource.includes('emitOperationalMetricWithContext("generation_failed"'), "Generation failure metrics are required.");
assert.ok(workerSource.includes('emitOperationalMetricWithContext("stream_completed"'), "Streaming completion metrics are required.");
assert.ok(workerSource.includes('firstTokenEndToEndMs=Date.now()-requestStartedAt'), "Streaming first-token timing must include provider setup.");
assert.ok(workerSource.includes('selectedModel'), "Telemetry must identify the model that actually answered.");
assert.ok(workerSource.includes('fallbackCount: Math.max(0, modelAttempts - 1)'), "Telemetry must expose model fallback count.");
assert.ok(!/emitOperationalMetric\("[^"]+",\s*\{[^}]*\b(?:userText|finalReply|visitorId|conversationId|prompt|reply)\s*:/s.test(workerSource), "Telemetry must not receive user content or identifiers.");

console.log("ECHO model-router regression tests passed.");

 
const centralPlanRoute = await resolveCentralModelRoute({
  CLOUD_CONTROL_PLANE: {
    fetch: async request => {
      const url = new URL(request.url);
      assert.equal(url.hostname, "echo-cloud-control-plane");
      assert.equal(url.pathname, "/v1/platform/brain/route");
      assert.equal(url.searchParams.get("task"), "reasoning");
      assert.equal(request.method, "GET");
      return Response.json({
        ok: true, policy: "free-only", task: "reasoning",
        route: { models: ["@cf/google/gemma-4-26b-a4b-it", "@cf/nvidia/nemotron-3-120b-a12b"] },
        execution: { planOnly: true, inferenceEnabled: false }
      });
    }
  }
}, "حلل هذه المسألة بعمق", false, { tags: ["reasoning"], reasoningEffort: "high" });
assert.equal(centralPlanRoute.routeSource, "central-control-plane");
assert.equal(centralPlanRoute.primary, "@cf/google/gemma-4-26b-a4b-it");
assert.deepEqual(centralPlanRoute.models, ["@cf/google/gemma-4-26b-a4b-it"], "Deprecated model IDs must be filtered without discarding valid central routes.");

const unsafeCentralPlan = await resolveCentralModelRoute({
  CLOUD_CONTROL_PLANE: {
    fetch: async () => Response.json({
      ok: true, policy: "free-only",
      route: { models: ["@cf/moonshotai/kimi-k2.6"] },
      execution: { planOnly: true, inferenceEnabled: false }
    })
  }
}, "اكتب كود", false, { tags: ["code"] });
assert.equal(unsafeCentralPlan.routeSource, "local-free-only-fallback");
assert.ok(unsafeCentralPlan.models.every(model => [
  "@cf/zai-org/glm-4.7-flash", "@cf/google/gemma-4-26b-a4b-it",
  "@cf/openai/gpt-oss-120b", "@cf/qwen/qwen3.8-27b",
  "@cf/qwen/qwen2.5-coder-32b-instruct", "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/mistralai/mistral-small-3.1-24b-instruct", "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/openai/gpt-oss-20b", "@cf/ibm-granite/granite-4.0-h-micro"
].includes(model)));
assert.ok(!workerSource.includes("@cf/nvidia/nemotron-3-120b-a12b"), "Deprecated Nemotron must not remain in the runtime model registry.");

assert.ok(workerSource.includes("const route=await resolveCentralModelRoute(env,lastUser?.content||\"\",streamVoiceMode,cognitionPlan)"), "Streaming chat must use the central free-only route.");
assert.ok(!workerSource.includes("const route=selectModelRoute(lastUser?.content"), "Streaming chat must not bypass the free-only central route.");

// Keep automatic vision-tool defaults covered by the same CI path as model routing.
await import("./test-moondream-vision.mjs");
await import("./test-cloud-ocr.mjs");
