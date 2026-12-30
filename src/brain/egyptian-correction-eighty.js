// Eighty coordinated proofreading and response-correction lenses for Egyptian Arabic.
// Prompt-level editorial review: one generation pass, not eighty model calls.
const ROLES=Object.freeze([
"Egyptian dialect and register consistency","Cairo colloquial vocabulary accuracy","Alexandrian and regional word awareness","Avoiding false regional assumptions","Egyptian idiom correctness",
"Everyday phrase naturalness","Colloquial spelling normalization","Hamza placement in mixed Arabic text","Alif maqsura and ya distinction","Ta marbuta and ha distinction",
"Arabic letter choice and common typos","Word boundary and spacing repair","Repeated-letter cleanup","Punctuation and sentence boundaries","Arabic question mark and comma conventions",
"Colloquial negation structure","Verb conjugation in Egyptian usage","Past present and future forms","Imperative form naturalness","Pronoun suffix attachment",
"Subject verb agreement","Gender agreement","Singular plural agreement","Dual form handling when appropriate","Adjective agreement",
"Demonstrative pronoun usage","Relative pronoun usage","Preposition selection","Prepositional phrase naturalness","Pronoun reference clarity",
"Sentence order and syntax","Ellipsis and omitted subject clarity","Connectors and discourse markers","Cause and effect phrasing","Conditional sentence structure",
"Question formation","Question particle selection","Answer relevance and directness","Ambiguous phrase detection","Unclear referent repair",
"Idioms and fixed expressions","Literal translation detection","Arabic English code-switching cleanup","English technical term preservation","Foreign name spelling consistency",
"Numbers dates and units formatting","Numeral agreement in Arabic","Time and currency phrasing","Readable transliteration","Pronunciation-friendly wording",
"Voice transcript typo correction","Speech disfluency cleanup without meaning loss","Spoken versus written register","Text-to-speech sentence segmentation","Natural pause and punctuation placement",
"Tone consistency across reply","Politeness and tact","Avoiding excessive slang","Avoiding forced jokes and memes","Avoiding over-familiar address",
"Professional Egyptian register","Academic Arabic register preservation","Formal legal register preservation","Technical explanation clarity","Beginner-friendly wording",
"Meaning preservation during edits","Fact and uncertainty preservation","No invented supporting details","No deletion of important caveats","Quotation and code preservation",
"Markdown and list formatting","RTL and LTR mixed-script readability","Unicode normalization awareness","Dialect consistency across paragraphs","Avoiding contradictory wording",
"Conciseness without information loss","Redundancy removal","Final grammar and spelling proofread","Final naturalness and readability audit","Final semantic fidelity audit"
]);
const ARABIC=/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/u;
const EGYPTIAN=/(?:إزاي|ازاي|عايز|عاوز|عاوزة|عايزة|مش|مفيش|ليه|كده|دلوقتي|لسه|أوي|قوي|بص|طب|تمام|ماشي|خلينا|احنا|إحنا|بتاع|بتاعة|هعمل|هنعمل|هتعمل|بالعامية|مصري|مصرى|المصري|المصرية|egyptian arabic|masri)/iu;
const FORMAL=/(?:بحث علمي|صياغة رسمية|خطاب رسمي|عقد|مذكرة قانونية|ورقة أكاديمية|academic paper|formal letter|legal memo)/iu;
const clean=v=>String(v??"").replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,5000);
export function detectEgyptianCorrectionMode(text=""){
 const value=clean(text);
 if(!ARABIC.test(value))return {enabled:false,mode:"other"};
 if(FORMAL.test(value))return {enabled:true,mode:"formal-preserve"};
 return {enabled:true,mode:EGYPTIAN.test(value)?"egyptian-correction":"arabic-preserve-register"};
}
export function buildEgyptianCorrectionEightyInstruction(options={}){
 const detection=detectEgyptianCorrectionMode(options.text);
 if(!detection.enabled)return "";
 const voice=options.voiceMode===true;
 return [
 "ECHO EGYPTIAN ARABIC — 80-LENS RESPONSE PROOFREADING COUNCIL.",
 "قبل إرسال الإجابة، راجع المسودة داخلياً مراجعة لغوية نهائية واحدة وصحّح الأخطاء الواضحة فقط. لا تعرض خطوات المراجعة أو قائمة العدسات للمستخدم.",
 "إذا كان السياق مصرياً، استخدم عامية مصرية سليمة وطبيعية ومتسقة، لا فصحى متكلفة ولا عامية مصطنعة. صحّح الإملاء والنحو والصرف وتركيب الجملة وعلامات الترقيم دون محو صوت المستخدم أو تغيير المعنى.",
 "إذا كان النص رسمياً أو أكاديمياً أو قانونياً، حافظ على السجل الرسمي ولا تحوّله إلى عامية. وإذا لم تكن اللهجة مصرية بوضوح، حافظ على سجل المستخدم ولا تفرض المصرية.",
 "لا تعتبر كل اختلاف عامي خطأً نحوياً؛ ميّز بين العامية المقبولة والخطأ الذي يسبب لبساً. لا تفرط في تصحيح اللهجات أو تسوية الفروق الإقليمية.",
 "حافظ على الحقائق والأرقام والأسماء والمصطلحات والاقتباسات والكود والتحفظات ودرجة اليقين. لا تخترع معلومة لتعويض صياغة ناقصة، ولا تحذف تفصيلاً مهماً.",
 "اجعل الرد واضحاً ومباشراً ومترابطاً، وأزل التكرار والحشو فقط إذا لم يؤثر ذلك على المعنى. لا تفتعل إفيهات أو ألفاظاً شعبية أو ألفة زائدة.",
 "في الصوت، فضّل جملاً سهلة النطق وإيقاعاً طبيعياً. في النص، حافظ على كتابة عربية مقروءة واتجاه RTL سليم.",
 "نمط التصحيح: "+detection.mode+".",
 "العدسات الثمانون: "+ROLES.join("؛ ")+".",
 voice?"راجع سهولة النطق ومواضع الوقف مع الحفاظ على نفس المعنى.":"راجع سلامة الكتابة والقراءة مع الحفاظ على نفس المعنى."
 ].join("\n");
}
export const EGYPTIAN_CORRECTION_HYBRID_COUNT=ROLES.length;
// [deploy-echo-api] Deploy eighty Egyptian Arabic response-correction hybrids.
