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
 const {createEchoOcrWorker,ocrImageSource,ocrImageSourceDetailed}=await import("../src/files/browser-extractor.js?mobile-ocr-test");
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
 const qualityWorker={async recognize(){return {data:{text:"نص غير واضح",confidence:38.4}}},async terminate(){this.terminated=true}};
 shouldFailBlobWorker=false;
 const originalCreateWorker=globalThis.window.Tesseract.createWorker;
 globalThis.window.Tesseract.createWorker=async()=>qualityWorker;
 const quality=await ocrImageSourceDetailed("low-quality-image");
 globalThis.window.Tesseract.createWorker=originalCreateWorker;
 assert.equal(quality.text,"نص غير واضح");
 assert.equal(quality.confidence,38.4);
 assert.equal(quality.lowConfidence,true,"low OCR confidence must be explicitly flagged");
 assert.equal(qualityWorker.terminated,true,"a worker created inside detailed OCR must be terminated");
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


// Scanned PDF OCR is bounded on phone-sized layouts and releases each page canvas.
const priorWindow=globalThis.window,priorDocument=globalThis.document,priorPdfjs=globalThis.pdfjsLib;
let pdfRecognitions=0;
const pdfWorker={async recognize(){pdfRecognitions++;return {data:{text:"نص صفحة",confidence:77.6}}},async terminate(){this.terminated=true}};
const pdfLib={
 GlobalWorkerOptions:{},
 getDocument(){return {promise:Promise.resolve({
  numPages:12,
  async getPage(number){return {
   async getTextContent(){return {items:[]}},
   getViewport({scale}){return {width:100*scale,height:120*scale}},
   render(){return {promise:Promise.resolve()}}
  }}
 })}}
};
globalThis.window={matchMedia:()=>({matches:true}),pdfjsLib:pdfLib,Tesseract:{async createWorker(){return pdfWorker}}};
globalThis.document={createElement(){return {width:0,height:0,getContext(){return {} }}}};
globalThis.pdfjsLib=pdfLib;
try{
 const pdfModule=await import("../src/files/browser-extractor.js?mobile-pdf-limit");
 const extracted=await pdfModule.extractPdfText({async arrayBuffer(){return new ArrayBuffer(8)}});
 assert.equal(pdfRecognitions,10,"mobile OCR must stop after ten scanned PDF pages");
 assert.match(extracted,/لم تتم معالجة OCR لعدد 2 صفحة/);
 assert.match(extracted,/صفحة 10 — OCR/);
 assert.match(extracted,/ثقة تقريبية 78%/);
 assert.match(extracted,/صفحة 11\]/);
 assert.equal(pdfWorker.terminated,true,"PDF OCR worker must be terminated");
}finally{
 if(priorWindow===undefined)delete globalThis.window;else globalThis.window=priorWindow;
 if(priorDocument===undefined)delete globalThis.document;else globalThis.document=priorDocument;
 if(priorPdfjs===undefined)delete globalThis.pdfjsLib;else globalThis.pdfjsLib=priorPdfjs;
}

console.log("ECHO browser extraction, mobile OCR, PDF limits, and loader retry tests passed.");
