import assert from "node:assert/strict";
import {
  getFileExtension,
  truncateExtractedText,
  decodeRtf,
  extractFile,
  fallbackExtractText
} from "../src/files/browser-extractor.js";

assert.equal(getFileExtension("REPORT.PDF"), "pdf");
assert.equal(getFileExtension("archive.tar.gz"), "gz");
assert.equal(getFileExtension("README"), "readme");
assert.equal(truncateExtractedText("abcdef", 3), "abc");
assert.equal(truncateExtractedText("abcdef", 999999), "abcdef");
assert.equal(truncateExtractedText("x".repeat(40000), 999999).length, 30000);
assert.equal(decodeRtf("{\\rtf1 Hello\\par World}"), "Hello\nWorld");
assert.equal(decodeRtf("caf\\'e9"), "café");

const textFile = {
  name: "notes.txt",
  size: 14,
  type: "text/plain",
  async text() { return "ECHO file reader"; }
};
assert.equal(await extractFile(textFile), "ECHO file reader");
assert.equal(await fallbackExtractText(textFile), "ECHO file reader");

await assert.rejects(
  () => extractFile({ name: "large.pdf", size: 10 * 1024 * 1024 + 1 }),
  /أكبر من 10 ميجابايت/
);
await assert.rejects(
  () => extractFile({ name: "legacy.doc", size: 100 }),
  /تنسيق Microsoft Office قديم/
);
await assert.rejects(
  () => extractFile({ name: "unknown.bin", size: 100 }),
  /صيغة الملف غير مدعومة/
);


// Mobile-compatible OCR worker: retry without Blob workers when the browser blocks them.
const originalWindow=globalThis.window;
const workerCalls=[];
let shouldFailBlobWorker=true;
const fakeWorker={async recognize(){return {data:{text:"مرحبا ECHO"}}},async terminate(){this.terminated=true}};
globalThis.window={
 Tesseract:{
  async createWorker(language,threads,options){
   workerCalls.push({language,threads,options});
   if(options.workerBlobURL===true&&shouldFailBlobWorker)throw Error("Blob workers blocked");
   return fakeWorker;
  }
 }
};
try{
 const {createEchoOcrWorker,ocrImageSource}=await import("../src/files/browser-extractor.js?mobile-ocr-test");
 const worker=await createEchoOcrWorker();
 assert.equal(worker,fakeWorker);
 assert.equal(workerCalls.length,2);
 assert.equal(workerCalls[0].language,"ara+eng");
 assert.equal(workerCalls[0].threads,1);
 assert.equal(workerCalls[0].options.workerBlobURL,true);
 assert.equal(workerCalls[0].options.cacheMethod,"write");
 assert.equal(workerCalls[1].options.workerBlobURL,false);
 assert.match(workerCalls[1].options.langPath,/tessdata/);
 assert.equal(await ocrImageSource("image-data",worker),"مرحبا ECHO");
 assert.equal(fakeWorker.terminated,undefined,"shared OCR worker must remain alive until caller finishes");
 shouldFailBlobWorker=false;
 workerCalls.length=0;
 const direct=await createEchoOcrWorker();
 assert.equal(direct,fakeWorker);
 assert.equal(workerCalls.length,1,"supported Blob worker should not trigger fallback");
}finally{
 if(originalWindow===undefined)delete globalThis.window;
 else globalThis.window=originalWindow;
}


// Failed CDN script loads must be retryable without reloading the page.
const savedWindow=globalThis.window;
const savedDocument=globalThis.document;
let scriptAttempts=0;
const retryWorker={async recognize(){return {data:{text:"retry ok"}}},async terminate(){}};
globalThis.window={};
globalThis.document={
 createElement(){return {async:true,src:"",onload:null,onerror:null}},
 head:{appendChild(script){
  scriptAttempts++;
  if(scriptAttempts===1)queueMicrotask(()=>script.onerror?.());
  else queueMicrotask(()=>{
   globalThis.window.Tesseract={async createWorker(){return retryWorker}};
   script.onload?.();
  });
 }}
};
try{
 const retryModule=await import("../src/files/browser-extractor.js?ocr-loader-retry");
 await assert.rejects(()=>retryModule.createEchoOcrWorker(),/تعذر تحميل مكتبة OCR/);
 const recovered=await retryModule.createEchoOcrWorker();
 assert.equal(recovered,retryWorker);
 assert.equal(scriptAttempts,2,"a failed OCR library download should be retried");
}finally{
 if(savedWindow===undefined)delete globalThis.window;else globalThis.window=savedWindow;
 if(savedDocument===undefined)delete globalThis.document;else globalThis.document=savedDocument;
}

console.log("ECHO browser file extraction, mobile OCR, and loader retry tests passed.");
