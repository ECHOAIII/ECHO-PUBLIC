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
const requiredIds = ["deviceVoiceModal", "startDeviceVoice", "stopDeviceVoice", "confirmDeviceVoice", "voiceModal", "startVoiceBtn", "stopVoiceBtn"];
for (const id of requiredIds) {
  const count = (html.match(new RegExp(`id=["']${id}["']`, "g")) || []).length;
  if (count !== 1) throw new Error(`Expected exactly one element with id=${id}; found ${count}.`);
}
console.log(`Frontend syntax check passed (${blocks.length} inline script block(s)).`);
