const MAX_EXPERIENCES = 16;
const STOP = new Set(["في","من","على","إلى","الى","عن","أن","إن","كان","كانت","هذا","هذه","ذلك","هو","هي","مع","بعد","قبل","ثم","ده","دي","the","and","for","from","with","that","this","then","was","were","are","is","to","of","in","on","a","an"]);

const RESULT_PATTERNS = [
  { status: "success", pattern: /(?:نجح(?:ت|نا)?|اشتغل(?:ت)?|حل(?:ت)?\s+المشكلة|اتحلت\s+المشكلة|تم\s+الحل|أعطى\s+نتيجة\s+جيدة|worked|succeeded|fixed\s+the\s+issue|successful)/iu },
  { status: "failure", pattern: /(?:فشل(?:ت|نا)?|مانجحش|لم\s+ينجح|ما\s+اشتغلش|لم\s+يعمل|لسه\s+المشكلة|استمر\s+الخطأ|failed|did not work|didn't work|unsuccessful|still broken)/iu },
  { status: "partial", pattern: /(?:نجح\s+جزئي|تحسن\s+جزئ|تحسن\s+لكن|قلل\s+المشكلة|حل\s+جزء|partially worked|partially fixed|improved but)/iu }
];
const TRIAL_PATTERN = /(?:جربت|جرّبت|حاولت|استخدمت|نفذت|طبقت|اختبرت|الحل\s+كان|المحاولة\s+كانت|the\s+attempt|i\s+tried|we\s+tried|tested|implemented|used)/iu;

function clean(value, max = 220) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}
function tokens(value) {
  return new Set((String(value || "").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])
    .filter(token => !STOP.has(token)));
}
function similarity(a, b) {
  const left = tokens(a), right = tokens(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const token of left) if (right.has(token)) common++;
  return common / Math.max(1, Math.min(left.size, right.size));
}
function extractExperience(memory) {
  const text = clean(memory.content, 700);
  if (!TRIAL_PATTERN.test(text)) return null;
  const result = RESULT_PATTERNS.map(item => ({ ...item, match: text.match(item.pattern) }))
    .filter(item => item.match)
    .sort((a, b) => a.match.index - b.match.index)[0];
  if (!result) return null;
  const trial = text.match(TRIAL_PATTERN);
  const beforeResult = text.slice(0, result.match.index).trim();
  const approach = clean(beforeResult.slice(Math.max(0, trial.index - 80)) || beforeResult);
  if (approach.length < 4) return null;
  const projectMatch = text.match(/(?:مشروع|منصة|تطبيق|نظام|project|platform|app|system)\s+([\p{L}A-Za-z0-9][\p{L}A-Za-z0-9._-]{1,40})/iu);
  const issueMatch = text.match(/(?:مشكلة|خطأ|عطل|بطء|تعطل|issue|error|bug|problem|latency)\s+([^.!?؛،]{3,100})/iu);
  return {
    id: String(memory.id),
    status: result.status,
    statusLabel: result.status === "success" ? "نجاح مذكور صراحةً" : result.status === "failure" ? "فشل مذكور صراحةً" : "تحسن جزئي مذكور صراحةً",
    approach,
    issue: issueMatch ? clean(issueMatch[1], 100) : "",
    project: projectMatch ? projectMatch[1].toLowerCase() : "",
    recordedAt: memory.created_at || null,
    evidence: clean(result.match[0], 60),
    sourceText: text
  };
}

export function buildExperienceLearningContext(memories, currentText, {
  selectedIds = null,
  maxExperiences = MAX_EXPERIENCES,
  minSimilarity = 0.16
} = {}) {
  const selected = selectedIds ? new Set([...selectedIds].map(String)) : null;
  const experiences = (Array.isArray(memories) ? memories : [])
    .filter(memory => memory && memory.id !== undefined && (!selected || selected.has(String(memory.id))))
    .map(extractExperience).filter(Boolean);
  const query = String(currentText || "");
  const ranked = experiences.map(item => ({
    ...item,
    relevance: similarity(query, item.sourceText),
    queryProjectMatch: item.project && new RegExp("(?:مشروع|منصة|تطبيق|نظام|project|platform|app|system)\\s+" +
      item.project.replace(/[.*+?^\u0024{}()|[\\]\\\\]/g, "\\\\$&"), "iu").test(query)
  })).filter(item => item.relevance >= minSimilarity || item.queryProjectMatch)
    .sort((a, b) => Number(b.queryProjectMatch) - Number(a.queryProjectMatch) ||
      b.relevance - a.relevance ||
      (Date.parse(b.recordedAt || "") || 0) - (Date.parse(a.recordedAt || "") || 0))
    .slice(0, Math.max(1, Math.min(20, Number(maxExperiences) || MAX_EXPERIENCES)));

  return {
    experiences: ranked,
    counts: {
      total: experiences.length,
      successful: experiences.filter(item => item.status === "success").length,
      failed: experiences.filter(item => item.status === "failure").length,
      partial: experiences.filter(item => item.status === "partial").length
    }
  };
}

export function formatExperienceLearningContext(result, { maxExperiences = 6 } = {}) {
  if (!result || !Array.isArray(result.experiences) || !result.experiences.length) return "";
  const items = result.experiences.slice(0, Math.max(1, Math.min(10, Number(maxExperiences) || 6)));
  const lines = items.map(item =>
    "- [" + item.statusLabel + "] ذكرى (" + item.id + ")" +
    (item.project ? "؛ المشروع: " + item.project : "") +
    (item.recordedAt ? "؛ تاريخ التسجيل: " + String(item.recordedAt).slice(0, 10) : "") +
    "؛ المحاولة: " + item.approach +
    (item.issue ? "؛ المشكلة المذكورة: " + item.issue : "") +
    "؛ الدليل النصي: " + item.evidence
  );
  return [
    "تعلم من التجارب السابقة ذات الصلة:",
    ...lines,
    "قواعد الاستخدام: هذه نتائج مستخرجة فقط من ذكريات تصرح بمحاولة ونتيجة. اعتبر النجاح/الفشل تقريرًا منسوبًا للنص وليس تحققًا تقنيًا مستقلًا. لا تعمم نتيجة تجربة على بيئة مختلفة دون فحص. لا تكرر محاولة فاشلة مطابقة دون تفسير أو تغيير واضح. إذا لم توجد تجربة مشابهة، صرّح بذلك واقترح اختبارًا صغيرًا قابلًا للتحقق. لا تدّعِ أنك نفذت تجربة جديدة أو تحققت من نجاحها ما لم يحدث ذلك فعليًا."
  ].join("\n");
}
