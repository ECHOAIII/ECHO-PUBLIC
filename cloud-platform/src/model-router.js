// Deterministic, plan-only model routing. This Worker never runs inference.
export const FREE_MODEL_CATALOG = Object.freeze({
  fast: "@cf/zai-org/glm-4.7-flash",
  general: "@cf/zai-org/glm-4.7-flash",
  reasoning: "@cf/google/gemma-4-26b-a4b-it",
  vision: "@cf/google/gemma-4-26b-a4b-it",
  code: "@cf/zai-org/glm-4.7-flash",
  agent: "@cf/nvidia/nemotron-3-120b-a12b"
});

const ROUTES = Object.freeze({
  fast: [FREE_MODEL_CATALOG.fast],
  voice: [FREE_MODEL_CATALOG.fast],
  general: [FREE_MODEL_CATALOG.general, FREE_MODEL_CATALOG.reasoning],
  arabic: [FREE_MODEL_CATALOG.general, FREE_MODEL_CATALOG.reasoning],
  reasoning: [FREE_MODEL_CATALOG.reasoning, FREE_MODEL_CATALOG.agent, FREE_MODEL_CATALOG.general],
  research: [FREE_MODEL_CATALOG.reasoning, FREE_MODEL_CATALOG.agent, FREE_MODEL_CATALOG.general],
  code: [FREE_MODEL_CATALOG.code, FREE_MODEL_CATALOG.agent, FREE_MODEL_CATALOG.general],
  vision: [FREE_MODEL_CATALOG.vision]
});

const ALLOWED_TASKS = new Set(Object.keys(ROUTES));

export function createModelRoutePlan({ task = "general", voice = false, image = false } = {}) {
  if (typeof task !== "string" || !ALLOWED_TASKS.has(task)) {
    return { ok: false, error: "unsupported_task" };
  }
  if (typeof voice !== "boolean" || typeof image !== "boolean") {
    return { ok: false, error: "invalid_route_flags" };
  }

  const selectedTask = voice ? "voice" : image ? "vision" : task;
  const models = [...new Set(ROUTES[selectedTask])].slice(0, 3);
  return {
    ok: true,
    schemaVersion: "1.0",
    planner: "echo-cloud-brain",
    policy: "free-only",
    task: selectedTask,
    route: {
      primary: models[0],
      fallbacks: models.slice(1),
      models,
      maxAttempts: models.length
    },
    execution: {
      planOnly: true,
      inferenceEnabled: false,
      executor: "primary-echo-worker"
    },
    quota: {
      provider: "Cloudflare Workers AI",
      freeDailyNeurons: 10000,
      resetTime: "00:00 UTC",
      preflightMetering: false,
      enforcement: "provider-enforced",
      onExhaustion: "stop-all-model-attempts"
    },
    safeguards: {
      paidModelsIncluded: false,
      automaticPaidFallback: false,
      maximumModelsPerRequest: 3,
      rawPromptForwarded: false
    }
  };
}
