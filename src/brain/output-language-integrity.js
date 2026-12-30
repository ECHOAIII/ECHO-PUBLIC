const CJK = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF]/gu;
const CJK_ONE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF]/u;
const CJK_RUN = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF]+/gu;
const CORRUPTION = /[\uFFFD\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/gu;
const DANGEROUS_BIDI = /[\u202A-\u202E\u2066-\u2069\uFEFF]/gu;
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/u;
const LATIN = /[A-Za-z\u00C0-\u024F]/u;
const CJK_REQUEST = /(?:بالصيني|بالصينية|باللغة الصينية|بالياباني|باليابانية|باللغة اليابانية|بالكوري|بالكورية|باللغة الكورية|in chinese|to chinese|in japanese|to japanese|in korean|to korean|中文|日本語|한국어)/iu;
const PROTECTED = /\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]*\x60|https?:\/\/[^\s)]+|\[[^\]]+\]\([^)]+\)/gu;
const SAFE_FAILURE = "تعذر تكوين رد واضح بسبب خلل في النص الناتج. أعد إرسال طلبك للمحاولة مرة أخرى.";

export function detectOutputLanguageIntent(userText = "") {
 const source=String(userText||"");
 return {primaryLanguage:ARABIC.test(source)?"ar":LATIN.test(source)?"latin":"unknown",requestedCjk:CJK_REQUEST.test(source),sourceCjk:[...(source.match(CJK)||[]).join("")]};
}
export function buildOutputLanguageIntegrityInstruction({userText="",voiceMode=false}={}) {
 const intent=detectOutputLanguageIntent(userText);
 const rule=intent.requestedCjk
  ?"استخدم اللغة الصينية أو اليابانية أو الكورية التي طلبها المستخدم فقط، ولا تخلط أنظمة الكتابة."
  :intent.primaryLanguage==="ar"
   ?"اكتب بالعربية وباللهجة المصرية عند ملاءمتها. لا تُدخل حروفاً صينية أو يابانية أو كورية إلا في اقتباس مقصود أو كود أو رابط أو اسم موثق."
   :intent.primaryLanguage==="latin"
    ?"أجب بلغة المستخدم الأساسية ولا تُدخل أنظمة كتابة غير مطلوبة."
    :"اختر لغة واضحة تتفق مع الطلب ولا تخلط أنظمة الكتابة عشوائياً.";
 return ["ECHO OUTPUT LANGUAGE INTEGRITY:",rule,"حافظ على الاقتباسات والكود والروابط والأسماء والمصطلحات الصحيحة.","لا تُخرج محارف تالفة أو محارف تحكم أو شذرات وسيطة.","إذا لم تفهم مصطلحاً، وضّح ذلك بدلاً من اختراع رموز.",voiceMode?"اجعل النص المنطوق والمكتوب باللغة نفسها.":"راجع اتساق اللغة قبل الإرسال."].join("\n");
}
function cleanUnicode(value) {
 const before=String(value??"");
 const cleaned=before.normalize("NFC").replace(CORRUPTION,"").replace(DANGEROUS_BIDI,"").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0080-\u009F]/g,"");
 return {text:cleaned,changed:cleaned!==before};
}
export function sanitizeOutputChunk(text,userText="") {
 const value=cleanUnicode(text).text;
 const intent=detectOutputLanguageIntent(userText);
 if(intent.requestedCjk)return value;
 const allowed=new Set(intent.sourceCjk);
 return [...value].filter(ch=>!CJK_ONE.test(ch)||allowed.has(ch)).join("");
}
export function sanitizeUnexpectedOutput(text,userText="") {
 const original=String(text??"");
 const unicode=cleanUnicode(original);
 const intent=detectOutputLanguageIntent(userText);
 if(intent.requestedCjk)return {text:unicode.text,cleanedText:unicode.text,changed:unicode.changed,blocked:false,removed:0};
 const spans=[];
 let masked=unicode.text.replace(PROTECTED,span=>{const key="ECHOPROTECTED"+spans.length+"TOKEN";spans.push([key,span]);return key;});
 const sourceRuns=[...new Set(String(userText||"").match(CJK_RUN)||[])].sort((a,b)=>b.length-a.length);
 const preserved=[];
 for(const sourceRun of sourceRuns){
  const key="ECHOSOURCETEXT"+preserved.length+"TOKEN";
  if(masked.includes(sourceRun)){masked=masked.split(sourceRun).join(key);preserved.push([key,sourceRun]);}
 }
 let removed=0;
 masked=masked.replace(CJK_RUN,run=>{removed+=[...run].length;return "";});
 for(const [key,value] of preserved)masked=masked.split(key).join(value);
 for(const [key,span] of spans)masked=masked.split(key).join(span);
 const cleaned=masked.replace(/[ \t]{2,}/g," ").replace(/ *\n */g,"\n").replace(/\n{3,}/g,"\n\n").trim();
 const severe=removed>=8||(removed>=4&&original.length>=24&&removed/original.length>0.18);
 const changed=unicode.changed||removed>0||cleaned!==original;
 return {text:severe?SAFE_FAILURE:cleaned,cleanedText:cleaned,changed,blocked:severe,removed,reason:severe?"unexpected_script_contamination":changed?"unicode_cleanup":null};
}
export function containsUnexpectedCjk(text,userText="") {
 return sanitizeUnexpectedOutput(text,userText).removed>0;
}
