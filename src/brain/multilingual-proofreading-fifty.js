// Fifty multilingual editorial review lenses; one lightweight pass, not fifty model calls.
const ROLES=Object.freeze([
"language and script identification","language-boundary detection","Unicode normalization","orthography and spelling","grammar and morphology",
"syntax and word order","agreement and inflection","tense aspect and mood","articles and determiners","prepositions and postpositions",
"pronoun reference","lexical choice and collocation","idiom and naturalness","register consistency","dialect variation",
"punctuation conventions","capitalization and casing","diacritics and accents","quotation punctuation","sentence boundaries",
"paragraph cohesion","discourse transitions","semantic fidelity","ambiguity review","redundancy and concision",
"terminology consistency","names and transliteration","numbers dates and decimals","units currencies and locale","abbreviation consistency",
"Markdown structure","table clarity","RTL and LTR safety","Arabic hamza and alif","Arabic taa marbuta and haa",
"Arabic yaa and alif maqsura","Arabic punctuation and spacing","Arabic dialect and MSA","English spelling variety","French accents and agreement",
"Spanish accents and agreement","German capitalization and compounds","Portuguese diacritics","Slavic case and agreement","Indic script integrity",
"CJK punctuation and spacing","Southeast Asian segmentation","agglutinative morphology","politeness and honorifics","final meaning-preservation audit"
]);
const clean=v=>String(v??"").replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,4000);
const SCRIPTS=[["Arabic","[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]"],["Latin","[A-Za-z\u00C0-\u024F]"],["Cyrillic","[\u0400-\u052F]"],["Greek","[\u0370-\u03FF]"],["Hebrew","[\u0590-\u05FF]"],["Devanagari","[\u0900-\u097F]"],["Bengali","[\u0980-\u09FF]"],["Thai","[\u0E00-\u0E7F]"],["Japanese","[\u3040-\u30FF\u4E00-\u9FFF]"],["Korean","[\uAC00-\uD7AF]"],["Chinese","[\u4E00-\u9FFF]"]];
export function detectResponseScripts(text=""){const v=clean(text);return SCRIPTS.filter(([,p])=>new RegExp(p,"u").test(v)).map(([n])=>n)}
export function buildMultilingualProofreadingFiftyInstruction(options={}){
 const scripts=detectResponseScripts(options.text);
 return [
 "ECHO MULTILINGUAL PROOFREADING COUNCIL — 50 available editorial lenses:",
 "راجع لغة الرد الفعلية، وليس لغة واحدة مفترضة. حدّد اللغات وأنظمة الكتابة الظاهرة، وراجع المقاطع المختلطة كلٌّ وفق قواعد لغتها. عند الشك لا تخترع قاعدة أو تصحيحاً.",
 "صحّح الإملاء والنحو والصرف والتركيب والترقيم والاتساق والمصطلحات والأسماء والأرقام والتنسيق، مع الحفاظ على قصد المستخدم ونبرته ولهجته. لا تحوّل اللهجة إلى فصحى إلا عند الطلب أو الضرورة.",
 "راعِ اختلافات اللغات واللهجات وأنظمة الكتابة، ولا تطبق قاعدة لغة على أخرى. احترم التشكيل والعلامات المركبة واتجاه RTL/LTR.",
 "لا تغيّر أسماء الأشخاص أو الاقتباسات أو الأكواد أو المعادلات أو النصوص المنقولة، ولا تضف معلومة أو تغيّر درجة اليقين أثناء التحرير.",
 "العدسات الخمسون: "+ROLES.join("؛ ")+".",
 "أنظمة الكتابة المكتشفة في رسالة المستخدم: "+(scripts.join("، ")||"غير محدد؛ لا تجزم دون دليل")+".",
 options.voiceMode===true?"في الرد الصوتي، فضّل الجمل السهلة النطق مع سلامة اللغة دون طمس طبيعية الكلام.":"في الرد النصي، حافظ على تنسيق واضح واتجاه كتابة صحيح.",
 "نفّذ مراجعة نهائية واحدة خفيفة؛ لا تؤخر أول رمز ولا تستدعِ نموذجاً مستقلاً لمجرد التدقيق."
 ].join("\n");
}
export const MULTILINGUAL_PROOFREADING_ROLE_COUNT=ROLES.length;
