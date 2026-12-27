const MAX_STEPS = 8;
const MAX_GOAL_CHARS = 1200;
const MAX_STEP_CHARS = 300;
const TEMPLATES = {
  planning: [["understand","تحديد الهدف والنتيجة المطلوبة"],["decompose","تقسيم الهدف إلى خطوات واعتماديات"],["prepare","تحديد الموارد والقيود والمخاطر"],["execute","تنفيذ الخطوات عبر الأدوات المتاحة والمصرح بها"],["verify","فحص النتائج مقابل معايير النجاح"],["report","عرض النتيجة وما لم يكتمل"]],
  software_development: [["requirements","تثبيت المتطلبات والقيود"],["inspect","فحص الملفات والبنية الحالية قبل التعديل"],["implement","تنفيذ أصغر تغيير متكامل وآمن"],["test","تشغيل الاختبارات ذات الصلة"],["review","مراجعة الفروقات والمخاطر والتوافق"],["report","عرض التغييرات ونتائج التحقق"]],
  research: [["scope","تحديد سؤال البحث ونطاقه"],["collect","جمع الأدلة من مصادر موثوقة"],["evaluate","تقييم حداثة المصادر وجودتها"],["synthesize","مقارنة الأدلة واستخلاص النتائج"],["cite","ربط الادعاءات بمصادرها"],["report","ذكر النتائج والقيود"]],
  file_analysis: [["inspect","فحص نوع الملف والأجزاء المتاحة"],["extract","استخراج المحتوى ورصد الأجزاء غير المقروءة"],["analyze","تحليل المحتوى وفق سؤال المستخدم"],["verify","مطابقة النتائج مع المحتوى المستخرج"],["report","عرض النتيجة وحدود الاستخراج"]],
  device_action: [["understand","تحديد الإجراء والجهاز المستهدف"],["authorize","التحقق من الصلاحية والموافقة المطلوبة"],["execute","تنفيذ إجراء مسموح عبر وسيط الجهاز المقيد فقط"],["verify","التحقق من حالة الجهاز بعد الإجراء"],["report","توضيح ما تم وما تعذر"]],
  calculation: [["model","تحديد المعطيات والوحدات"],["compute","إجراء الحساب بخطوات قابلة للمراجعة"],["verify","إعادة فحص العملية والوحدات"],["report","عرض النتيجة وطريقة الوصول إليها"]],
  general_question: [["understand","فهم المطلوب وتحديد المعلومات الناقصة"],["solve","إعداد الإجابة اعتمادًا على الأدلة المتاحة"],["verify","فحص الاتساق والافتراضات"],["report","عرض الإجابة وحدود اليقين"]]
};
const TRANSITIONS = { pending:["running","blocked"], running:["completed","failed","blocked"], completed:[], failed:["pending"], blocked:["pending"] };
function clean(value, max) { return String(value ?? "").replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim().slice(0,max); }

export function createTaskPlan({ goal, intent="general_question", steps=null, taskId=null }={}) {
  const kind = Object.hasOwn(TEMPLATES,intent) ? intent : "general_question";
  const source = Array.isArray(steps) && steps.length ? steps.slice(0,MAX_STEPS) : TEMPLATES[kind];
  const normalized = source.map((raw,index) => {
    const item = Array.isArray(raw) ? {key:raw[0],title:raw[1]} : (raw || {});
    return { id:"step-"+(index+1), key:clean(item.key || "step-"+(index+1),48), title:clean(item.title || item.description || "تنفيذ الخطوة",MAX_STEP_CHARS), capability:clean(item.capability || "",48) || null, requiresApproval:item.requiresApproval === true, status:"pending", result:null, error:null };
  }).filter(step => step.title);
  return { schemaVersion:"1.0", id:clean(taskId || "task-"+Date.now().toString(36),80), goal:clean(goal,MAX_GOAL_CHARS), intent:kind, status:"planned", executionMode:"registered_capabilities_only", automaticExecution:false, steps:normalized, completedSteps:0, failedSteps:0, blockedSteps:0 };
}

export function transitionTaskStep(plan, stepId, nextStatus, details={}) {
  if (!plan || !Array.isArray(plan.steps)) throw new TypeError("Invalid task plan.");
  if (!Object.hasOwn(TRANSITIONS,nextStatus)) throw new TypeError("Invalid task step status.");
  const index = plan.steps.findIndex(step => step.id === stepId);
  if (index < 0) throw new Error("Task step not found.");
  const current = plan.steps[index];
  if (!TRANSITIONS[current.status]?.includes(nextStatus)) throw new Error("Invalid task step transition: "+current.status+" -> "+nextStatus);
  const steps = plan.steps.map((step,i) => i === index ? {...step,status:nextStatus,result:nextStatus === "completed" ? clean(details.result || "",1200) : step.result,error:["failed","blocked"].includes(nextStatus) ? clean(details.error || "",500) : null} : step);
  const completedSteps = steps.filter(step => step.status === "completed").length;
  const failedSteps = steps.filter(step => step.status === "failed").length;
  const blockedSteps = steps.filter(step => step.status === "blocked").length;
  const status = steps.length && steps.every(step => step.status === "completed") ? "completed" : steps.some(step => step.status === "running") ? "running" : failedSteps ? "failed" : blockedSteps && !steps.some(step => step.status === "pending") ? "blocked" : "planned";
  return {...plan,steps,completedSteps,failedSteps,blockedSteps,status};
}

export async function executeTaskPlan(plan,{handlers={},allowedCapabilities=[],approvedCapabilities=[],maxSteps=MAX_STEPS}={}) {
  if (!plan || !Array.isArray(plan.steps)) throw new TypeError("Invalid task plan.");
  const limit = Math.max(1,Math.min(MAX_STEPS,Number(maxSteps)||MAX_STEPS));
  let current = {...plan,steps:plan.steps.slice(0,limit).map(step=>({...step}))};
  for (const step of current.steps) {
    if (step.status !== "pending") continue;
    const handler = step.capability && Object.hasOwn(handlers,step.capability) ? handlers[step.capability] : null;
    if (!step.capability || !allowedCapabilities.includes(step.capability) || typeof handler !== "function") {
      current = transitionTaskStep(current,step.id,"blocked",{error:"لا توجد أداة مسجلة ومسموح بها لهذه الخطوة."});
      continue;
    }
    if (step.requiresApproval && !approvedCapabilities.includes(step.capability)) {
      current = transitionTaskStep(current,step.id,"blocked",{error:"تتطلب هذه الخطوة موافقة صريحة قبل التنفيذ."});
      continue;
    }
    current = transitionTaskStep(current,step.id,"running");
    try {
      const result = await handler({goal:current.goal,step:{...step}});
      current = transitionTaskStep(current,step.id,"completed",{result:typeof result === "string" ? result : JSON.stringify(result ?? null)});
    } catch(error) {
      current = transitionTaskStep(current,step.id,"failed",{error:error?.message || "فشل تنفيذ الخطوة."});
      break;
    }
  }
  return current;
}

export function buildTaskExecutionInstruction(plan) {
  if (!plan || !Array.isArray(plan.steps)) return "";
  return ["دورة تنفيذ المهام ECHO:", "الهدف: "+clean(plan.goal,MAX_GOAL_CHARS), "هذه خطة تتبع وليست دليلاً على تنفيذ أي خطوة. لا تقل إن خطوة اكتملت إلا إذا كانت حالتها completed ونتيجتها موجودة.", "الحالة الحالية: "+plan.status, ...plan.steps.map(step=>"- ["+step.status+"] "+step.title), "لا تنفذ إجراءات جهاز أو كتابة/حذف/إرسال خارجي أو تعديل قاعدة بيانات دون أداة مسجلة وصلاحية وموافقة صريحة عند الحاجة.", "تحقق من كل نتيجة، وصرّح بالخطوات المعلقة أو المحجوبة أو الفاشلة."].join("\n");
}
