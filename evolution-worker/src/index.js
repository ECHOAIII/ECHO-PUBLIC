const VERSION = "0.1.0";
const MAX_BODY_BYTES = 12 * 1024;
const ALLOWED_ORIGINS = new Set([
  "https://echoaiii.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080"
]);

const SAFE_COMPONENTS = new Set([
  "frontend",
  "api",
  "auth",
  "chat",
  "images",
  "attachments",
  "conversations",
  "unknown"
]);

const SAFE_ERROR_CODES = new Set([
  "HTTP_400",
  "HTTP_401",
  "HTTP_403",
  "HTTP_404",
  "HTTP_413",
  "HTTP_429",
  "HTTP_500",
  "HTTP_502",
  "HTTP_503",
  "HTTP_504",
  "NETWORK_ERROR",
  "TIMEOUT",
  "JAVASCRIPT_ERROR",
  "UNKNOWN"
]);

function response(data, status = 200, origin = null) {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "vary": "Origin"
  };

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["access-control-allow-origin"] = origin;
  }

  return new Response(JSON.stringify(data), { status, headers });
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

function safeString(value, max = 120) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function validateReport(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }

  // Deliberately accept a small allowlist. Never accept message text,
  // request/response bodies, cookies, authorization headers, tokens,
  // recovery codes, uploaded files, images, or arbitrary stack traces.
  const component = SAFE_COMPONENTS.has(body.component)
    ? body.component
    : "unknown";
  const errorCode = SAFE_ERROR_CODES.has(body.errorCode)
    ? body.errorCode
    : "UNKNOWN";
  const status = Number.isInteger(body.status) && body.status >= 0 && body.status <= 599
    ? body.status
    : null;

  return {
    component,
    errorCode,
    status,
    route: safeString(body.route, 100),
    appVersion: safeString(body.appVersion, 40),
    requestId: safeString(body.requestId, 80),
    occurredAt: safeString(body.occurredAt, 40)
  };
}

async function readJson(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) return null;

  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return null;

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function diagnose(env, report) {
  if (!env.AI) {
    return {
      diagnosis: "تم استلام تقرير تقني منقح. تحليل الذكاء الاصطناعي غير مفعّل بعد.",
      category: "unclassified",
      severity: report.status >= 500 ? "high" : "normal",
      recommendedAction: "راجع سجل Cloudflare المنقح وحدد سبب الخطأ قبل اقتراح تعديل."
    };
  }

  const prompt = [
    "أنت محلل أعطال تقني لمشروع ECHO.",
    "حلل البيانات التقنية المسموح بها فقط.",
    "لا تطلب بيانات شخصية أو محتوى محادثات أو أسرار.",
    "لا تقترح أو تنفذ أي تعديل في قواعد البيانات أو SQL أو migrations.",
    "أعد JSON فقط بالحقول: category, severity, diagnosis, recommendedAction.",
    "اجعل التشخيص احتماليًا إذا كانت الأدلة غير كافية.",
    "بيانات الخطأ:",
    JSON.stringify(report)
  ].join("\n");

  const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
    messages: [
      { role: "system", content: "أنت محلل برمجيات آمن. لا تخترع أسبابًا مؤكدة." },
      { role: "user", content: prompt }
    ],
    max_completion_tokens: 350,
    chat_template_kwargs: { enable_thinking: false, clear_thinking: true }
  });

  const raw = result?.response
    || result?.choices?.[0]?.message?.content
    || "";

  try {
    const parsed = JSON.parse(String(raw).replace(/^```json\s*/i, "").replace(/\s*```$/, ""));
    return {
      category: safeString(parsed.category, 40) || "unclassified",
      severity: ["low", "normal", "high", "critical"].includes(parsed.severity)
        ? parsed.severity
        : "normal",
      diagnosis: safeString(parsed.diagnosis, 700),
      recommendedAction: safeString(parsed.recommendedAction, 500)
    };
  } catch {
    return {
      category: "unclassified",
      severity: report.status >= 500 ? "high" : "normal",
      diagnosis: "تعذر تحليل مخرجات النموذج بصيغة صالحة.",
      recommendedAction: "راجع التقرير المنقح يدويًا."
    };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    if (request.method === "OPTIONS") {
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Content-Type, Authorization",
          "access-control-allow-origin": origin || "null",
          "vary": "Origin"
        }
      });
    }

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return response({ error: "Origin not allowed" }, 403, origin);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return response({
        service: "ECHO Evolution",
        status: "scaffold",
        version: VERSION,
        databaseAccess: false,
        automaticCodeChanges: false,
        productionDeployment: false
      }, 200, origin);
    }

    if (url.pathname !== "/report" || request.method !== "POST") {
      return response({ error: "Not found" }, 404, origin);
    }

    if (!env.EVOLUTION_INGEST_TOKEN) {
      return response({ error: "Evolution ingestion is not configured." }, 503, origin);
    }

    const authorization = request.headers.get("Authorization") || "";
    const supplied = authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : "";

    if (!constantTimeEqual(supplied, env.EVOLUTION_INGEST_TOKEN)) {
      return response({ error: "Unauthorized" }, 401, origin);
    }

    const body = await readJson(request);
    if (!body) {
      return response({ error: "Invalid or oversized JSON body." }, 400, origin);
    }

    const report = validateReport(body);
    if (!report || !report.component || !report.errorCode) {
      return response({ error: "Invalid report." }, 400, origin);
    }

    try {
      const analysis = await diagnose(env, report);
      return response({
        service: "ECHO Evolution",
        version: VERSION,
        accepted: true,
        report,
        analysis,
        nextStep: "diagnosis_only"
      }, 200, origin);
    } catch {
      // Do not log request bodies, authorization headers, or model output.
      return response({ error: "Diagnosis temporarily unavailable." }, 502, origin);
    }
  }
};
