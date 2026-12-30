import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeImagesWithMoondream, MOONDREAM_MODEL_ID, selectMoondreamTask } from "../src/vision/moondream.js";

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
assert.match(quota.warning, /حد الحصة أو السعة/);
assert.doesNotMatch(quota.warning, /Gemini/i);

const empty = await analyzeImagesWithMoondream([], "", env);
assert.deepEqual(empty, { description: "", warning: "" });


assert.deepEqual(selectMoondreamTask("حدد مكان الهاتف في الصورة"), { task: "point", target: "الهاتف" });
assert.deepEqual(selectMoondreamTask("اكتشف كل الأشخاص"), { task: "detect", target: "كل الأشخاص" });
assert.deepEqual(selectMoondreamTask("ما الذي يظهر في الصورة؟"), { task: "query", target: "" });

const detectionCalls = [];
const detection = await analyzeImagesWithMoondream([imageA], "اكتشف السيارات", {
  AI: { async run(model, input) {
    detectionCalls.push({ model, input });
    return { objects: [{ label: "car", x_min: 0.1, y_min: 0.2, x_max: 0.8, y_max: 0.9 }] };
  } }
});
assert.equal(detection.warning, "");
assert.equal(detectionCalls[0].input.task, "detect");
assert.equal(detectionCalls[0].input.target, "السيارات");
assert.equal(detectionCalls[0].input.max_objects, 40);
assert.match(detection.description, /"count":1/);
assert.match(detection.description, /"label":"car"/);

const pointCalls = [];
const pointing = await analyzeImagesWithMoondream([imageA], "حدد مكان القطة", {
  AI: { async run(model, input) {
    pointCalls.push({ model, input });
    return { points: [{ x: 0.45, y: 0.62 }] };
  } }
});
assert.equal(pointCalls[0].input.task, "point");
assert.equal(pointCalls[0].input.target, "القطة");
assert.match(pointing.description, /"x":0.45/);

const noObjects = await analyzeImagesWithMoondream([imageA], "اكتشف السيارات", {
  AI: { async run() { return { objects: [] }; } }
});
assert.match(noObjects.description, /لم يعثر النموذج/);

const noPoints = await analyzeImagesWithMoondream([imageA], "حدد مكان القطة", {
  AI: { async run() { return { points: [] }; } }
});
assert.match(noPoints.description, /لم يتمكن النموذج/);
console.log("ECHO Moondream visual analysis tests passed.");

// Static privacy regressions: no image generation/editing reaches Gemini without a separate opt-in.
const workerSource = readFileSync(new URL("../worker-cloudflare-editor.js", import.meta.url), "utf8");
const frontendSource = readFileSync(new URL("../index.html", import.meta.url), "utf8");
assert.ok(workerSource.includes("if (body.imageGenerationConsent !== true)"));
assert.ok(workerSource.includes('path === "/files/analyze-visuals"'));
assert.ok(workerSource.includes("body.imageAnalysisConsent !== true"));
assert.ok(workerSource.includes("extractPptxImages"));
assert.ok(frontendSource.includes('cloudPost("/files/analyze-visuals"'));
assert.ok(workerSource.includes('imageAnalysis: Boolean(env.AI && typeof env.AI.run === "function")'));
const imageGenerationConsent = frontendSource.match(/<input\b[^>]*id=["\']imageGenerationConsent["\'][^>]*>/i)?.[0] || "";
assert.ok(!/\bchecked\b/i.test(imageGenerationConsent), "Image generation must remain opt-in and disabled by default.");
assert.ok(frontendSource.includes('if(generateIntent&&!$("imageGenerationConsent")?.checked)') && frontendSource.includes("فعّل موافقة Gemini المنفصلة"), "Image generation must require a separate explicit consent before calling the provider.");
assert.ok(frontendSource.includes('if(generateIntent&&!$("imageGenerationConsent")?.checked)') && frontendSource.includes("imageGenerationConsent:true"), "The frontend may pass image-generation consent only behind the explicit user checkbox gate.");
console.log("Image privacy and health capability regression checks passed.");
