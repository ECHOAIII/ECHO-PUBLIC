const EXPLICIT_SEARCH = /(?:ابحث|ابحث\s+لي|دور\s+على|دوّر\s+على|هات\s+مصادر|مصادر\s+موثوقة|اعثر\s+على|فتش\s+عن|افتح\s+الرابط|افتح\s+الموقع|تحقق\s+من|تأكد\s+من|قارن\s+الأسعار|سعر\s+اليوم|نتيجة\s+مباراة|مواعيد\s+المباريات|ترتيب\s+الدوري|الأخبار|اخبار|أخبار|آخر\s+الأخبار|احدث\s+الأخبار|أحدث\s+الأخبار|الآن|حاليًا|حالياً|اليوم|أمس|هذا\s+الأسبوع|هذا\s+الشهر|آخر\s+تحديث|أحدث\s+إصدار|النسخة\s+الأحدث|مباشر|كم\s+سعر|سعر\s+الآن|سعر\s+حالي|حالة\s+الطقس|الطقس\s+اليوم|current|latest|today|tonight|this\s+week|this\s+month|right\s+now|currently|live|breaking\s+news|recent\s+news|price\s+today|current\s+price|exchange\s+rate|weather|forecast|live\s+score|match\s+result|standings|fixtures|schedule|stock\s+price|newest\s+version|latest\s+release|as\s+of\s+20(?:2[5-9]|3[0-9])|\b20(?:2[5-9]|3[0-9])\b)/iu;
const SEARCH_OPT_OUT = /(?:بدون\s+بحث|من\s+معرفتك\s+فقط|لا\s+تبحث|متبحثش|مش\s+عايز\s+بحث|دون\s+الإنترنت|دون\s+الانترنت|بدون\s+إنترنت|بدون\s+انترنت|no\s+web\s+search|do\s+not\s+search|without\s+(?:web|internet))/iu;

export function shouldSearchWeb(value, options = {}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return false;
  if (options.force === true) return true;
  if (SEARCH_OPT_OUT.test(text)) return false;
  if (/https?:\/\/[^\s<>"']+/iu.test(text)) return true;
  return EXPLICIT_SEARCH.test(text);
}
