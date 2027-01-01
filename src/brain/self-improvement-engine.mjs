const MAX_ROUTE = 96;
const MAX_ERROR = 500;

function bounded(value, max) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,max);
}
function safeRoute(value) {
  const route=bounded(value,MAX_ROUTE).split("?")[0];
  return /^\/[a-z0-9/_-]{1,90}$/i.test(route) ? route : "/unknown";
}
function classify(status, name, message) {
  const text=(bounded(name,80)+" "+bounded(message,MAX_ERROR)).toLowerCase();
  if(/timeout|timed out|aborterror|deadline/.test(text)) return {
    code:"UPSTREAM_TIMEOUT",category:"dependency_timeout",severity:"high",confidence:0.86,
    action:"check_dependency_latency",retryable:true,
    steps:["تحديد الخدمة الخارجية المرتبطة بالمسار دون كشف بيانات الطلب.","قياس زمن الاستجابة ومقارنته بحدود المهلة.","اختبار مهلة أو مسار احتياطي محدود ثم إعادة اختبار السيناريو."]
  };
  if(/rate.?limit|too many requests|quota|429/.test(text)) return {
    code:"UPSTREAM_RATE_LIMIT",category:"provider_capacity",severity:"medium",confidence:0.84,
    action:"use_bounded_backoff_or_fallback",retryable:true,
    steps:["تحديد مزود الخدمة المتأثر من سجلات القياس الآمنة.","استخدام تأخير متدرج محدود أو مزود بديل متاح.","اختبار حدود الاستدعاء والتأكد من عدم تكرار الطلبات بلا نهاية."]
  };
  if(/network|fetch failed|connection|dns|socket|econn/.test(text)) return {
    code:"DEPENDENCY_NETWORK_FAILURE",category:"dependency_connectivity",severity:"high",confidence:0.8,
    action:"check_dependency_connectivity",retryable:true,
    steps:["التحقق من اتصال الاعتمادية ونقطة النهاية.","فحص إعدادات الربط دون طباعة الأسرار.","اختبار الاستعادة وفشل المزود البديل."]
  };
  if(/syntaxerror|referenceerror|typeerror|rangeerror/.test(text)) return {
    code:"APPLICATION_RUNTIME_ERROR",category:"application_defect",severity:"critical",confidence:0.82,
    action:"prepare_code_fix_for_ci",retryable:false,
    steps:["تحديد موضع الخطأ من stack trace داخلي غير مكشوف للمستخدم.","إعداد تعديل صغير مع اختبار انحدار يعيد إنتاج العطل.","تشغيل مجموعة الاختبارات والبناء قبل أي نشر."]
  };
  if(status===503) return {
    code:"SERVICE_UNAVAILABLE",category:"service_configuration_or_capacity",severity:"high",confidence:0.65,
    action:"inspect_service_readiness",retryable:true,
    steps:["فحص جاهزية الخدمات والروابط المطلوبة.","التمييز بين إعداد ناقص وضغط مؤقت.","اختبار الصحة بعد المعالجة."]
  };
  if(status===502) return {
    code:"BAD_GATEWAY",category:"upstream_failure",severity:"high",confidence:0.62,
    action:"inspect_upstream_response",retryable:true,
    steps:["تحديد الاعتمادية التي أعادت استجابة غير صالحة.","فحص حالة HTTP وشكل الاستجابة دون تخزين محتواها الحساس.","اختبار الاستجابة الطبيعية ومسار الفشل."]
  };
  return {
    code:"UNCLASSIFIED_SERVER_ERROR",category:"unknown",severity:status>=500? "high":"low",confidence:0.25,
    action:"collect_safe_diagnostics",retryable:false,
    steps:["جمع رمز الخطأ والمسار ووقت الحدوث فقط.","إعادة إنتاج المشكلة باختبار معزول دون بيانات مستخدم.","عدم إنشاء تعديل قبل تحديد السبب."]
  };
}

/**
 * Produces a bounded repair proposal, never executes code or database actions.
 * Raw exception messages are inspected transiently and are never returned.
 * Eligible proposals are delivered only after the dedicated validation and production build gates pass.
 */
export function buildSelfImprovementPlan({status,route,errorName="",errorMessage=""}={}) {
  const code=Number(status);
  if(!Number.isInteger(code) || code<500 || code>599) return {
    eligible:false,reason:"server_error_only",databaseChangesAllowed:false
  };
  const diagnosis=classify(code,errorName,errorMessage);
  const plan={
    eligible:true,
    incidentCode:diagnosis.code,
    category:diagnosis.category,
    severity:diagnosis.severity,
    confidence:diagnosis.confidence,
    route:safeRoute(route),
    action:diagnosis.action,
    retryable:diagnosis.retryable,
    repairSteps:diagnosis.steps.slice(0,3).map(step=>bounded(step,180)),
    verificationGates:["regression_tests","worker_build","deployment_verification","original_symptom_check"],
    codeChangeRequiresTests:true,
    autoPatchAllowed:true,
    autoDeployAllowed:true,
    databaseChangesAllowed:false,
    prohibitedScopes:["database_schema","database_records","user_secrets","unrelated_files"],
    rawErrorStored:false
  };
  return plan;
}

export function toEvolutionDiagnostic(plan) {
  if(!plan?.eligible) return null;
  return {
    incidentCode:bounded(plan.incidentCode,64),
    category:bounded(plan.category,64),
    severity:bounded(plan.severity,16),
    action:bounded(plan.action,64),
    confidence:Math.max(0,Math.min(1,Number(plan.confidence)||0)),
    route:safeRoute(plan.route),
    databaseChangesAllowed:false,
    codeChangeRequiresTests:true,
    verificationGates:["regression_tests","worker_build","deployment_verification","original_symptom_check"],
    repairProtocol:{
      repository:"ECHOAIII/ECHO-PUBLIC",
      baseBranch:"cloudflare-dashboard-build",
      proposalBranchPrefix:"echo-self-repair/",
      delivery:"autonomous_merge_after_checks",
      allowedPaths:["src/brain/**/*.mjs","src/brain/**/*.js"],
      deniedPaths:["worker-cloudflare-editor.js",".github/**","wrangler*","dist/**","**/*database*","**/*migration*","**/*schema*","**/*task-store*","**/*entity-lifecycle*","src/brain/self-improvement-engine.mjs","src/brain/self-repair-patch-guard.mjs","src/brain/task-runtime.js","src/brain/initiative-engine.mjs","src/brain/execution-orchestrator.mjs"],
      limits:{maxFiles:12,maxDiffBytes:81920,maxChangedLines:1200},
      requiredChecks:["test-self-repair-patch-guard","all_project_tests","worker_build"],
      autoMerge:true,
      autoDeploy:true,
      databaseChangesAllowed:false,
      secretChangesAllowed:false
    }
  };
}
