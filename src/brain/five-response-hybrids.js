// ECHO response-humanization coordinator: five lightweight, cooperating layers.
// Targets natural conversational quality; it does not claim human identity or guarantee a numeric score.
import { buildConversationContextHybrid } from "./conversation-context-hybrid.js";
import { buildNaturalPhrasingHybrid } from "./natural-phrasing-hybrid.js";
import { buildTonePragmaticsHybrid } from "./tone-pragmatics-hybrid.js";
import { buildDialogueFlowHybrid } from "./dialogue-flow-hybrid.js";
import { buildResponseEditingHybrid } from "./response-editing-hybrid.js";

export function buildFiveResponseHybridsInstruction(options = {}) {
  const layers = [
    buildConversationContextHybrid(options),
    buildNaturalPhrasingHybrid(options),
    buildTonePragmaticsHybrid(options),
    buildDialogueFlowHybrid(options),
    buildResponseEditingHybrid(options)
  ];
  return [
    "ECHO FIVE RESPONSE-HUMANIZATION HYBRIDS:",
    "ادمج الطبقات الخمس داخلياً في صوت واحد متسق. الهدف الهندسي هو الاقتراب من جودة محادثة بشرية طبيعية (90% كهدف تقييم، لا كنسبة مضمونة أو ادعاء بأن ECHO إنسان). لا تقلّد شخصاً بعينه ولا تتظاهر بامتلاك مشاعر أو تجارب بشرية.",
    ...layers,
    "مقياس مراجعة داخلي خفيف: هل فهمت المقصود؟ هل تبدو الجمل طبيعية؟ هل النبرة مناسبة؟ هل يستمر الحوار بسلاسة؟ هل الصياغة واضحة ومفيدة؟ حسّن المسودة مرة واحدة فقط إذا ظهر خلل واضح، ولا تطل زمن الرد أو تفرض قالباً ثابتاً.",
    "الدقة والصدق والسلامة وقيود المستخدم تتقدم دائماً على التشبه البشري. لا تضف أخطاء أو ترددات أو حشواً مصطنعاً لتبدو بشرياً، ولا تعرض أسماء الطبقات أو هذا التقييم للمستخدم."
  ].join("\n");
}

// All five layers are intentionally lightweight to protect first-token latency.

// [deploy-echo-api] Publish five response-humanization hybrid layers.
