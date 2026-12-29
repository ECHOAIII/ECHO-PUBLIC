const EXPLICIT_SEARCH = /(?:ابحث|ابحث\s+لي|دور\s+على|دوّر\s+على|هات\s+مصادر|مصادر\s+موثوقة|اعثر\s+على|فتش\s+عن|افتح\s+الرابط|افتح\s+الموقع|تحقق\s+من|تأكد\s+من|قارن\s+(?:ال)?أسعار|قارن\s+(?:ال)?اسعار|أسعار\s+.*(?:حالي|اليوم|الآن)|اسعار\s+.*(?:حالي|اليوم|الان)|نتيجة|مباراة|ماتش|الدوري|مواعيد\s+المباريات|ترتيب\s+الدوري|الأخبار|(?:^|[^\\u0600-\\u06FF])(?:اخبار|أخبار)(?=$|[^\\u0600-\\u06FF])|آخر\s+الأخبار|احدث\s+الأخبار|أحدث\s+الأخبار|ماذا\s+يحدث|ما\s+الذي\s+يحدث|فيه\s+ايه\s+في|فيه\s+إيه\s+في|ايه\s+اللي\s+بيحصل|إيه\s+اللي\s+بيحصل|أحداث|احداث|آخر\s+تطورات|اخر\s+تطورات|الآن|حاليًا|حالياً|الحالي|الحالية|القادمة|القادم|المقبل|بكرة|غدًا|غدا|امبارح|أمس|هذا\s+الأسبوع|هذا\s+الشهر|آخر\s+تحديث|أحدث\s+إصدار|النسخة\s+الأحدث|مباشر|كم\s+سعر|سعر\s+الآن|سعر\s+حالي|حالة\s+الطقس|الطقس\s+اليوم|current|currently|latest|recent|today|tonight|tomorrow|yesterday|upcoming|this\s+week|this\s+month|right\s+now|live|what\s+happened|what(?:'|’)s\s+happening|who\s+won|breaking\s+news|recent\s+news|price(?:s)?|exchange\s+rate|weather|forecast|score|match\s+result|standings|fixtures|schedule|stock\s+price|newest\s+version|latest\s+release|as\s+of\s+20(?:2[5-9]|3[0-9])|\b20(?:2[5-9]|3[0-9])\b)/iu;
const SEARCH_OPT_OUT = /(?:بدون\s+بحث|من\s+معرفتك\s+فقط|لا\s+تبحث|متبحثش|مش\s+عايز\s+بحث|دون\s+الإنترنت|دون\s+الانترنت|بدون\s+إنترنت|بدون\s+انترنت|no\s+web\s+search|do\s+not\s+search|without\s+(?:web|internet))/iu;

export function shouldSearchWeb(value, options = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return false;
  if (SEARCH_OPT_OUT.test(text)) return false;
  if (options.force === true) return true;
  if (/https?:\/\/[^\s<>"']+/iu.test(text)) return true;
  return EXPLICIT_SEARCH.test(text);
}
