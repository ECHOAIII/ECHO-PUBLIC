import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync("index.html", "utf8");
const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter((match) => !/\bsrc\s*=/i.test(match[1]))
  .filter((match) => !/type\s*=\s*["']application\/(?:ld\+json|json)["']/i.test(match[1]));

if (!blocks.length) throw new Error("No inline JavaScript blocks were found.");
for (let i = 0; i < blocks.length; i++) {
  const source = blocks[i][2].trim();
  if (source) new vm.Script(source, { filename: `index.html:inline-script-${i + 1}` });
}
const requiredIds = [
  "deviceVoiceModal",
  "startDeviceVoice",
  "stopDeviceVoice",
  "deviceActionExecutionStatus",
  "voiceModal",
  "startVoiceBtn",
  "stopVoiceBtn",
  "voiceTranscript",
  "voiceState",
  "voiceDescription"
];
for (const id of requiredIds) {
  const count = (html.match(new RegExp(`\\bid=["']${id}["']`, "g")) || []).length;
  if (count !== 1) throw new Error(`Expected exactly one element with id=${id}; found ${count}.`);
}
if (/\bid=["']confirmDeviceVoice["']/.test(html)) {
  throw new Error("Stale confirmDeviceVoice control remains in index.html.");
}
const allIds = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
const duplicates = allIds.filter((id, index) => allIds.indexOf(id) !== index);
if (duplicates.length) throw new Error(`Duplicate HTML id(s): ${[...new Set(duplicates)].join(", ")}`);
if (!html.includes('liveApi("/voice/transcribe"')) {
  throw new Error("Cloud voice transcription route is not wired to the frontend.");
}
if (!html.includes("const sent=await sendMessage();") || !html.includes("void sendMessage().then(sent=>")) {
  throw new Error("Both cloud and browser voice fallbacks must observe whether the chat turn succeeded.");
}
if (!html.includes("function stopListening(){\n // A manual stop finalizes the captured utterance; closing the modal cancels separately.")) {
  throw new Error("Browser voice stop must finalize the captured utterance.");
}
console.log(`Frontend syntax check passed (${blocks.length} inline script block(s)).`);
