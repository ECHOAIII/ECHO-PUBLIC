import assert from "node:assert/strict";
import { analyzeImagesWithMoondream, MOONDREAM_MODEL_ID } from "../src/vision/moondream.js";

const imageA = "data:image/jpeg;base64,AAAA";
const imageB = "data:image/png;base64,BBBB";
const calls = [];
const env = {
  AI: {
    async run(model, input) {
      calls.push({ model, input });
      return { answer: "تظهر صورة تحتوي على كتاب وهاتف." };
    }
  }
};

const result = await analyzeImagesWithMoondream([imageA, imageB], "صف محتوى الصور", env);
assert.equal(result.warning, "");
assert.match(result.description, /تحليل الصورة 1/);
assert.match(result.description, /تحليل الصورة 2/);
assert.equal(calls.length, 2);
assert.equal(calls[0].model, MOONDREAM_MODEL_ID);
assert.equal(calls[0].input.task, "query");
assert.equal(calls[0].input.image, imageA);
assert.match(calls[0].input.question, /صف محتوى الصور/);
assert.equal(calls[0].input.reasoning, false);
assert.equal(calls[0].input.stream, false);

let deniedCalls = 0;
const unavailable = await analyzeImagesWithMoondream([imageA], "حلل", {});
assert.equal(unavailable.description, "");
assert.match(unavailable.warning, /غير متاحة/);

const invalid = await analyzeImagesWithMoondream(["https://example.com/photo.jpg"], "حلل", env);
assert.match(invalid.warning, /صيغة غير مدعومة/);
assert.equal(calls.length, 2, "invalid image data must not reach Workers AI");

const quota = await analyzeImagesWithMoondream([imageA, imageB], "حلل", {
  AI: {
    async run() {
      deniedCalls++;
      throw new Error("429 daily neuron quota exceeded");
    }
  }
});
assert.equal(deniedCalls, 1, "stop processing remaining images after quota exhaustion");
assert.match(quota.warning, /الحصة المجانية/);
assert.doesNotMatch(quota.warning, /Gemini/i);

const empty = await analyzeImagesWithMoondream([], "", env);
assert.deepEqual(empty, { description: "", warning: "" });

console.log("ECHO Moondream visual analysis tests passed.");
