import assert from "node:assert/strict";
import { synthesizeWithElevenLabs } from "../src/voice/elevenlabs-tts.mjs";

let called = false;
const result = await synthesizeWithElevenLabs({
  env: { ELEVENLABS_API_KEY: "test-key", ELEVENLABS_VOICE_ID: "voice_123" },
  text: "أهلاً بك",
  language: "ar-EG",
  fetchImpl: async (url, init) => {
    called = true;
    assert.ok(String(url).includes("voice_123"));
    assert.equal(init.headers["xi-api-key"], "test-key");
    const payload = JSON.parse(init.body);
    assert.equal(payload.model_id, "eleven_multilingual_v2");
    assert.equal(payload.language_code, "ar");
    return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
  }
});
assert.equal(called, true);
assert.equal(result.provider, "elevenlabs_multilingual_v2");
assert.equal(result.contentType, "audio/mpeg");
await assert.rejects(() => synthesizeWithElevenLabs({
  env: { ELEVENLABS_API_KEY: "test", ELEVENLABS_VOICE_ID: "x" },
  text: "test",
  fetchImpl: async () => new Response("bad", { status: 401 })
}), /not configured/);
await assert.rejects(() => synthesizeWithElevenLabs({
  env: { ELEVENLABS_API_KEY: "test", ELEVENLABS_VOICE_ID: "voice_123" },
  text: "",
  fetchImpl: async () => { throw new Error("must not call"); }
}), /Invalid TTS text/);
await assert.rejects(() => synthesizeWithElevenLabs({
  env: { ELEVENLABS_API_KEY: "test", ELEVENLABS_VOICE_ID: "voice_123" },
  text: "test",
  fetchImpl: async () => new Response("no", { status: 200, headers: { "Content-Type": "application/json" } })
}), /non-audio/);
console.log("ECHO ElevenLabs TTS adapter tests passed.");
