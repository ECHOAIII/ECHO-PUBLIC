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
for (const removedId of ["deviceVoiceModal", "startDeviceVoice", "stopDeviceVoice", "deviceActionExecutionStatus"]) {
  if (new RegExp(`\\bid=["']${removedId}["']`).test(html)) {
    throw new Error(`Removed device-control UI unexpectedly returned: ${removedId}.`);
  }
}
if (/\bid=["']confirmDeviceVoice["']/.test(html)) {
  throw new Error("Stale confirmDeviceVoice control remains in index.html.");
}
if (/\b(?:confirm|prompt)\s*\(/.test(html)) {
  throw new Error("Native browser confirm/prompt dialogs must be replaced by ECHO dialogs.");
}
if (html.includes('if(m.taskPlan){const taskCard=taskProgressElement(m.taskPlan);if(taskCard)body.append(taskCard)}')) {
  throw new Error("Task progress must not be appended to every assistant reply.");
}
const imageConsent = html.match(/<input\\b[^>]*id=["\']imageGenerationConsent["\'][^>]*>/i)?.[0] || "";
if (imageConsent && /\\bchecked\\b/i.test(imageConsent)) {
  throw new Error("Paid image generation must never be enabled by default; explicit user consent is required.");
}
const cloudSaveControl = html.match(/<input\\b[^>]*id=["\']saveFilesToCloud["\'][^>]*>/i)?.[0] || "";
if (cloudSaveControl && /\\bchecked\\b/i.test(cloudSaveControl)) {
  throw new Error("Cloud file uploads must remain opt-in and disabled by default.");
}
if (!html.includes('id="saveFilesToCloud"') || !html.includes('if($("saveFilesToCloud").checked&&chosen.length)') || !html.includes("await uploadFileToCloud(file)")) {
  throw new Error("Cloud file uploads must require explicit user consent and use the authenticated upload route.");
}
const authenticatedFlows = [
  ["cloudPost", "async function cloudPost(path,payload){", "async function uploadFileToCloud(file){"],
  ["image generation", "async function requestImageGeneration(prepared, prompt){", "async function sendMessage(){"],
  ["chat reply", "async function requestReply(prepared){", "function addAssistant("],
  ["voice API", "async function liveApi(path,data){", "async function loadVoiceProviders()"]
];
for (const [name, start, end] of authenticatedFlows) {
  const from = html.indexOf(start);
  const to = html.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Could not inspect authenticated " + name + " flow.");
  const flow = html.slice(from, to);
  if (flow.includes("waitForTurnstile(") || flow.includes("turnstileToken") || flow.includes("resetTurnstile(")) {
    throw new Error("Authenticated " + name + " must not request or reset Turnstile for each operation.");
  }
}
if (!html.includes("const fileBuffer=await file.arrayBuffer()") || html.includes("const dataUrl=await dataUrl(file)")) {
  throw new Error("Cloud uploads must encode file bytes without a shadowed dataUrl binding.");
}
if (html.includes("حتى 5MB لكل ملف")) {
  throw new Error("The obsolete per-file size note must not appear in the composer.");
}
for (const localProcessor of ["createEchoOcrWorker", "ocrImageSourceDetailed", "extractFile(file)", "tesseract_local_ar_en", "browser_parser"]) {
  if (html.includes(localProcessor)) throw new Error("Local file analysis code must not be used: " + localProcessor);
}
if (!html.includes('cloudPost("/files/analyze-images"') || !html.includes('cloudPost("/files/extract-text"')) {
  throw new Error("Image batches and documents must be analyzed by ECHO cloud endpoints only.");
}
if (!html.includes("visual.ocrText") || !html.includes("النص المستخرج والتحقق البصري السحابي")) {
  throw new Error("Image attachments must include cloud OCR output when text is detected.");
}
if (!html.includes("echoNotify(visual.ocrWarning)")) {
  throw new Error("Cloud OCR quota warning must be shown directly to the user.");
}
if (!html.includes("function echoConfirm(") || !html.includes("function echoPrompt(")) {
  throw new Error("ECHO in-app confirmation and prompt dialogs are missing.");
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
