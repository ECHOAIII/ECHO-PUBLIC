import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeImagesWithVision, GEMMA4_VISION_MODEL_ID } from "../src/vision/multimodal.js";
import { MOONDREAM_MODEL_ID } from "../src/vision/moondream.js";

const workerSource = readFileSync(new URL("../worker-cloudflare-editor.js", import.meta.url), "utf8");
assert.ok(workerSource.includes('path === "/files/analyze-images"'));
assert.ok(workerSource.includes('if (path === "/files/analyze-images")'));
assert.ok(workerSource.includes('imageAnalysisModel: "@cf/google/gemma-4-26b-a4b-it"'));
assert.ok(workerSource.includes("const MAX_IMAGE_LENGTH = 7 * 1024 * 1024"));

const imageA = "data:image/jpeg;base64,AAAA";
const imageB = "data:image/png;base64,BBBB";
const calls = [];
const env = {
  AI: {
    async run(model, input) {
      calls.push({ model, input });
      return { response: "الخلاصة: صورتان لمنتج وملصق.\nالتفاصيل: يظهر المنتج بوضوح.\n[[ECHO_OCR_BEGIN]]\nاسم المنتج\nالسعر ١٢٥ جنيهًا\n[[ECHO_OCR_END]]" };
    }
  }
};

const result = await analyzeImagesWithVision([imageA, imageB], "قارن بين الصورتين واقرأ النصوص", env);
assert.equal(result.warning, "");
assert.equal(result.provider, GEMMA4_VISION_MODEL_ID);
assert.match(result.description, /الخلاصة/);
assert.equal(result.ocrText, "اسم المنتج\nالسعر ١٢٥ جنيهًا");
assert.equal(calls.length, 1, "all images should be analyzed together in one multimodal request");
assert.equal(calls[0].model, GEMMA4_VISION_MODEL_ID);
assert.equal(calls[0].input.messages[1].content.filter(part => part.type === "image_url").length, 2);
assert.equal(calls[0].input.messages[1].content[1].image_url.detail, "high");
assert.equal(calls[0].input.max_tokens, 2200);

const unavailable = await analyzeImagesWithVision([imageA], "حلل الصورة", {});
assert.match(unavailable.warning, /غير متاحة/);

const invalid = await analyzeImagesWithVision(["https://example.com/photo.jpg"], "حلل", env);
assert.match(invalid.warning, /صيغة غير مدعومة/);
assert.equal(calls.length, 1, "invalid images must not reach Workers AI");

const tooMany = await analyzeImagesWithVision([imageA, imageB, imageA, imageB], "حلل", env);
assert.match(tooMany.warning, /عدد الصور/);

let quotaCalls = 0;
const quota = await analyzeImagesWithVision([imageA], "حلل الصورة", {
  AI: { async run() { quotaCalls++; throw new Error("429 daily neuron quota exceeded"); } }
});
assert.equal(quotaCalls, 1);
assert.match(quota.warning, /حد حصة أو سعة/);
assert.equal(quotaCalls, 1, "quota exhaustion must not trigger any provider fallback");

const empty = await analyzeImagesWithVision([], "", env);
assert.equal(empty.description, "");
assert.equal(empty.warning, "");

const specializedCalls = [];
const specialized = await analyzeImagesWithVision([imageA], "اكتشف السيارات", {
  AI: { async run(model, input) {
    specializedCalls.push({ model, input });
    return { objects: [{ label: "car", x_min: 0.1, y_min: 0.2, x_max: 0.8, y_max: 0.9 }] };
  } }
});
assert.equal(specialized.provider, "cloudflare-moondream-structured-vision");
assert.equal(specializedCalls[0].model, MOONDREAM_MODEL_ID);
assert.equal(specializedCalls[0].input.task, "detect");

const pointingCalls = [];
await analyzeImagesWithVision([imageA], "حدد مكان الهاتف", {
  AI: { async run(model, input) {
    pointingCalls.push({ model, input });
    return { points: [{ x: 0.4, y: 0.6 }] };
  } }
});
assert.equal(pointingCalls[0].input.task, "point");

const plain = await analyzeImagesWithVision([imageA], "اشرح الصورة", {
  AI: { async run() { return { response: "يظهر مبنى في الصورة." }; } }
});
assert.equal(plain.description, "يظهر مبنى في الصورة.");
assert.equal(plain.ocrText, "");

const noVisibleText = await analyzeImagesWithVision([imageA], "صف الصورة", {
  AI: { async run() {
    return { response: "لا يظهر نص واضح.\\n[[ECHO_OCR_BEGIN]]\\n[النصوص المقروءة حرفيًا؛ اتركها فارغة إذا لم يوجد نص]\\n[[ECHO_OCR_END]]" };
  } }
});
assert.equal(noVisibleText.ocrText, "", "model placeholder text must not be reported as extracted OCR");


console.log("ECHO Gemma 4 multimodal vision tests passed.");
