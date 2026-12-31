// ECHO bounded multi-step planning and execution runtime.
const MAX_STEPS = 8;
const MAX_GOAL_CHARS = 1200;
const MAX_STEP_CHARS = 300;
const MAX_RESULT_CHARS = 1200;
const MAX_ERROR_CHARS = 500;
const DEFAULT_MAX_RETRIES = 1;

const TEMPLATES = {
  planning: [
    ["understand","تحديد الهدف والنتيجة المطلوبة","صياغة هدف قابل للتحقق","هل النتيجة المطلوبة محددة دون افتراضات؟"],
    ["decompose","تقسيم الهدف إلى خطوات واعتماديات","خريطة خطوات مرتبة","هل لكل خطوة مدخل ومخرج واضحان؟"],
    ["prepare","تحديد الموارد والقيود والمخاطر","قائمة قدرات وقيود ومخاطر","هل الموارد متاحة والصلاحيات كافية؟"],
    ["execute","تنفيذ الخطوات عبر الأدوات المتاحة والمصرح بها","نتائج تنفيذ موثقة","هل نُفذت الخطوات عبر أدوات فعلية فقط؟"],
    ["verify","فحص النتائج مقابل معايير النجاح","نتائج تحقق لكل مخرج","هل الأدلة تطابق معايير النجاح؟"],
    ["report","عرض النتيجة وما لم يكتمل","ملخص إنجاز وحدود","هل يميز التقرير بين المكتمل والمتعذر؟"]
  ],
  software_development: [
    ["requirements","تثبيت المتطلبات والقيود","قائمة متطلبات وحدود","هل التغيير يطابق طلب المستخدم ولا يغير بيانات غير مصرح بها؟"],
    ["inspect","فحص الملفات والبنية الحالية قبل التعديل","خريطة الملفات ونقاط الدمج","هل تم فحص التنفيذ الحالي قبل التعديل؟"],
    ["implement","تنفيذ أصغر تغيير متكامل وآمن","تغييرات محددة قابلة للمراجعة","هل التعديل محدود ومتوافق مع البنية الحالية؟"],
    ["test","تشغيل الاختبارات ذات الصلة","نتائج اختبارات فعلية","هل الاختبارات المطلوبة نجحت فعليًا؟"],
    ["review","مراجعة الفروقات والمخاطر والتوافق","مراجعة للتغييرات والمخاطر","هل لا توجد آثار جانبية أو ادعاءات غير مدعومة؟"],
    ["report","عرض التغييرات ونتائج التحقق","روابط الملفات ونتائج CI","هل يذكر التقرير ما نُشر وما لم ينشر؟"]
  ],
  research: [
    ["scope","تحديد سؤال البحث ونطاقه","سؤال بحث محدد","هل يطابق النطاق سؤال المستخدم؟"],
    ["collect","جمع الأدلة من مصادر موثوقة","مصادر ونصوص مسترجعة","هل المصادر موجودة وقابلة للفتح؟"],
    ["evaluate","تقييم حداثة المصادر وجودتها","تقييم موثق للمصادر","هل روعي التاريخ والموثوقية؟"],
    ["synthesize","مقارنة الأدلة واستخلاص النتائج","نتائج مقارنة مع أوجه الاتفاق والاختلاف","هل كل نتيجة مدعومة بالأدلة؟"],
    ["cite","ربط الادعاءات بمصادرها","إحالات لكل ادعاء خارجي","هل كل ادعاء خارجي له مصدر؟"],
    ["report","ذكر النتائج والقيود","إجابة مع حدود المعرفة","هل ذُكرت الفجوات وعدم اليقين؟"]
  ],
  file_analysis: [
    ["inspect","فحص نوع الملف والأجزاء المتاحة","قائمة الملفات وحالة القراءة","هل عُرف نوع كل ملف وحالة استخراجه؟"],
    ["extract","استخراج المحتوى ورصد الأجزاء غير المقروءة","نص مستخرج مع فجوات واضحة","هل تم تجنب تخمين الأجزاء غير المقروءة؟"],
    ["analyze","تحليل المحتوى وفق سؤال المستخدم","نتائج مرتبطة بمحتوى الملف","هل ترتبط كل نتيجة بمحتوى مستخرج؟"],
    ["verify","مطابقة النتائج مع المحتوى المستخرج","مطابقة أو اختلافات موثقة","هل يمكن إرجاع النتائج إلى المحتوى؟"],
    ["report","عرض النتيجة وحدود الاستخراج","ملخص وحدود واضحة","هل تم توضيح ما تعذر قراءته؟"]
  ],
  device_action: [
    ["understand","تحديد الإجراء والجهاز المستهدف","وصف إجراء محدد","هل الهدف والجهاز محددان؟"],
    ["authorize","التحقق من الصلاحية والموافقة المطلوبة","حالة تفويض موثقة","هل توجد أداة جهاز مسجلة وموافقة لازمة؟"],
    ["execute","تنفيذ إجراء مسموح عبر وسيط الجهاز المقيد فقط","نتيجة من وسيط الجهاز","هل نُفذ الإجراء عبر وسيط مصرح فقط؟"],
    ["verify","التحقق من حالة الجهاز بعد الإجراء","حالة فعلية بعد التنفيذ","هل تم التحقق من الحالة بدل افتراض النجاح؟"],
    ["report","توضيح ما تم وما تعذر","تقرير إجراء صريح","هل يميز التقرير بين التنفيذ والمحاولة؟"]
  ],
  calculation: [
    ["model","تحديد المعطيات والوحدات","تعبير ومعطيات واضحة","هل الوحدات والمعطيات متسقة؟"],
    ["compute","إجراء الحساب بخطوات قابلة للمراجعة","نتيجة محسوبة","هل أُجري الحساب بمحرك فعلي؟"],
    ["verify","إعادة فحص العملية والوحدات","نتيجة تحقق مستقلة","هل تطابقت إعادة الحساب والوحدات؟"],
    ["report","عرض النتيجة وطريقة الوصول إليها","نتيجة مع طريقة الحساب","هل النتيجة مطابقة لقيمة المحرك؟"]
  ],
  general_question: [
    ["understand","فهم المطلوب وتحديد المعلومات الناقصة","صياغة واضحة للمطلوب","هل فُهم السؤال دون افتراضات غير لازمة؟"],
    ["solve","إعداد الإجابة اعتمادًا على الأدلة المتاحة","إجابة مدعومة","هل كل معلومة مدعومة أو موسومة كافتراض؟"],
    ["verify","فحص الاتساق والافتراضات","مراجعة اتساق","هل لا توجد تناقضات أو مبالغات؟"],
    ["report","عرض الإجابة وحدود اليقين","إجابة نهائية واضحة","هل ذُكرت القيود المهمة؟"]
  ]
};

const TRANSITIONS = {
  pending: ["running","blocked"],
  running: ["completed","failed","blocked"],
  completed: [],
  failed: ["pending"],
  blocked: ["pending"]
};

function clean(value, max) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);
}

function normalizeStep(raw, index, priorIds = []) {
  const item = Array.isArray(raw)
    ? { key:raw[0], title:raw[1], expectedOutput:raw[2], verificationCriterion:raw[3] }
    : (raw || {});
  const id = "step-" + (index + 1);
  const dependencies = Array.isArray(item.dependsOn)
    ? item.dependsOn.map(value => clean(value,48)).filter(value => priorIds.includes(value))
    : priorIds.slice(-1);
  return {
    id,
    key:clean(item.key || id,48),
    title:clean(item.title || item.description || "تنفيذ الخطوة",MAX_STEP_CHARS),
    capability:clean(item.capability || "",48) || null,
    dependsOn:[...new Set(dependencies)],
    expectedOutput:clean(item.expectedOutput || "مخرج موثق لهذه الخطوة",MAX_STEP_CHARS),
    verificationCriterion:clean(item.verificationCriterion || "مطابقة المخرج مع المطلوب ودليل التنفيذ",MAX_STEP_CHARS),
    requiresApproval:item.requiresApproval === true,
    status:"pending",
    attempts:0,
    maxRetries:Math.max(0,Math.min(1,Number(item.maxRetries ?? DEFAULT_MAX_RETRIES) || 0)),
    result:null,
    error:null
  };
}

export function createTaskPlan({ goal, intent="general_question", steps=null, taskId=null, maxRetries=DEFAULT_MAX_RETRIES }={}) {
  const kind = Object.hasOwn(TEMPLATES,intent) ? intent : "general_question";
  const source = Array.isArray(steps) && steps.length ? steps.slice(0,MAX_STEPS) : TEMPLATES[kind];
  const normalized = [];
  for (let index=0; index<source.length; index++) {
    const step = normalizeStep(source[index],index,normalized.map(item=>item.id));
    step.maxRetries = Math.max(0,Math.min(1,Number(source[index]?.maxRetries ?? maxRetries) || 0));
    if (step.title) normalized.push(step);
  }
  return {
    schemaVersion:"1.1",
    id:clean(taskId || "task-"+Date.now().toString(36),80),
    goal:clean(goal,MAX_GOAL_CHARS),
    intent:kind,
    strategy:"bounded_sequential_with_dependency_checks",
    status:"planned",
    executionMode:"registered_capabilities_only",
    automaticExecution:false,
    maxSteps:MAX_STEPS,
    steps:normalized,
    completedSteps:0,
    failedSteps:0,
    blockedSteps:0
  };
}

function summarize(plan, steps) {
  const completedSteps = steps.filter(step => step.status === "completed").length;
  const failedSteps = steps.filter(step => step.status === "failed").length;
  const blockedSteps = steps.filter(step => step.status === "blocked").length;
  const status = steps.length && steps.every(step => step.status === "completed")
    ? "completed"
    : steps.some(step => step.status === "running")
      ? "running"
      : failedSteps
        ? "failed"
        : blockedSteps
          ? "blocked"
          : "planned";
  return {...plan,steps,completedSteps,failedSteps,blockedSteps,status};
}

export function transitionTaskStep(plan, stepId, nextStatus, details={}) {
  if (!plan || !Array.isArray(plan.steps)) throw new TypeError("Invalid task plan.");
  if (!Object.hasOwn(TRANSITIONS,nextStatus)) throw new TypeError("Invalid task step status.");
  const index = plan.steps.findIndex(step => step.id === stepId);
  if (index < 0) throw new Error("Task step not found.");
  const current = plan.steps[index];
  if (!TRANSITIONS[current.status]?.includes(nextStatus)) throw new Error("Invalid task step transition: "+current.status+" -> "+nextStatus);
  if (nextStatus === "running") {
    const unresolved = (current.dependsOn || []).filter(id => plan.steps.find(step => step.id === id)?.status !== "completed");
    if (unresolved.length) throw new Error("Task step dependencies are not complete: "+unresolved.join(", "));
  }
  const steps = plan.steps.map((step,i) => i === index ? {
    ...step,
    status:nextStatus,
    attempts:nextStatus === "running" ? (Number(step.attempts)||0)+1 : (Number(step.attempts)||0),
    result:nextStatus === "completed" ? clean(details.result || "",MAX_RESULT_CHARS) : step.result,
    error:["failed","blocked"].includes(nextStatus) ? clean(details.error || "",MAX_ERROR_CHARS) : null
  } : step);
  return summarize(plan,steps);
}

export async function executeTaskPlan(plan,{handlers={},allowedCapabilities=[],approvedCapabilities=[],maxSteps=MAX_STEPS,maxRetries=DEFAULT_MAX_RETRIES}={}) {
  if (!plan || !Array.isArray(plan.steps)) throw new TypeError("Invalid task plan.");
  const limit = Math.max(1,Math.min(MAX_STEPS,Number(maxSteps)||MAX_STEPS));
  const retryLimit = Math.max(0,Math.min(1,Number(maxRetries)||0));
  let current = {...plan,steps:plan.steps.slice(0,limit).map(step=>({...step,dependsOn:[...(step.dependsOn||[])]}))};
  for (const original of current.steps) {
    let step = current.steps.find(item=>item.id===original.id);
    if (step.status !== "pending") continue;
    const handler = step.capability && Object.hasOwn(handlers,step.capability) ? handlers[step.capability] : null;
    if (!step.capability || !allowedCapabilities.includes(step.capability) || typeof handler !== "function") {
      current = transitionTaskStep(current,step.id,"blocked",{error:"لا توجد أداة مسجلة ومسموح بها لهذه الخطوة."});
      break;
    }
    if (step.requiresApproval && !approvedCapabilities.includes(step.capability)) {
      current = transitionTaskStep(current,step.id,"blocked",{error:"تتطلب هذه الخطوة موافقة صريحة قبل التنفيذ."});
      break;
    }
    const stepRetryLimit = Math.min(retryLimit,Number(step.maxRetries)||0);
    let succeeded = false;
    while (!succeeded) {
      current = transitionTaskStep(current,step.id,"running");
      try {
        const result = await handler({goal:current.goal,step:{...step,attempts:(Number(step.attempts)||0)+1}});
        current = transitionTaskStep(current,step.id,"completed",{result:typeof result === "string" ? result : JSON.stringify(result ?? null)});
        succeeded = true;
      } catch(error) {
        current = transitionTaskStep(current,step.id,"failed",{error:error?.message || "فشل تنفيذ الخطوة."});
        const latest = current.steps.find(item=>item.id===step.id);
        if (latest.attempts > stepRetryLimit) break;
        current = transitionTaskStep(current,step.id,"pending");
        step = latest;
      }
    }
    if (!succeeded) break;
  }
  return current;
}

export function buildTaskExecutionInstruction(plan) {
  if (!plan || !Array.isArray(plan.steps)) return "";
  const lines = [
    "محرك التخطيط والتنفيذ متعدد الخطوات في ECHO:",
    "الهدف: "+clean(plan.goal,MAX_GOAL_CHARS),
    "الاستراتيجية: "+clean(plan.strategy || "bounded_sequential_with_dependency_checks",80),
    "هذه خطة تتبع وليست دليلاً على تنفيذ أي خطوة. لا تقل إن خطوة اكتملت إلا إذا كانت حالتها completed ونتيجتها موجودة.",
    "نفّذ ذهنيًا خطوات الفهم والتفكيك وتحديد الموارد، لكن لا تدّع استخدام أداة إلا إذا ظهر ناتجها الفعلي.",
    "لكل خطوة مخرج متوقع ومعيار تحقق؛ قارن الإجابة أو نتيجة الأداة بهما قبل إعلان النجاح.",
    "لا تتجاوز اعتماديات الخطوات. عند نقص أداة أو صلاحية، اذكر التعذر ولا تحاكِ التنفيذ.",
    "المحاولات الآلية محدودة بمحاولة إصلاح إضافية واحدة كحد أقصى عند وجود معالج أداة مسجل؛ لا تكرر الفشل بلا تغيير.",
    "لا تنفذ إجراءات جهاز أو كتابة/حذف/إرسال خارجي أو تعديل قاعدة بيانات دون أداة مسجلة وصلاحية وموافقة صريحة عند الحاجة.",
    "الحالة الحالية: "+plan.status,
    ...plan.steps.map(step=>"- ["+step.status+"] "+step.title+" | يعتمد على: "+((step.dependsOn||[]).join(", ")||"لا شيء")+" | المخرج: "+clean(step.expectedOutput,MAX_STEP_CHARS)+" | التحقق: "+clean(step.verificationCriterion,MAX_STEP_CHARS)+" | المحاولات: "+String(step.attempts||0))
  ];
  return lines.join("\n");
}
