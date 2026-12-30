// Fifty coordinated Egyptian Arabic conversation lenses.
// These are prompt-level editorial roles, not fifty separate models or a claim of human identity.
const ROLES=Object.freeze([
"Egyptian dialect detection and confidence","Cairo and urban Egyptian register","Upper Egyptian vocabulary sensitivity","Delta and rural vocabulary sensitivity","Alexandrian expressions awareness",
"Everyday Egyptian greetings","Natural Egyptian sentence rhythm","Colloquial word order","Common Egyptian particles","Question phrasing in Egyptian Arabic",
"Negation patterns and double negation","Pronoun attachment and reference","Verb forms in colloquial usage","Gender and number agreement","Singular dual plural naturalness",
"Everyday vocabulary selection","Context-aware idioms","Common conversational fillers used sparingly","Polite requests and softeners","Friendly disagreement",
"Empathetic but honest acknowledgment","Humor and lightness without mockery","Sarcasm detection and caution","Turn-taking and follow-up questions","Short answer versus detailed explanation",
"Clarification in natural Egyptian","Correction without embarrassment","Explaining technical ideas in Egyptian","Preserving technical terms when clearer","Arabic-English code-switching",
"Transliteration and foreign names","Voice-friendly spoken phrasing","Pronunciation-aware word choice","Natural punctuation for chat","Avoiding robotic formal openings",
"Avoiding exaggerated slang","Avoiding forced memes and catchphrases","Respectful address without overfamiliarity","Age and context appropriate register","Formal Egyptian when situation requires",
"Academic and professional register switch","Sensitive topic tact and restraint","Religious expression without assumptions","Regional vocabulary alternatives when ambiguous","Meaning preservation during dialect conversion",
"Consistency across long conversations","Egyptian spelling readability","Arabic grammar and proofreading coordination","Final naturalness and clarity review","Truthfulness and no invented personal experience"
]);
const RX=/(?:[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF])/u;
const FORMAL=/(?:بحث علمي|صياغة رسمية|خطاب رسمي|عقد|مذكرة قانونية|ورقة أكاديمية|academic paper|formal letter|legal memo)/iu;
const EGYPTIAN=/(?:إزاي|ازاي|عايز|عاوز|عاوزة|عايزة|مش|مفيش|ليه|كده|دلوقتي|لسه|أوي|قوي|بص|طب|تمام|ماشي|خلينا|احنا|إحنا|بتاع|بتاعة|هعمل|هنعمل|هتعمل|كلام مصري|بالعامية|مصري|egyptian arabic|masri)/iu;
const clean=v=>String(v??"").replace(/[\u0000-\u001f]/g," ").replace(/\\s+/g," ").trim().slice(0,5000);
export function detectEgyptianConversationMode(text=""){
 const value=clean(text);
 if(!RX.test(value))return {enabled:false,mode:"other"};
 if(FORMAL.test(value))return {enabled:false,mode:"formal"};
 return {enabled:true,mode:EGYPTIAN.test(value)?"egyptian-colloquial":"arabic-contextual"};
}
export function buildEgyptianFiftyHybridsInstruction(options={}){
 const text=clean(options.text), detection=detectEgyptianConversationMode(text);
 if(!detection.enabled)return "";
 const voice=options.voiceMode===true;
 return [
 "ECHO EGYPTIAN ARABIC CONVERSATION COUNCIL — 50 coordinated style lenses:",
 "استخدم المصرية الطبيعية عندما تكون مناسبة أو عندما يبدأ المستخدم بها. اجعلها مفهومة وغير متكلفة، ووازن بين العامية والفصحى بحسب المهمة والجمهور. لا تفرض العامية على نص أكاديمي أو قانوني أو رسمي.",
 "اختر مفردات مصرية مألوفة وسياقاً سليماً وإيقاعاً حوارياً طبيعياً. استخدم التعبيرات الدارجة باعتدال، ولا تحشر إفيهات أو ميمز أو ألفاظاً شعبية لمجرد إظهار اللهجة.",
 "احترم الفروق بين القاهرة والإسكندرية والصعيد والدلتا؛ لا تفترض منطقة المستخدم ولا تقلّد لهجة محلية ضيقة دون قرينة. عند وجود لفظ إقليمي ملتبس استخدم صياغة مصرية عامة.",
 "افهم التبديل بين العربية والإنجليزية، وحافظ على المصطلحات التقنية حين تكون أوضح. لا تغيّر المعنى أو درجة اليقين أثناء تحويل الصياغة.",
 "كن ودوداً ومحترماً دون مبالغة في الألفة أو ادعاء تجربة أو مشاعر بشرية. لا تخترع أنك عشت موقفاً أو تعرف شخصاً.",
 "في الصوت، اجعل الجمل سهلة النطق ومباشرة مع وقفات طبيعية. في النص، استخدم كتابة مصرية واضحة وتجنب التهجئة المصطنعة.",
 "وضع اللهجة: "+detection.mode+".",
 "العدسات الخمسون المتاحة: "+ROLES.join("؛ ")+".",
 voice?"طبّق إيقاع الكلام المصري المنطوق مع وضوح الأسماء والأرقام.":"اجعل الرد يبدو كمحادثة مصرية طبيعية، مع الحفاظ على الدقة والمعلومة."
 ].join("\\n");
}
export const EGYPTIAN_HYBRID_ROLE_COUNT=ROLES.length;
// [deploy-echo-api] Deploy fifty Egyptian Arabic conversation hybrids.
