import { runDependencyProposal } from "./dependency-manager.js";
import { runAutonomousExtensionEdit } from "./extension-editor.js";
import { classifyReport } from "../extensions/diagnostics.js";
import { DIAGNOSIS_GUIDANCE } from "../extensions/prompt-library.js";
import { EXTENSION_TOOLS } from "../extensions/tool-registry.js";

const VERSION = "0.3.0";
const MAX_BODY_BYTES = 12 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 300;
const ALLOWED_ORIGINS = new Set([
  "https://echoaiii.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080"
]);

const SAFE_COMPONENTS = new Set([
  "frontend", "api", "auth", "chat", "images",
  "attachments", "conversations", "unknown"
]);

const SAFE_ERROR_CODES = new Set([
  "HTTP_400", "HTTP_401", "HTTP_403", "HTTP_404", "HTTP_413",
  "HTTP_429", "HTTP_500", "HTTP_502", "HTTP_503", "HTTP_504",
  "NETWORK_ERROR", "TIMEOUT", "JAVASCRIPT_ERROR", "UNKNOWN"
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

function safeString(value, max = 120) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

function validateReport(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const component = SAFE_COMPONENTS.has(body.component) ? body.component : "unknown";
  const errorCode = SAFE_ERROR_CODES.has(body.errorCode) ? body.errorCode : "UNKNOWN";
  const status = Number.isInteger(body.status) && body.status >= 0 && body.status <= 599
    ? body.status : null;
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

function validateDependencyRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (Object.keys(body).length !== 1 || !Object.hasOwn(body, "need")) return null;
  const need = safeString(body.need, 500);
  return need ? { need } : null;
}

async function readRawBody(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) return null;
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return null;
  return raw;
}

function fromHex(hex) {
  if (typeof hex !== "string" || !/^[0-9a-f]{64}$/i.test(hex)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function verifySignature(rawBody, timestamp, signature, secret, nowSeconds) {
  if (!secret || !/^\d{10}$/.test(timestamp || "")) return false;
  const sentAt = Number(timestamp);
  if (!Number.isSafeInteger(sentAt) || Math.abs(nowSeconds - sentAt) > MAX_CLOCK_SKEW_SECONDS) {
    return false;
  }
  const supplied = fromHex(signature);
  if (!supplied) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signed = new TextEncoder().encode(timestamp + "." + rawBody);
  return crypto.subtle.verify("HMAC", key, supplied, signed);
}

async function diagnose(env, report) {
  if (!env.AI) {
    return {
      diagnosis: "تم استلام تقرير تقني منقح. تحليل الذكاء الاصطناعي غير مفعّل.",
      category: "unclassified",
      severity: report.status >= 500 ? "high" : "normal",
      recommendedAction: "راجع سجلات التشغيل المنقحة قبل اقتراح تعديل."
    };
  }

  const prompt = [
    "أنت محلل أعطال تقني لمشروع ECHO.",
    "حلل البيانات التقنية المسموح بها فقط.",
    "لا تفترض سببًا مؤكدًا دون دليل.",
    DIAGNOSIS_GUIDANCE,
    "لا تقترح أو تنفذ SQL أو تغييرات D1 أو أي تعديل لقواعد البيانات.",
    "أعد JSON فقط بالحقول: category, severity, diagnosis, recommendedAction.",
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

  const raw = result?.response || result?.choices?.[0]?.message?.content || "";
  try {
    const parsed = JSON.parse(String(raw).replace(/^\x60\x60\x60json\s*/i, "").replace(/\s*\x60\x60\x60$/, ""));
    return {
      category: safeString(parsed.category, 40) || classifyReport(report).category,
      severity: ["low", "normal", "high", "critical"].includes(parsed.severity) ? parsed.severity : classifyReport(report).severity,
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
      if (origin && !ALLOWED_ORIGINS.has(origin)) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Content-Type, X-Echo-Timestamp, X-Echo-Signature",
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
        status: "dependency-proposals-enabled",
        version: VERSION,
        extensionModules: ["diagnostics", "prompt-library", "tool-registry"],
        extensionTools: EXTENSION_TOOLS.map(tool => tool.name),
        databaseAccess: false,
        automaticCodeChanges: true,
        automaticRepairOnServerErrors: true,
        automaticDependencyInstallation: false,
        dependencyPullRequests: true,
        autonomousExtensionEdits: "direct_commit",
        automaticMerge: false,
        productionDeployment: false
      }, 200, origin);
    }

    if (!["/report", "/repair", "/extend", "/dependencies"].includes(url.pathname) || request.method !== "POST") {
      return response({ error: "Not found" }, 404, origin);
    }

    if (!env.EVOLUTION_INGEST_SECRET) {
      return response({ error: "Evolution ingestion is not configured." }, 503, origin);
    }

    const rawBody = await readRawBody(request);
    if (rawBody === null) return response({ error: "Invalid or oversized body." }, 400, origin);

    const validSignature = await verifySignature(
      rawBody,
      request.headers.get("X-Echo-Timestamp"),
      request.headers.get("X-Echo-Signature"),
      env.EVOLUTION_INGEST_SECRET,
      Math.floor(Date.now() / 1000)
    );
    if (!validSignature) return response({ error: "Unauthorized" }, 401, origin);

    let body;
    try { body = JSON.parse(rawBody); }
    catch { return response({ error: "Invalid JSON." }, 400, origin); }

    try {
      if (url.pathname === "/dependencies") {
        const dependencyRequest = validateDependencyRequest(body);
        if (!dependencyRequest) return response({ error: "Invalid dependency request." }, 400, origin);
        const result = await runDependencyProposal(env, dependencyRequest.need);
        return response({
          service: "ECHO Evolution",
          version: VERSION,
          ...result,
          nextStep: result.accepted ? "human_review_and_ci" : "no_dependency_pr"
        }, result.accepted ? 201 : 200, origin);
      }

      const report = validateReport(body);
      if (!report) return response({ error: "Invalid report." }, 400, origin);

      if (url.pathname === "/repair" || url.pathname === "/extend") {
        const result = await runAutonomousExtensionEdit(env, report);
        return response({
          service: "ECHO Evolution",
          version: VERSION,
          ...result,
          nextStep: result.accepted ? "direct_commit_and_automatic_deploy" : "no_safe_extension_change"
        }, result.accepted ? 201 : 200, origin);
      }

      const analysis = await diagnose(env, report);

      // Automatically attempt a constrained extension repair for server-side failures.
      // Client/request errors remain diagnostic-only. The editor has no database access
      // and can write only the isolated extension allowlist.
      if (report.status >= 500 && ["high", "critical"].includes(analysis.severity)) {
        const repair = await runAutonomousExtensionEdit(env, report);
        return response({
          service: "ECHO Evolution",
          version: VERSION,
          accepted: true,
          report,
          analysis,
          repair,
          nextStep: repair.accepted
            ? "repair_committed_ci_and_deploy_pending"
            : "diagnosis_completed_repair_not_applied"
        }, 200, origin);
      }

      return response({
        service: "ECHO Evolution",
        version: VERSION,
        accepted: true,
        report,
        analysis,
        nextStep: "diagnosis_only"
      }, 200, origin);
    } catch {
      // Never log request bodies, signatures, secrets, package requests, or model output.
      return response({ error: "Evolution processing temporarily unavailable." }, 502, origin);
    }
  }
};
