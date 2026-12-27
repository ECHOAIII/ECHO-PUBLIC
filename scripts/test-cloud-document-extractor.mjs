import assert from "node:assert/strict";
import { extractCloudDocument, extractPptxImages } from "../src/files/cloud-document-extractor.js";

function u16(n){return [n&255,(n>>>8)&255]}
function u32(n){return [n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255]}
function zipStore(entries){
 const enc=new TextEncoder(), locals=[], centrals=[]; let offset=0;
 for(const [name,value] of Object.entries(entries)){
  const n=enc.encode(name),d=value instanceof Uint8Array?value:enc.encode(value);
  const local=[...u32(0x04034b50),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(d.length),...u32(d.length),...u16(n.length),...u16(0),...n,...d];
  locals.push(...local);
  const central=[...u32(0x02014b50),...u16(20),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(d.length),...u32(d.length),...u16(n.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...n];
  centrals.push(...central);offset+=local.length;
 }
 const centralSize=centrals.length,count=Object.keys(entries).length;
 return new Uint8Array([...locals,...centrals,...u32(0x06054b50),...u16(0),...u16(0),...u16(count),...u16(count),...u32(centralSize),...u32(offset),...u16(0)]);
}
const docx=zipStore({"word/document.xml":'<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t>Hello &amp; world</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>'});
const docxResult=await extractCloudDocument(docx,"sample.docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document");
assert.equal(docxResult.supported,true);
assert.match(docxResult.text,/Hello & world/);
assert.match(docxResult.text,/Second paragraph/);
const xlsx=zipStore({
 "xl/workbook.xml":'<workbook xmlns:r="r"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
 "xl/_rels/workbook.xml.rels":'<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
 "xl/sharedStrings.xml":'<sst><si><t>Revenue</t></si><si><t>1250</t></si></sst>',
 "xl/worksheets/sheet1.xml":'<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row></sheetData></worksheet>'
});
const xlsxResult=await extractCloudDocument(xlsx,"report.xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
assert.equal(xlsxResult.supported,true);
assert.match(xlsxResult.text,/Revenue/);
assert.match(xlsxResult.text,/1250/);
const pdf=new TextEncoder().encode("%PDF-1.4\n1 0 obj <<>> stream\nBT (Hello PDF) Tj ET\nendstream\n%%EOF");
const pdfResult=await extractCloudDocument(pdf,"simple.pdf","application/pdf");
assert.equal(pdfResult.supported,true);
assert.match(pdfResult.text,/Hello PDF/);
const pptx=zipStore({
 "ppt/slides/slide2.xml":'<p:sld xmlns:p="p" xmlns:a="a"><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Picture 1" descr="مخطط المبيعات"/></p:nvSpPr><p:txBody><a:p><a:r><a:t>النتائج السنوية</a:t></a:r></a:p><a:p><a:r><a:t>الإيرادات 2026</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:sld>',
 "ppt/slides/slide1.xml":'<p:sld xmlns:p="p" xmlns:a="a"><p:spTree><p:pic><p:blipFill><a:blip r:embed="rId1"/></p:blipFill></p:pic><p:sp><p:txBody><a:p><a:r><a:t>مقدمة العرض</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:sld>',
 "ppt/notesSlides/notesSlide1.xml":'<p:notes xmlns:p="p" xmlns:a="a"><p:sp><p:txBody><a:p><a:r><a:t>ملاحظات المتحدث</a:t></a:r></a:p></p:txBody></p:sp></p:notes>',
 "ppt/charts/chart1.xml":'<c:chart xmlns:c="c"><c:ser><c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>يناير</c:v></c:pt><c:pt idx="1"><c:v>فبراير</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>100</c:v></c:pt><c:pt idx="1"><c:v>200</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:chart>',
 "ppt/diagrams/data1.xml":'<d:dataModel xmlns:d="d" xmlns:a="a"><d:ptLst><d:pt><d:t><a:p><a:r><a:t>التخطيط</a:t></a:r></a:p></d:t></d:pt></d:ptLst></d:dataModel>',
 "ppt/slides/_rels/slide1.xml.rels":'<Relationships><Relationship Id="rId1" Type="image" Target="../media/image1.png"/></Relationships>',
 "ppt/media/image1.png":new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0,0,0,0,0])
});
const pptxImages=await extractPptxImages(pptx,{maxImages:3});
assert.equal(pptxImages.images.length,1);
assert.match(pptxImages.images[0],/^data:image\/png;base64,/);
assert.equal(pptxImages.totalReferenced,1);
const pptxResult=await extractCloudDocument(pptx,"presentation.pptx","application/vnd.openxmlformats-officedocument.presentationml.presentation");
assert.equal(pptxResult.supported,true);
assert.match(pptxResult.text,/مقدمة العرض/);
assert.match(pptxResult.text,/النتائج السنوية/);
assert.match(pptxResult.text,/الإيرادات 2026/);
assert.match(pptxResult.text,/مخطط المبيعات/);
assert.match(pptxResult.text,/ملاحظات المتحدث/);
assert.match(pptxResult.text,/بيانات المخطط 1/);
assert.match(pptxResult.text,/يناير/);
assert.match(pptxResult.text,/200/);
assert.match(pptxResult.text,/نصوص SmartArt 1/);
assert.match(pptxResult.text,/التخطيط/);
assert.ok(pptxResult.text.indexOf("مقدمة العرض") < pptxResult.text.indexOf("النتائج السنوية"));
const pptxByMime=await extractCloudDocument(pptx,"presentation.bin","application/vnd.openxmlformats-officedocument.presentationml.presentation");
assert.equal(pptxByMime.supported,true);
const unknown=await extractCloudDocument(new TextEncoder().encode("hello"),"file.bin","application/octet-stream");
assert.equal(unknown.supported,false);
console.log("ECHO cloud document extraction tests passed.");
