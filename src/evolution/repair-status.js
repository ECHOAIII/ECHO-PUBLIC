const STATUS_VALUES = new Set([
  "invalid",
  "pending",
  "checks_passed",
  "failed",
  "deployment_verified",
  "deployed_but_health_not_ready"
]);

function safeText(value, max = 500) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}

export function extractRepairTracking(reportResponse) {
  const tracking = reportResponse?.repairTracking;
  if (!tracking || typeof tracking !== "object" ||
      !/^inc_[a-f0-9]{20}$/.test(tracking.incidentKey || "")) {
    return null;
  }
  if (Number.isInteger(tracking.pullRequestNumber) && tracking.pullRequestNumber > 0 &&
      typeof tracking.pullRequestUrl === "string" &&
      /^https:\/\/github\.com\/ECHOAIII\/ECHO-PUBLIC\/pull\/\d+$/.test(tracking.pullRequestUrl)) {
    return {
      pullRequestNumber: tracking.pullRequestNumber,
      pullRequestUrl: tracking.pullRequestUrl,
      incidentKey: tracking.incidentKey,
      verification: "pending_pr_checks"
    };
  }
  if (!/^[a-f0-9]{40}$/.test(tracking.commitSha || "")) return null;
  return {
    commitSha: tracking.commitSha,
    incidentKey: tracking.incidentKey,
    verification: "pending_ci_and_deployment"
  };
}

export function formatRepairStatusForChat(result) {
  const status = STATUS_VALUES.has(result?.status) ? result.status : "invalid";
  const notices = {
    invalid: "تعذر التحقق من حالة الإصلاح. لا يوجد دليل على حل المشكلة.",
    pending: "بدأ ECHO متابعة محاولة الإصلاح. لم يتم اعتبار المشكلة محلولة.",
    checks_passed: "اجتازت مسودة الإصلاح فحوص GitHub. ما زالت تحتاج مراجعة بشرية والتحقق من زوال العطل الأصلي؛ لم يحدث دمج أو نشر.",
    failed: "فشلت فحوص الإصلاح أو عملية النشر. المشكلة لم تُحل بهذا التعديل.",
    deployment_verified: "نجحت فحوص الكود والنشر وأصبحت الخدمة جاهزة. لكن لم يثبت بعد زوال العطل الأصلي.",
    deployed_but_health_not_ready: "وصل التعديل إلى مرحلة النشر، لكن فحص الخدمة لم يؤكد جاهزيتها. لا نعتبر الإصلاح ناجحًا."
  };
  return notices[status];
}

export async function fetchRepairStatusFromEvolution(env, identifier) {
  const requestBody = typeof identifier === "string"
    ? { commitSha: identifier }
    : identifier && typeof identifier === "object" ? identifier : {};
  const validCommit = Object.keys(requestBody).length === 1 &&
    typeof requestBody.commitSha === "string" && /^[a-f0-9]{40}$/.test(requestBody.commitSha);
  const validPullRequest = Object.keys(requestBody).length === 1 &&
    Number.isInteger(requestBody.pullRequestNumber) && requestBody.pullRequestNumber > 0;
  if (!validCommit && !validPullRequest) {
    return {
      status: "invalid",
      verified: false,
      userNotice: formatRepairStatusForChat({ status: "invalid" })
    };
  }
  if (typeof env?.EVOLUTION_REPORT_URL !== "string" ||
      typeof env?.EVOLUTION_INGEST_SECRET !== "string" ||
      new TextEncoder().encode(env.EVOLUTION_INGEST_SECRET).length < 32) {
    return {
      status: "unavailable",
      verified: false,
      userNotice: "تعذر الاتصال بخدمة متابعة الإصلاح؛ لم يتم تأكيد حل المشكلة."
    };
  }

  const endpoint = new URL("/repair/status", env.EVOLUTION_REPORT_URL);
  const rawBody = JSON.stringify(requestBody);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.EVOLUTION_INGEST_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBytes = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "." + rawBody)
  ));
  const signature = Array.from(signatureBytes, byte => byte.toString(16).padStart(2, "0")).join("");
  const init = {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-echo-timestamp": timestamp,
      "x-echo-signature": signature
    },
    body: rawBody,
    signal: AbortSignal.timeout(7000)
  };

  try {
    const response = env.EVOLUTION && typeof env.EVOLUTION.fetch === "function"
      ? await env.EVOLUTION.fetch(new Request("https://echo-evolution" + endpoint.pathname + endpoint.search, init))
      : await fetch(endpoint.toString(), init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        status: "unavailable",
        verified: false,
        httpStatus: response.status,
        userNotice: "تعذر جلب حالة الإصلاح من Evolution؛ لم يتم تأكيد حل المشكلة."
      };
    }
    const status = STATUS_VALUES.has(data.status) ? data.status : "invalid";
    return {
      status,
      verified: data.verified === true,
      ...(validCommit ? { commitSha: requestBody.commitSha } : { pullRequestNumber: requestBody.pullRequestNumber }),
      pullRequestUrl: safeText(data.pullRequestUrl, 240),
      checks: Array.isArray(data.checks)
        ? data.checks.map(item => safeText(item?.conclusion || item?.status, 32)).join(",").slice(0, 120)
        : safeText(data.checks, 40),
      deployment: safeText(data.deployment, 40),
      liveHealth: safeText(data.liveHealth, 40),
      symptomResolution: "not_measured",
      userNotice: formatRepairStatusForChat({ status })
    };
  } catch {
    return {
      status: "unavailable",
      verified: false,
      userNotice: "تعذر الاتصال بخدمة متابعة الإصلاح؛ لم يتم تأكيد حل المشكلة."
    };
  }
}
