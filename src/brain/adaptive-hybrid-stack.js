// Adaptive hybrid stack: keep the reasoning layers that matter for this request,
// instead of injecting every specialist instruction into every prompt.
import { buildHumanHybridInstruction } from "./human-hybrid.js";
import { buildDomainHybridInstruction } from "./domain-hybrid-system.js";
import { buildFiveResponseHybridsInstruction } from "./five-response-hybrids.js";
import { buildAcademicHybridInstruction } from "./academic-hybrid.js";
import { buildIslamicFiftyHybridsInstruction } from "./islamic-fifty-hybrids.js";
import { buildMultilingualProofreadingFiftyInstruction } from "./multilingual-proofreading-fifty.js";
import { buildEgyptianFiftyHybridsInstruction } from "./egyptian-fifty-hybrids.js";
import { buildEgyptianCorrectionEightyInstruction } from "./egyptian-correction-eighty.js";

const ISLAMIC_RE = /(?:القرآن|قرآن|آية|آيات|حديث|أحاديث|السنة|السيرة|فقه|فتوى|حلال|حرام|صلاة|زكاة|صيام|حج|عمرة|عقيدة|تفسير|مذهب|ميراث|ربا|صدقة|دعاء|الله|النبي|الرسول|الإسلام|مسلم)/u;
const EGYPTIAN_RE = /(?:إيه|ايه|ازاي|ازاى|عايز|عاوز|مش|مفيش|ليه|كده|ده|دي|دلوقتي|لسه|بقى|علشان|عشان|إنت|انت|احنا|هت|هن|ماشي|تمام|كويس|جامد|بتاع|بتاعة|أوي|اوي)/u;
const ACADEMIC_RE = /(?:research|academic|paper|study|citation|methodology|statistics|explain|teach|lesson|algorithm|compare|تحليل|بحث|مصادر|مراجع|دراسة|علمي|أكاديمي|إحصاء|معادلة|برهان|قارن|مقارنة|اشرح|علمني|درس|امتحان)/iu;

export function selectHybridStack({ text = "", cognitionPlan = {}, voiceMode = false } = {}) {
  const value = String(text || "").slice(0, 5000);
  const hasArabic = /[\u0600-\u06ff]/u.test(value);
  const hasOtherScript = /[\u0400-\u04ff\u0370-\u03ff\u0590-\u05ff\u0900-\u097f\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff]/u.test(value);
  const intent = String(cognitionPlan.intent || "");
  const academic = ["research", "calculation", "deep_reasoning", "tutoring", "teaching", "comparison"].includes(intent) || ACADEMIC_RE.test(value);
  const egyptian = hasArabic && EGYPTIAN_RE.test(value);
  return {
    human: true,
    domain: true,
    response: true,
    academic,
    islamic: ISLAMIC_RE.test(value),
    multilingual: hasArabic || hasOtherScript || /[^\x00-\x7f]/u.test(value),
    egyptian,
    egyptianCorrection: hasArabic,
    voiceMode: voiceMode === true
  };
}

export function buildAdaptiveHybridStackInstruction(options = {}) {
  const text = String(options.text || "");
  const profile = selectHybridStack(options);
  const parts = [
    buildHumanHybridInstruction(options),
    buildDomainHybridInstruction(options),
    buildFiveResponseHybridsInstruction(options)
  ];
  if (profile.academic) parts.push(buildAcademicHybridInstruction(options));
  if (profile.islamic) parts.push(buildIslamicFiftyHybridsInstruction(options));
  if (profile.multilingual) parts.push(buildMultilingualProofreadingFiftyInstruction(options));
  if (profile.egyptian) parts.push(buildEgyptianFiftyHybridsInstruction(options));
  if (profile.egyptianCorrection) parts.push(buildEgyptianCorrectionEightyInstruction(options));
  return parts.filter(part => typeof part === "string" && part.trim()).join("\n\n");
}
