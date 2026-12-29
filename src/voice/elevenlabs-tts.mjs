const ELEVENLABS_API = "https://api.elevenlabs.io/v1/text-to-speech/";

function validateVoiceId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{3,100}$/.test(value);
}

export async function synthesizeWithElevenLabs({
  env,
  text,
  language = "ar-EG",
  fetchImpl = fetch
} = {}) {
  const cleanText = typeof text === "string" ? text.trim() : "";
  if (!cleanText || cleanText.length > 5000) throw new Error("Invalid TTS text.");
  if (!env?.ELEVENLABS_API_KEY || !validateVoiceId(env?.ELEVENLABS_VOICE_ID)) {
    throw new Error("ElevenLabs TTS is not configured.");
  }
  const locale = typeof language === "string" && /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(language)
    ? language : "ar-EG";
  const url = ELEVENLABS_API + encodeURIComponent(env.ELEVENLABS_VOICE_ID) + "?output_format=mp3_44100_128";
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      "xi-api-key": env.ELEVENLABS_API_KEY,
      "Content-Type": "application/json",
      "Accept": "audio/mpeg"
    },
    body: JSON.stringify({
      text: cleanText,
      model_id: "eleven_multilingual_v2",
      language_code: locale.slice(0, 2),
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.2, use_speaker_boost: true }
    }),
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error("ElevenLabs TTS HTTP " + response.status + (detail ? ": " + detail : ""));
  }
  const contentType = response.headers.get("Content-Type") || "";
  if (!contentType.toLowerCase().includes("audio/")) throw new Error("ElevenLabs returned a non-audio response.");
  return { response, provider: "elevenlabs_multilingual_v2", language: locale, contentType };
}
