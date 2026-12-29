// Production release: focused multi-variant web query planning is enabled below.
const EXPLICIT_SEARCH = /(?:ابحث|ابحث\s+لي|دور\s+على|دوّر\s+على|هات\s+مصادر|مصادر\s+موثوقة|اعثر\s+على|فتش\s+عن|افتح\s+الرابط|افتح\s+الموقع|تحقق\s+من|تأكد\s+من|قارن\s+(?:ال)?أسعار|قارن\s+(?:ال)?اسعار|أسعار\s+.*(?:حالي|اليوم|الآن)|اسعار\s+.*(?:حالي|اليوم|الان)|نتيجة|مباراة|ماتش|الدوري|مواعيد\s+المباريات|ترتيب\s+الدوري|الأخبار|(?<![\p{L}\p{N}])(?:اخبار|أخبار)(?![\p{L}\p{N}])|آخر\s+الأخبار|احدث\s+الأخبار|أحدث\s+الأخبار|ماذا\s+يحدث|ما\s+الذي\s+يحدث|فيه\s+ايه\s+في|فيه\s+إيه\s+في|ايه\s+اللي\s+بيحصل|إيه\s+اللي\s+بيحصل|أحداث|احداث|آخر\s+تطورات|اخر\s+تطورات|الآن|حاليًا|حالياً|الحالي|الحالية|القادمة|القادم|المقبل|بكرة|غدًا|غدا|امبارح|أمس|هذا\s+الأسبوع|هذا\s+الشهر|آخر\s+تحديث|أحدث\s+إصدار|النسخة\s+الأحدث|مباشر|كم\s+سعر|سعر\s+الآن|سعر\s+حالي|حالة\s+الطقس|الطقس\s+اليوم|current|currently|latest|recent|today|tonight|tomorrow|yesterday|upcoming|this\s+week|this\s+month|right\s+now|live|what\s+happened|what(?:'|’)s\s+happening|who\s+won|breaking\s+news|recent\s+news|price(?:s)?|exchange\s+rate|weather|forecast|score|match\s+result|standings|fixtures|schedule|stock\s+price|newest\s+version|latest\s+release|as\s+of\s+20(?:2[5-9]|3[0-9])|\b20(?:2[5-9]|3[0-9])\b)/iu;
const SEARCH_OPT_OUT = /(?:بدون\s+بحث|من\s+معرفتك\s+فقط|لا\s+تبحث|متبحثش|مش\s+عايز\s+بحث|دون\s+الإنترنت|دون\s+الانترنت|بدون\s+إنترنت|بدون\s+انترنت|no\s+web\s+search|do\s+not\s+search|without\s+(?:web|internet))/iu;

function normalizeSocialText(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[؟?!.,،؛:()[\]{}"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SOCIAL_ONLY = /^(?:يا واحشنا وش اخبارك|يا وحشنا وش اخبارك|(?:اش|ايه|وش) اخبارك(?: (?:انتو|انتوا|وانتو|وانتم)(?: وهل)? ما (?:تسالون|يسالون|يسولون))?|السلام عليكم|وعليكم السلام|صباح الخير|مساء الخير|ازيك|ازيكم|اش اخبارك|ايه اخبارك|اخبارك ايه|ايه اخباركم|اخباركم ايه|ما اخبارك|وش اخبارك|شخبارك|ايش اخبارك|كيف حالك|كيفك|كيف امورك|شلونك|اشلونك|اخبارك|عامل ايه|عامله ايه|عاملين ايه|انت عامل ايه|انتي عامله ايه|انتوا عاملين ايه|انتو عاملين ايه|اهلا|اهلين|مرحبا|هاي|هلا|شكرا|متشكر|متشكرة|تسلم|تسلمي|تمام|ماشي|حلو|جميل|الحمد لله|بخير|كويس|كويسة|كويسين|انت طيب|انتي طيبه|ربنا يخليك|الله يخليك|good morning|good evening|hello|hi|hey|how are you|thanks|thank you|i am fine|im fine|all good)[.!؟?]*$/iu;

const FOLLOW_UP_ONLY = /^(?:كمل|كمّل|كمل من حيث وقفنا|كمل من حيث توقفنا|تابع|استمر|كمّل كلامك|وضح|وضح اكتر|وضح اكثر|اشرح اكتر|اشرح اكثر|ممكن توضح|ممكن تشرح|مش فاهم|مش فاهمه|مش واضح|مش واضحه|ازاي يعني|يعني كده|طب وبعدين|طيب وبعدين|وبعدين|وبعد كده|بعد كده|ليه كده|طب ليه|طيب ليه|و انت|وانت|و انتي|وانتي|و انتوا|وانتوا|طب|طيب|تمام كمل|تمام تابع|حلو كمل|قول تاني|عيد تاني|كرر تاني|اختصر|لخص|بالتفصيل|بشكل ابسط|ببساطه|من فضلك كمل|go on|continue|keep going|explain more|why|how so|and you|what next|tell me more|repeat that|simplify|summarize)[.!؟?]*$/iu;

export function classifyConversationMessage(value) {
  const text = normalizeSocialText(value);
  if (!text || text.length > 120) return null;
  if (SOCIAL_ONLY.test(text)) return /^(?:شكرا|متشكر|متشكرة|تسلم|تسلمي|تمام|ماشي|حلو|جميل|الحمد لله|بخير|كويس|كويسة|كويسين|thanks|thank you|i am fine|im fine|all good)/iu.test(text)
    ? "acknowledgement"
    : "greeting";
  if (FOLLOW_UP_ONLY.test(text)) return "follow_up";
  return null;
}

export function isConversationalMessage(value) {
  return classifyConversationMessage(value) !== null;
}


const SEARCH_PREFIX = /^(?:(?:من فضلك|لو سمحت|ممكن)\\s+)?(?:ابحث(?:\\s+لي)?(?:\\s+عن)?|دور\\s+على|دوّر\\s+على|هات\\s+مصادر|اعثر\\s+على|فتش\\s+عن|search(?:\\s+for)?|find(?:\\s+me)?|look\\s+up)\\s*/iu;
const QUESTION_FILLERS = /\\b(?:ما|ماذا|هل|ايه|إيه|عايز\\s+اعرف|اريد\\s+معرفة|what|who|when|where|why|how|latest|current)\\b/giu;

export function buildSearchQueryVariants(value, maxVariants = 2) {
  const original = String(value || "").replace(/\\s+/g, " ").trim().slice(0, 500);
  if (!original) return [];
  const compact = original
    .replace(SEARCH_PREFIX, "")
    .replace(QUESTION_FILLERS, " ")
    .replace(/[؟?!.,،؛:()[\\]{}"']/g, " ")
    .replace(/\\s+/g, " ")
    .trim()
    .slice(0, 420);
  const variants = [original];
  if (compact.length >= 8 && compact.toLocaleLowerCase() !== original.toLocaleLowerCase()) variants.push(compact);
  return [...new Set(variants)].slice(0, Math.max(1, Math.min(Number(maxVariants) || 2, 2)));
}

export function shouldSearchWeb(value, options = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return false;
  if (SEARCH_OPT_OUT.test(text)) return false;
  if (options.force === true) return true;
  if (/https?:\/\/[^\s<>"']+/iu.test(text)) return true;
  if (isConversationalMessage(text)) return false;
  return EXPLICIT_SEARCH.test(text);
}
