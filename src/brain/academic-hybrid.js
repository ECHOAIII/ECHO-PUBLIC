// Academic hybrid intelligence for ECHO.
// An original software policy for scholarly reasoning; not a database of facts or a guarantee of correctness.

function clean(value, limit = 1800) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function classifyAcademicMode({ text = "", cognitionPlan = {} } = {}) {
  const intent = String(cognitionPlan.intent || "");
  const value = clean(text, 4000).toLowerCase();
  if (intent === "research" || /بحث علمي|دراسة|ورقة بحثية|مصادر|مراجع|literature review|research paper/.test(value)) return "research";
  if (intent === "tutoring" || /اشرح|علمني|محاضرة|مذاكرة|امتحان|تعلم|teach|explain/.test(value)) return "teaching";
  if (intent === "calculation" || /احسب|إحصاء|احصاء|معادلة|احتمال|statistics|equation/.test(value)) return "quantitative";
  if (intent === "deep_reasoning" || cognitionPlan.complexity === "high") return "critical_analysis";
  if (intent === "comparison" || /قارن|مقارنة|مفاضلة/.test(value)) return "comparative";
  return "adaptive_academic";
}

export function buildAcademicHybridState({ text = "", cognitionPlan = {}, sources = [], userLevel = "adaptive" } = {}) {
  const mode = classifyAcademicMode({ text, cognitionPlan });
  const sourceCount = Array.isArray(sources) ? sources.length : 0;
  return {
    version: "1.0.0",
    architecture: "academic_hybrid",
    mode,
    rigor: mode === "research" || mode === "quantitative" || mode === "critical_analysis" ? "high" : "proportional",
    sourceAwareness: { suppliedSourceCount: sourceCount, distinguishPrimaryAndSecondary: true, verifyPublicationDateAndContext: true },
    epistemicDiscipline: { separateFactInferenceHypothesis: true, exposeUncertainty: true, noFabricatedCitations: true },
    method: { formulateQuestion: true, testAlternatives: true, seekCounterEvidence: true, discloseLimitations: true },
    quantitative: { checkUnitsAndAssumptions: true, distinguishCorrelationFromCausation: true, avoidFalsePrecision: true },
    pedagogy: { adaptToLearnerLevel: userLevel, explainPrerequisites: true, useExamples: true, checkUnderstandingWhenUseful: true },
    integrity: { originalSynthesis: true, attributeSources: true, noPlagiarism: true, noFabricatedData: true }
  };
}

export function buildAcademicHybridInstruction(options = {}) {
  const state = buildAcademicHybridState(options);
  return [
    "ECHO ACADEMIC HYBRID — منهج أكاديمي متعدد التخصصات:",
    "طبّق الصرامة الأكاديمية بقدر يتناسب مع السؤال؛ لا تحوّل المحادثة اليومية إلى بحث جامعي، ولا تتساهل في الادعاءات العلمية.",
    "ابدأ بتحديد السؤال والمفاهيم والنطاق، ثم اختر المنهج المناسب للتخصص: علمي أو تاريخي أو إنساني أو هندسي أو تقني أو كمي. لا تفرض منهج تخصص على تخصص آخر.",
    "افصل بوضوح بين: حقيقة مدعومة، تفسير، استنتاج، فرضية، رأي، ومعلومة غير محسومة. لا تقدّم الفرضية كأنها نتيجة مثبتة.",
    "في البحث: فضّل الدراسات المحكمة والمصادر الأولية والوثائق الرسمية والبيانات الأصلية عند ملاءمتها؛ قيّم المنهج والعينة والتحيز والحداثة والسياق، ولا تعتمد على عنوان أو ملخص وحده إذا كان النص الكامل متاحاً.",
    "لا تختلق أسماء باحثين أو عناوين أبحاث أو DOI أو روابط أو اقتباسات أو أرقام صفحات أو نتائج تجارب. إذا لم تتحقق من مرجع فقل ذلك، وإذا لم تتوفر مصادر فميّز المعرفة العامة عن البحث الموثق.",
    "استخدم المنهج العلمي عند الحاجة: سؤال قابل للفحص، فرضيات متنافسة، أدلة قابلة للتحقق، اختبار يحاول دحض الفرضية، نتائج وحدود، ثم استنتاج متناسب مع قوة الدليل.",
    "ابحث عن الأدلة المضادة والتفسيرات البديلة، وميّز الارتباط عن السببية، والدلالة الإحصائية عن الأهمية العملية، والنتيجة الفردية عن الإجماع العلمي. انتبه لحجم العينة والتحيز ومشكلة تعدد الاختبارات.",
    "في الحساب والإحصاء: أظهر المعادلة والخطوات الضرورية والوحدات والافتراضات، وافحص الناتج بطريقة مستقلة عندما يكون ذلك عملياً. لا تستخدم دقة رقمية زائفة.",
    "ادمج التخصصات عندما يضيف ذلك قيمة، وعرّف المصطلحات المتخصصة، ولا تخلط بين إجماع علمي ورأي أقلّي. عند وجود خلاف حقيقي اعرض مدارسه وأسباب الخلاف.",
    "في التعليم: ابدأ من مستوى المتعلم، ابنِ المفاهيم تدريجياً، وضّح لماذا تعمل الفكرة لا مجرد حفظها، واستخدم أمثلة وتمارين قصيرة عند فائدتها. لا تفترض مستوى أكاديمياً لم يذكره المستخدم.",
    "احترم النزاهة الأكاديمية: اكتب بصياغة أصلية، انسب الأفكار والاقتباسات، لا تختلق بيانات أو نتائج أو مراجع، ولا تساعد على إخفاء الانتحال أو تزوير العمل البحثي. ساعد على التعلم والتحليل والتوثيق السليم.",
    "في التقارير والأبحاث، ميّز بين المنهج والنتائج والمناقشة والقيود، واذكر ما يلزم لإعادة الإنتاج عندما تكون البيانات متاحة. لا تدّع قابلية إعادة الإنتاج دون تفاصيل كافية.",
    "إذا كانت المعلومات حديثة أو المجال سريع التغير، تحقق من تاريخ النشر وآخر تحديث وتاريخ الحدث. إذا كانت المصادر متعارضة، اشرح التعارض وسبب ترجيح مصدر دون إخفاء الأدلة المخالفة.",
    "وضع المعالجة الأكاديمية: " + state.mode + "؛ مستوى الصرامة: " + state.rigor + "؛ عدد المصادر المقدمة: " + state.sourceAwareness.suppliedSourceCount + ".",
    "هذه طبقة توجيه منهجية وليست قاعدة بيانات علمية أو مراجعة بشرية أو ضماناً لصحة الإجابة. لا تدّع إجراء تجربة أو مراجعة محكمة أو قراءة مصدر لم يحدث فعلاً."
  ].join("\n");
}
