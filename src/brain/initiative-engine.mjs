const CONTINUE_CUES = /(?:^|[\s،,.!?])(?:اكمل|أكمل|كمل|كمّل|تابع|استمر|ابدأ|ابدا|ابدأ التنفيذ|الخطوه التاليه|الخطوة التالية|نكمل|continue|proceed|resume|next step)(?:$|[\s،,.!?])/iu;
const REVIEW_CUES = /(?:راجع|مراجعه|مراجعة|اهدافي|أهدافي|الأهداف النشطه|الأهداف النشطة|ما الخطوه التاليه|ما الخطوة التالية|ايه الخطوه الجايه|إيه الخطوة الجاية|what next|review my goals|review goals)/iu;
const STOP_WORDS = new Set(["الهدف","هدفي","هدف","تطوير","عمل","عمله","مشروع","نظام","منصة","برنامج","عايز","اريد","أريد","على","الى","إلى","من","في","مع","the","and","for","project","goal","build","make"]);
const MAX_GOALS = 8;
const MAX_TASK_ERRORS = 4;

function clean(value, max=180) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);
}
function tokens(value) {
  return [...new Set((String(value ?? "").toLowerCase().match(/[a-z0-9_]{3,}|[\u0600-\u06ff]{3,}/giu) || [])
    .filter(token => !STOP_WORDS.has(token)))].slice(0,40);
}
function overlap(a,b) {
  const left=tokens(a), right=new Set(tokens(b));
  if(!left.length || !right.size) return 0;
  return left.filter(token=>right.has(token)).length / Math.max(1,Math.min(left.length,right.size));
}
function activeGoals(state) {
  return (Array.isArray(state?.goals) ? state.goals : [])
    .filter(goal => goal && goal.status === "active" && clean(goal.title,140).length >= 3)
    .slice(-MAX_GOALS);
}
function isContinuation(text) { return CONTINUE_CUES.test(" "+clean(text,1200)+" "); }
function isReview(text) { return REVIEW_CUES.test(clean(text,1200)); }
function ageDays(timestamp, now) {
  const parsed=Date.parse(timestamp || "");
  if(!Number.isFinite(parsed) || parsed > now) return null;
  return (now-parsed)/86400000;
}

export function shouldInspectTaskCheckpoint(state, userText) {
  return activeGoals(state).length > 0 && (isContinuation(userText) || isReview(userText));
}

/**
 * Request-triggered initiative: observe goals and task evidence, then prepare
 * a bounded recommendation. It never invokes tools or mutates stored state.
 */
export function evaluateInitiative({ state=null, userText="", lastTask=null, now=Date.now() } = {}) {
  const goals=activeGoals(state);
  const continuationRequested=isContinuation(userText);
  const reviewRequested=isReview(userText);
  if(!goals.length) return {
    mode:"inactive", continuationRequested, reviewRequested, selectedGoals:[],
    continuationGoal:null, needsReviewGoals:[], blockedTask:null, instruction:""
  };

  const needsReviewGoals=(reviewRequested ? goals : []).filter(goal => {
    const age=ageDays(goal.updatedAt || goal.createdAt, now);
    return age !== null && age >= 7;
  }).map(goal=>({id:clean(goal.id,64),title:clean(goal.title,140),ageDays:Math.floor(ageDays(goal.updatedAt || goal.createdAt,now))}));

  let selectedGoals=[];
  const ranked=goals.map(goal=>({goal,score:overlap(userText,goal.title)})).sort((a,b)=>b.score-a.score);
  if(reviewRequested) selectedGoals=goals;
  else if(ranked[0]?.score >= 0.2) selectedGoals=[ranked[0].goal];
  else if(continuationRequested && goals.length===1) selectedGoals=[goals[0]];
  else if(continuationRequested && goals.length>1) selectedGoals=goals;

  const continuationGoal=continuationRequested && selectedGoals.length===1 ? selectedGoals[0] : null;
  let blockedTask=null;
  if(lastTask && selectedGoals.length) {
    const related=selectedGoals.some(goal=>overlap(lastTask.goal,goal.title)>=0.2);
    const failedSteps=(Array.isArray(lastTask.steps)?lastTask.steps:[])
      .filter(step=>["failed","blocked"].includes(step.status))
      .slice(0,MAX_TASK_ERRORS)
      .map(step=>({title:clean(step.title,120),status:step.status,error:clean(step.error,240)}));
    if(related && (lastTask.status==="failed" || failedSteps.length)) {
      blockedTask={
        taskId:clean(lastTask.taskId,100),
        goal:clean(lastTask.goal,240),
        status:clean(lastTask.status,24),
        failedSteps
      };
    }
  }

  const mode=selectedGoals.length ? (continuationRequested?"continue":"review") : "observe";
  const instruction=selectedGoals.length ? buildInitiativeInstruction({
    mode, selectedGoals, needsReviewGoals, blockedTask,
    continuationRequested, reviewRequested
  }) : "";
  return {
    mode, continuationRequested, reviewRequested,
    selectedGoals:selectedGoals.map(goal=>({id:clean(goal.id,64),title:clean(goal.title,140),updatedAt:clean(goal.updatedAt,40)})),
    continuationGoal:continuationGoal ? {id:clean(continuationGoal.id,64),title:clean(continuationGoal.title,140)} : null,
    needsReviewGoals, blockedTask, instruction
  };
}

export function buildInitiativeInstruction(result={}) {
  if(!result || result.mode==="inactive") return "";
  const lines=[
    "ECHO PROACTIVE INITIATIVE REVIEW:",
    "هذه مراجعة محدودة عند ورود طلب المستخدم، وليست استقلالًا مفتوحًا أو دليلًا على الوعي.",
    "استخدم الأهداف النشطة المسجلة فقط. لا تخترع أهدافًا أو تقدمًا أو مواعيد نهائية.",
    "إذا كان الهدف واضح الصلة بطلب المستخدم، اقترح خطوة تالية واحدة صغيرة وقابلة للتحقق، ثم نفّذ فقط ما تسمح به القدرات المسجلة في الطلب الحالي.",
    "لا تنفذ إجراءات خارجية أو تغييرات ملفات/كود لمجرد ظهور هدف؛ يلزم أن تكون ضمن الطلب الحالي والقدرات المصرح بها.",
    "لا تعدّل قاعدة البيانات أو مخططها تلقائيًا تحت أي ظرف."
  ];
  if(result.selectedGoals?.length) lines.push(
    "الأهداف النشطة ذات الصلة: "+result.selectedGoals.map(goal=>goal.title).join("؛ ")
  );
  if(result.continuationRequested && !result.continuationGoal && result.selectedGoals.length>1) {
    lines.push("طلب المستخدم المتابعة لكن توجد عدة أهداف نشطة ولا يوجد تطابق كافٍ؛ اسأل سؤالًا واحدًا لتحديد الهدف ولا تختر واحدًا بالتخمين.");
  }
  if(result.needsReviewGoals?.length) {
    lines.push("أهداف لم تُحدّث منذ سبعة أيام أو أكثر وتحتاج مراجعة: "+result.needsReviewGoals.map(goal=>goal.title+" (أيام منذ آخر تحديث: "+goal.ageDays+")").join("؛ "));
    lines.push("مرور الوقت وحده لا يثبت التعطل أو الفشل؛ صفها بأنها تحتاج مراجعة فقط.");
  }
  if(result.blockedTask) {
    lines.push("توجد أدلة من نقطة حفظ مهمة مرتبطة بالهدف على تعطل سابق: "+result.blockedTask.goal+"؛ الحالة: "+result.blockedTask.status);
    if(result.blockedTask.failedSteps?.length) lines.push("الخطوات المتعثرة المسجلة: "+result.blockedTask.failedSteps.map(step=>step.title+" ["+step.status+"] "+step.error).join("؛ "));
    lines.push("اعترف بالعائق المسجل، ثم اقترح مسارًا بديلًا قابلًا للتحقق. لا تدّع أن العائق أُصلح قبل تنفيذ ذلك.");
  }
  if(result.mode==="continue" && result.continuationGoal) {
    lines.push("الهدف الذي طلب المستخدم استكماله صراحةً: "+result.continuationGoal.title);
    lines.push("تابع من السياق المتاح ولا تعِد التخطيط من الصفر بلا داعٍ. إذا كانت المعلومات غير كافية، اسأل عن أصغر معلومة ناقصة.");
  }
  return lines.join("\n");
}
