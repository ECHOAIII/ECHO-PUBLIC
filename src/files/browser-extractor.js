// Browser-side file extraction for ECHO. Loaded dynamically by index.html.
// Libraries are provided by the existing pinned CDN scripts in the page.
let echoOcrLibraryPromise=null;
const MAX_EXTRACT_FILE_BYTES = 10 * 1024 * 1024;
export function getFileExtension(fileName){return String(fileName||"").split(".").pop().toLowerCase();}
export function truncateExtractedText(value, limit=30000){return String(value||"").slice(0,Math.max(0,Math.min(Number(limit)||30000,30000)));}
async function loadEchoOcr(){
 if(window.Tesseract)return window.Tesseract;
 if(!echoOcrLibraryPromise){
  echoOcrLibraryPromise=new Promise((resolve,reject)=>{
   const script=document.createElement("script");
   script.src="https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
   script.async=true;
   script.onload=()=>window.Tesseract?resolve(window.Tesseract):reject(Error("مكتبة OCR لم تكتمل."));
   script.onerror=()=>reject(Error("تعذر تحميل مكتبة OCR."));
   document.head.appendChild(script);
  }).catch(error=>{
   echoOcrLibraryPromise=null;
   throw error;
  });
 }
 return echoOcrLibraryPromise;
}
export async function createEchoOcrWorker(){
 const T=await loadEchoOcr();
 const options={
  langPath:"https://tessdata.projectnaptha.com/4.0.0",
  workerPath:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
  corePath:"https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",
  cacheMethod:"write"
 };
 // Mobile Safari and stricter browser privacy modes may block Blob-backed workers.
 try{return await T.createWorker("ara+eng",1,{...options,workerBlobURL:true});}
 catch(firstError){
  try{return await T.createWorker("ara+eng",1,{...options,workerBlobURL:false});}
  catch(secondError){throw Error("تعذر تشغيل OCR على هذا المتصفح. حدّث المتصفح أو جرّب صورة أصغر. "+String(secondError?.message||firstError?.message||"").slice(0,140));}
 }
}
export async function ocrImageSourceDetailed(source, sharedWorker = null){
 let worker=sharedWorker, ownsWorker=false;
 try{
  if(!worker){worker=await createEchoOcrWorker();ownsWorker=true;}
  const result=await worker.recognize(source);
  const text=String(result?.data?.text||"").trim();
  const rawConfidence=Number(result?.data?.confidence);
  const confidence=Number.isFinite(rawConfidence)?Math.max(0,Math.min(100,rawConfidence)):null;
  return {text,confidence,lowConfidence:confidence!==null&&confidence<55};
 }finally{if(ownsWorker&&worker)await worker.terminate().catch(()=>{})}
}
export async function ocrImageSource(source, sharedWorker = null){
 return (await ocrImageSourceDetailed(source,sharedWorker)).text;
}
export async function extractPdfText(file){
 if(!window.pdfjsLib)throw Error("تعذر تحميل قارئ PDF.");
 pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
 const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;
 const pages=[],needsOcr=[],pageLimit=Math.min(pdf.numPages,250);
 for(let n=1;n<=pageLimit;n++){
  const page=await pdf.getPage(n),content=await page.getTextContent();
  const text=content.items.map(x=>x.str||"").join(" ").replace(/\s+/g," ").trim();
  pages.push({number:n,text});
  if(text.length<25)needsOcr.push(n);
 }
 const mobile=window.matchMedia?.("(max-width: 760px)").matches||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
 const maxOcrPages=mobile?10:40;
 let ocrWorker=null,ocrDone=0,ocrSkipped=0;
 if(needsOcr.length){
  try{
   ocrWorker=await createEchoOcrWorker();
   for(const number of needsOcr){
    if(ocrDone>=maxOcrPages){ocrSkipped++;continue}
    const page=await pdf.getPage(number);
    const viewport=page.getViewport({scale:mobile?1.1:1.55});
    const canvas=document.createElement("canvas");
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    try{
     const context=canvas.getContext("2d",{alpha:false});
     if(!context)throw Error("المتصفح لا يدعم تجهيز صفحات PDF.");
     await page.render({canvasContext:context,viewport}).promise;
     const result=await ocrWorker.recognize(canvas);
     pages[number-1].text=String(result?.data?.text||"").trim();
     const confidence=Number(result?.data?.confidence);
     if(Number.isFinite(confidence))pages[number-1].confidence=Math.max(0,Math.min(100,confidence));
     pages[number-1].ocr=true;ocrDone++;
    }finally{canvas.width=1;canvas.height=1}
   }
  }catch(error){
   console.warn("ECHO PDF OCR:",error);
   if(!ocrDone)throw Error("تعذر تشغيل OCR للـPDF المصوّر: "+String(error.message||error).slice(0,180));
  }finally{if(ocrWorker)await ocrWorker.terminate().catch(()=>{})}
 }
 let out=pages.map(p=>"\n[صفحة "+p.number+(p.ocr?" — OCR"+(Number.isFinite(p.confidence)?" — ثقة تقريبية "+Math.round(p.confidence)+"%":""):"")+"]\n"+(p.text||"[لم يُستخرج نص من هذه الصفحة]")).join("\n");
 if(pdf.numPages>pageLimit)out+="\n[ملاحظة: تمت معالجة أول "+pageLimit+" صفحة فقط من أصل "+pdf.numPages+" صفحة لتجنب استهلاك موارد المتصفح.]";
 if(ocrSkipped)out+="\n[ملاحظة: لم تتم معالجة OCR لعدد "+ocrSkipped+" صفحة بسبب حد المعالجة البالغ "+maxOcrPages+" صفحة مصوّرة على هذا الجهاز.]";
 if(needsOcr.length&&!ocrDone)out+="\n[ملاحظة: صفحات PDF المصوّرة لم تُقرأ بصرياً؛ النص أعلاه يعكس طبقة النص فقط.]";
 return out;
}
export async function extractFile(file){
 const ext=getFileExtension(file.name);
 if(file.size>MAX_EXTRACT_FILE_BYTES)throw Error("الملف أكبر من 10 ميجابايت: "+file.name);
 if(ext==="pdf")return await extractPdfText(file);
 if(ext==="docx"){
  if(!window.mammoth)throw Error("تعذر تحميل قارئ Word");
  const result=await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()});
  return result.value+"\n"+(result.messages?.length?"\n[ملاحظات الاستخراج]\n"+result.messages.map(x=>x.message).join("\n"):"");
 }
 if(["xlsx","xls","xlsb","xlsm","ods"].includes(ext)){
  if(!window.XLSX)throw Error("تعذر تحميل قارئ الجداول");
  const book=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true});
  let remaining=30000;
  return book.SheetNames.map(name=>{
   const csv=XLSX.utils.sheet_to_csv(book.Sheets[name],{blankrows:false});
   const part=csv.slice(0,remaining);remaining-=part.length;
   return "الورقة: "+name+"\n"+part+(csv.length>part.length?"\n[تم اختصار بقية هذه الورقة بسبب حد حجم الاستخراج.]":"");
  }).join("\n\n");
 }
 if(["pptx","odt","odp","epub","zip"].includes(ext))return await extractZipText(file,ext);
 if(ext==="rtf")return decodeRtf(await file.text());
 if(["txt","md","csv","json","jsonl","log","yaml","yml","ini","cfg","xml","html","htm","svg","js","ts","py","java","c","cpp","cs","css","sql","sh","ps1","bat","toml","env","properties","eml","ics"].includes(ext)){
  const t=await file.text();
  if(["html","htm","xml","svg"].includes(ext)){
   const doc=new DOMParser().parseFromString(t,"text/html");
   return (doc.body?.textContent||doc.documentElement?.textContent||t).trim();
  }
  return t;
 }
 if(["doc","ppt"].includes(ext))throw Error("هذا تنسيق Microsoft Office قديم غير مدعوم مباشرة. حوّله إلى DOCX أو PPTX مع الاحتفاظ بالأصل.");
 throw Error("صيغة الملف غير مدعومة بعد: "+ext+". يمكن قراءة PDF وDOCX وXLSX/XLS/XLSB/XLSM/ODS وPPTX وODT/ODP وEPUB وZIP والصيغ النصية الشائعة.");
}
export async function extractZipText(file,ext){
 if(!window.JSZip)throw Error("تعذر تحميل مكتبة قراءة الأرشيف.");
 const zip=await JSZip.loadAsync(await file.arrayBuffer());
 const paths=Object.keys(zip.files).filter(p=>!zip.files[p].dir);
 if(paths.length>250)throw Error("الأرشيف يحتوي أكثر من 250 ملفاً.");
 let estimatedUncompressed=0;
 for(const path of paths){
  const size=Number(zip.files[path]?._data?.uncompressedSize);
  if(Number.isFinite(size)&&size>0){estimatedUncompressed+=size;if(estimatedUncompressed>80*1024*1024)throw Error("الحجم بعد فك ضغط الأرشيف يتجاوز 80MB؛ تم إيقاف القراءة لحماية المتصفح.");}
 }
 let total=0;
 const read=async p=>{
  const entry=zip.file(p);if(!entry)return "";
  const value=await entry.async("string");total+=value.length;
  if(total>8*1024*1024)throw Error("المحتوى النصي داخل الأرشيف أكبر من 8MB.");
  return value;
 };
 const xml=raw=>{
  const doc=new DOMParser().parseFromString(raw,"application/xml");
  if(doc.querySelector("parsererror"))return raw.replace(/<[^>]+>/g," ");
  const paragraphs=[...doc.getElementsByTagName("*")].filter(n=>["p","h","title"].includes(n.localName)&&n.textContent?.trim());
  if(paragraphs.length)return paragraphs.map(n=>n.textContent.trim()).join("\n");
  return [...doc.getElementsByTagName("*")].filter(n=>n.localName==="t"&&n.textContent?.trim()).map(n=>n.textContent.trim()).join(" ");
 };
 const out=[];
 if(ext==="pptx"){
  const slides=paths.filter(p=>/^ppt\/slides\/slide\d+\.xml$/i.test(p)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  for(const p of slides)out.push("[الشريحة "+p.match(/slide(\d+)/i)[1]+"]\n"+xml(await read(p)));
  const notes=paths.filter(p=>/^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(p)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  for(const p of notes)out.push("[ملاحظات المتحدث — "+p.match(/notesSlide(\d+)/i)[1]+"]\n"+xml(await read(p)));
 }else if(ext==="odt"||ext==="odp")out.push(xml(await read("content.xml")));
 else if(ext==="epub"){
  const container=await read("META-INF/container.xml");
  const opfPath=container.match(/full-path=["']([^"']+\.opf)["']/i)?.[1];
  if(opfPath){
   const opf=await read(opfPath),base=opfPath.includes("/")?opfPath.slice(0,opfPath.lastIndexOf("/")+1):"";
   const manifest=[...new DOMParser().parseFromString(opf,"application/xml").getElementsByTagName("*")].filter(n=>n.localName==="item");
   const spine=[...new DOMParser().parseFromString(opf,"application/xml").getElementsByTagName("*")].filter(n=>n.localName==="itemref").map(n=>n.getAttribute("idref"));
   const byId=new Map(manifest.map(n=>[n.getAttribute("id"),n.getAttribute("href")]));
   for(const id of spine){const href=byId.get(id);if(href){const path=base+decodeURIComponent(href.split("#")[0]);if(paths.includes(path))out.push("[قسم الكتاب: "+path+"]\n"+(new DOMParser().parseFromString(await read(path),"text/html").body?.textContent||""));}}
  }
  if(!out.length)for(const p of paths.filter(p=>/\.(xhtml|html|htm)$/i.test(p)).sort())out.push((new DOMParser().parseFromString(await read(p),"text/html").body?.textContent||""));
 }else if(ext==="zip"){
  const list=paths.filter(p=>/\.(txt|md|csv|json|jsonl|xml|html|htm|rtf|log|yaml|yml|ini|cfg|sql|js|ts|py|java|c|cpp|cs|css|sh|ps1|toml)$/i.test(p)).slice(0,80);
  for(const p of list)out.push("\n--- "+p+" ---\n"+await read(p));
 }
 return out.join("\n").replace(/\u0000/g," ").trim();
}
export function decodeRtf(v){
 return String(v||"")
  .replace(/\\'[0-9a-f]{2}/gi,m=>String.fromCharCode(parseInt(m.slice(2),16)))
  .replace(/\\par[d]?|\\line/g,"\n")
  .replace(/\\tab/g,"\t")
  .replace(/\\u(-?\d+)\??/g,(_,n)=>String.fromCharCode((+n+65536)%65536))
  .replace(/\\[a-zA-Z]+-?[0-9]* ?/g,"")
  .replace(/[{}]/g,"")
  .replace(/\n[ \t]+/g,"\n")
  .trim();
}
export async function fallbackExtractText(file){
 const ext=(file.name.split(".").pop()||"").toLowerCase();
 const textTypes=["txt","md","csv","json","jsonl","log","yaml","yml","ini","cfg","xml","html","htm","svg","js","ts","py","java","c","cpp","cs","css","sql","sh","ps1","bat","toml","env","properties","rtf","eml","ics"];
 if(textTypes.includes(ext)||/^text\//i.test(file.type||"")){
  const value=await file.text();
  if(value.trim()&&value.length>0)return value;
 }
 return "";
}
