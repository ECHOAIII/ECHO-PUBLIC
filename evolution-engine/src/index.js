const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function safeText(value, max = 12000) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .slice(0, max);
}

function authorized(request, env) {
  const expected = env.EVOLUTION_SECRET;
  const supplied = request.headers.get("authorization") || "";
  return Boolean(expected && supplied === `Bearer ${expected}`);
}

async function githubFile(env, path) {
  if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is not configured");
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}?ref=${encodeURIComponent(env.GITHUB_BRANCH || "echo-evolution")}`;
  const response = await fetch(url, {
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "ECHO-Evolution-Engine",
    },
  });
  if (!response.ok) throw new Error(`GitHub read failed for ${path}: HTTP ${response.status}`);
  const file = await response.json();
  if (file.encoding !== "base64" || !file.content) throw new Error(`Unsupported GitHub file encoding: ${path}`);
  return atob(file.content.replace(/\n/g, ""));
}

async function diagnose(env, report) {
  if (!env.AI) throw new Error("Workers AI binding is not configured");
  const prompt = [
    "أنت محرك تشخيص تقني لمشروع ECHO.",
    "حلّل الأدلة فقط. لا تخترع ملفات أو أسبابًا غير مثبتة.",
    "لا تقترح أي تعديل على قواعد البيانات أو SQL أو D1 أو السجلات أو المخططات أو الفهارس أو المشغلات.",
    "لا تطلب أسرارًا أو مفاتيح API أو رموز جلسات أو بيانات شخصية.",
    "أعد JSON صالحًا فقط بالمفاتيح: summary, likely_causes, safe_checks, proposed_fix, risk, needs_human_approval.",
    "أي إصلاح يجب أن يكون اقتراحًا فقط، ولا تنفّذ كتابة أو نشرًا.",
    "تقرير العطل:",
    safeText(report, 10000),
  ].join("\n\n");

  const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
    messages: [
      { role: "system", content: "أنت محلل أعطال محافظ. أخرج JSON فقط." },
      { role: "user", content: prompt },
    ],
    max_tokens: 1200,
  });
  return result?.response ?? result;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({
        service: "ECHO Evolution Engine",
        status: "ok",
        mode: "diagnostic-only",
        database_access: false,
        automatic_deploy: false,
      });
    }

    if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401);
    if (request.method !== "POST" || url.pathname !== "/diagnose") {
      return json({ error: "Not found" }, 404);
    }

    try {
      const body = await request.json();
      const report = safeText(body?.report, 10000);
      if (!report.trim()) return json({ error: "A non-empty report is required" }, 400);
      const result = await diagnose(env, report);
      return json({
        ok: true,
        mode: "diagnostic-only",
        database_access: false,
        automatic_changes: false,
        diagnosis: result,
      });
    } catch (error) {
      return json({ error: safeText(error?.message || "Internal error", 500) }, 500);
    }
  },
};
