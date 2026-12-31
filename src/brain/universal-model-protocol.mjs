/**
 * EUMP — ECHO Universal Model Protocol
 *
 * A provider-neutral message contract plus explicit adapters for common
 * inference APIs. EUMP does not bypass provider authentication or availability.
 */
export const EUMP_VERSION = "1.0.0";

const ROLES = new Set(["system", "user", "assistant"]);

export function normalizeEumpMessages(messages, { maxMessages = 24, maxChars = 30000 } = {}) {
  if (!Array.isArray(messages)) throw new TypeError("EUMP messages must be an array");
  const normalized = [];
  for (const item of messages.slice(-maxMessages)) {
    if (!item || !ROLES.has(item.role) || typeof item.content !== "string") continue;
    const content = item.content.trim().slice(0, maxChars);
    if (!content) continue;
    const previous = normalized[normalized.length - 1];
    if (previous?.role === item.role && item.role !== "system") previous.content += "\n\n" + content;
    else normalized.push({ role: item.role, content });
  }
  if (!normalized.some(item => item.role === "user")) {
    throw new TypeError("EUMP request requires at least one user message");
  }
  return normalized;
}

export function toOpenAICompatibleRequest({
  model, messages, temperature = 0.7, maxTokens = 4096,
  tokenField = "max_tokens", extra = {}
}) {
  if (typeof model !== "string" || !model.trim()) throw new TypeError("EUMP model is required");
  if (!["max_tokens", "max_completion_tokens"].includes(tokenField)) {
    throw new TypeError("Unsupported OpenAI-compatible token field");
  }
  return {
    model: model.trim(),
    messages: normalizeEumpMessages(messages),
    temperature,
    [tokenField]: Math.max(1, Math.min(8192, Number(maxTokens) || 4096)),
    ...extra
  };
}

export function fromOpenAICompatibleResponse(payload) {
  const choice = payload?.choices?.[0];
  const raw = choice?.message?.content ?? choice?.text ?? "";
  const content = Array.isArray(raw)
    ? raw.map(part => typeof part?.text === "string" ? part.text : "").join("")
    : (typeof raw === "string" ? raw : "");
  return {
    protocol: "eump/1",
    content: content.trim(),
    model: typeof payload?.model === "string" ? payload.model : null,
    finishReason: choice?.finish_reason ?? null,
    usage: payload?.usage && typeof payload.usage === "object" ? payload.usage : null
  };
}

export function toGeminiGenerateContentRequest({
  messages, temperature = 0.7, maxOutputTokens = 4096
}) {
  const normalized = normalizeEumpMessages(messages, { maxMessages: 24, maxChars: 30000 });
  const systemText = normalized.filter(item => item.role === "system")
    .map(item => item.content).join("\n\n").slice(0, 30000);
  const contents = [];
  for (const item of normalized) {
    if (item.role === "system") continue;
    const role = item.role === "assistant" ? "model" : "user";
    const previous = contents[contents.length - 1];
    if (previous?.role === role) previous.parts[0].text += "\n\n" + item.content;
    else contents.push({ role, parts: [{ text: item.content }] });
  }
  if (!contents.length || contents[contents.length - 1]?.role !== "user") {
    throw new TypeError("Gemini requires the latest EUMP turn to be a user message");
  }
  return {
    ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: Math.max(1, Math.min(8192, Number(maxOutputTokens) || 4096))
    }
  };
}

export function fromGeminiGenerateContentResponse(payload) {
  const candidate = payload?.candidates?.[0];
  const content = (candidate?.content?.parts || [])
    .map(part => typeof part?.text === "string" ? part.text : "")
    .join("").trim();
  return {
    protocol: "eump/1",
    content,
    model: null,
    finishReason: candidate?.finishReason ?? null,
    usage: payload?.usageMetadata && typeof payload.usageMetadata === "object"
      ? payload.usageMetadata : null
  };
}

export function toAnthropicMessagesRequest({
  model, messages, temperature = 0.7, maxTokens = 4096, extra = {}
}) {
  if (typeof model !== "string" || !model.trim()) throw new TypeError("EUMP model is required");
  const normalized = normalizeEumpMessages(messages);
  const system = normalized.filter(item => item.role === "system")
    .map(item => item.content).join("\\n\\n").slice(0, 30000);
  const conversation = normalized.filter(item => item.role !== "system").map(item => ({
    role: item.role,
    content: item.content
  }));
  if (!conversation.length || conversation[conversation.length - 1].role !== "user") {
    throw new TypeError("Anthropic requires the latest EUMP turn to be a user message");
  }
  const merged = [];
  for (const item of conversation) {
    const previous = merged[merged.length - 1];
    if (previous?.role === item.role) previous.content += "\\n\\n" + item.content;
    else merged.push({ ...item });
  }
  return {
    model: model.trim(),
    ...(system ? { system } : {}),
    messages: merged,
    max_tokens: Math.max(1, Math.min(8192, Number(maxTokens) || 4096)),
    temperature,
    ...extra
  };
}

export function fromAnthropicMessagesResponse(payload) {
  const content = (Array.isArray(payload?.content) ? payload.content : [])
    .map(block => block?.type === "text" && typeof block.text === "string" ? block.text : "")
    .join("").trim();
  return {
    protocol: "eump/1",
    content,
    model: typeof payload?.model === "string" ? payload.model : null,
    finishReason: payload?.stop_reason ?? null,
    usage: payload?.usage && typeof payload.usage === "object" ? payload.usage : null
  };
}

export function describeEumpAdapters() {
  return {
    protocol: EUMP_VERSION,
    adapters: [
      { id: "openai-compatible", supports: "chat-completions", requiresProviderEndpointAndCredentials: true },
      { id: "google-gemini", supports: "generateContent", requiresGeminiApiKey: true },
      { id: "anthropic", supports: "messages", requiresAnthropicApiKey: true },
      { id: "cloudflare-workers-ai", supports: "Workers AI binding", requiresCloudflareAiBinding: true }
    ]
  };
}
