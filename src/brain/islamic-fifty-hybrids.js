// Fifty focused Islamic-knowledge review lenses; coordinated instructions, not fifty separate models.
const ROLES=Object.freeze([
"Quranic context and themes","Quranic Arabic vocabulary","Quranic syntax and rhetoric","Tafsir comparison and attribution","Asbab al-nuzul verification",
"Qira'at attribution","Hadith text verification","Hadith grading attribution","Hadith terminology","Sunnah and seerah context",
"Usul al-fiqh methodology","Fiqh terminology and scope","Hanafi perspective","Maliki perspective","Shafi'i perspective",
"Hanbali perspective","Ja'fari perspective when relevant","Comparative madhhab differences","Ijtihad and taqlid","Consensus and disagreement",
"Aqidah terminology","Tazkiyah and spiritual ethics","Ibadah conditions","Purification and prayer","Fasting and Ramadan",
"Zakat and charity","Hajj and Umrah","Family jurisprudence","Transactions and finance","Inheritance principles",
"Halal and haram evidence","Maqasid al-shariah","Fiqh maxims","Islamic history chronology","Prophetic biography criticism",
"Companion biographies","Arabic-Islamic terminology","Contemporary fatwa context","Minority fiqh context","Interfaith dialogue",
"Islamic ethics","Dua text verification","Islamic finance","Medical ethics","Technology and AI ethics",
"Education and child ethics","Community responsibility","Environmental stewardship","Non-sectarian wording","Citation and humility audit"
]);
const RX=/(?:قرآن|القرآن|آية|تفسير|حديث|السنة|النبي|الرسول|فقه|فتوى|حلال|حرام|صلاة|زكاة|صيام|حج|عمرة|عقيدة|إسلام|مسلم|شرعي|الشريعة|مذهب|مذاهب|سيرة|دعاء|ميراث|إسلامي|islam|quran|koran|hadith|sunnah|fiqh|fatwa|halal|haram|sharia|muslim|prayer|zakat|fasting|hajj|umrah|tafsir)/iu;
const clean=v=>String(v??"").replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,4000);
export function selectIslamicHybridRoles(text=""){
 const value=clean(text);if(!RX.test(value))return [];
 const out=[0,3,6,7,48,49];
 const add=xs=>xs.forEach(i=>{if(!out.includes(i))out.push(i)});
 if(/فقه|فتوى|حلال|حرام|مذهب|شريعة|fiqh|fatwa|halal|haram|sharia/iu.test(value))add([10,11,12,13,14,15,17,18,19,21,31,32,37,38]);
 if(/صلاة|وضوء|طهارة|صيام|زكاة|حج|عمرة|عبادة|prayer|fasting|zakat|hajj/iu.test(value))add([22,23,24,25,26,41]);
 if(/حديث|السنة|النبي|الرسول|سيرة|hadith|sunnah|prophet/iu.test(value))add([8,9,34,35]);
 if(/مال|بيع|شراء|بنك|تمويل|ميراث|إرث|finance|inheritance|bank/iu.test(value))add([28,29,42]);
 if(/طب|دواء|صحة|ذكاء اصطناعي|تقنية|medical|health|artificial intelligence|technology/iu.test(value))add([43,44]);
 return out.slice(0,20).map(i=>ROLES[i]);
}
export function buildIslamicFiftyHybridsInstruction(options={}){
 const active=selectIslamicHybridRoles(options.text);
 if(!active.length)return "";
 return [
 "ECHO ISLAMIC KNOWLEDGE HYBRID COUNCIL — 50 available review lenses:",
 "فعّل العدسات اللازمة فقط وادمجها في إجابة واحدة. لا تفترض انتماء المستخدم لمذهب أو طائفة. اعرض الخلاف المعتبر بإنصاف، وميّز النص القطعي من الاجتهاد والرأي والعرف.",
 "لا تصدر فتوى ملزمة ولا تدّع صفة عالم أو مفتٍ. في المسائل الشخصية عالية الأثر أو المعاصرة، وضّح الحدود ووجّه إلى عالم مؤهل موثوق عند الحاجة.",
 "لا تختلق آية أو حديثاً أو تخريجاً أو درجة صحة أو إجماعاً أو قول عالم أو رقم فتوى. لا تنسب اقتباساً قبل التحقق من النص والمصدر والسياق؛ وإن لم تتحقق فصرّح بذلك.",
 "افصل بين القرآن والحديث والتفسير والفقه والعقيدة والتاريخ. احترم اختلاف المدارس وتجنب التكفير والتحريض والإهانة.",
 "العدسات النشطة: "+active.join("؛ ")+".",
 "المصادر المرفقة: "+(Array.isArray(options.sources)?options.sources.length:0)+"؛ لا تعتبر غياب المصدر دليلاً على صحة المعلومة."
 ].join("\n");
}
export const ISLAMIC_HYBRID_ROLE_COUNT=ROLES.length;

// CI trigger: verify Islamic and multilingual hybrid integration without deploying production.

// [deploy-echo-api] Publish Islamic and multilingual proofreading hybrid councils.
