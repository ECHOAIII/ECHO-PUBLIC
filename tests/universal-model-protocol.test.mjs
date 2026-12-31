import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeEumpMessages,
  toOpenAICompatibleRequest,
  fromOpenAICompatibleResponse,
  toGeminiGenerateContentRequest,
  fromGeminiGenerateContentResponse,
  toAnthropicMessagesRequest,
  fromAnthropicMessagesResponse
} from "../src/brain/universal-model-protocol.mjs";

test("EUMP normalizes adjacent turns and preserves role order", () => {
  assert.deepEqual(normalizeEumpMessages([
    { role: "system", content: "rules" },
    { role: "user", content: "hello" },
    { role: "user", content: "again" },
    { role: "assistant", content: "hi" }
  ]), [
    { role: "system", content: "rules" },
    { role: "user", content: "hello\n\nagain" },
    { role: "assistant", content: "hi" }
  ]);
});

test("EUMP creates OpenAI-compatible requests and normalizes responses", () => {
  const request = toOpenAICompatibleRequest({
    model: "example-model",
    messages: [{ role: "user", content: "hello" }],
    maxTokens: 100,
    tokenField: "max_completion_tokens"
  });
  assert.equal(request.model, "example-model");
  assert.equal(request.max_completion_tokens, 100);
  assert.equal(fromOpenAICompatibleResponse({
    choices: [{ message: { content: "world" }, finish_reason: "stop" }]
  }).content, "world");
});

test("EUMP translates system and assistant turns to Gemini roles", () => {
  const request = toGeminiGenerateContentRequest({ messages: [
    { role: "system", content: "be useful" },
    { role: "user", content: "hello" },
    { role: "assistant", content: "hi" },
    { role: "user", content: "continue" }
  ] });
  assert.equal(request.systemInstruction.parts[0].text, "be useful");
  assert.deepEqual(request.contents.map(item => item.role), ["user", "model", "user"]);
  assert.equal(fromGeminiGenerateContentResponse({
    candidates: [{ content: { parts: [{ text: "done" }] }, finishReason: "STOP" }]
  }).content, "done");
});

test("EUMP translates system instructions to Anthropic messages", () => {
  const request = toAnthropicMessagesRequest({
    model: "claude-test",
    messages: [
      { role: "system", content: "be useful" },
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
      { role: "user", content: "continue" }
    ]
  });
  assert.equal(request.system, "be useful");
  assert.deepEqual(request.messages.map(item => item.role), ["user", "assistant", "user"]);
  assert.equal(fromAnthropicMessagesResponse({
    content: [{ type: "text", text: "done" }],
    stop_reason: "end_turn"
  }).content, "done");
});
