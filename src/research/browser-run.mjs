const API_BASE = "https://api.cloudflare.com/client/v4";
const MAX_MARKDOWN_CHARS = 12000;
const MAX_RECORDS = 6;

function safePublicUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    // Browser Run receives a remote URL, so reject all IP literals and local/reserved hostnames.
    // This avoids turning the rendered crawler into a proxy for private infrastructure.
    if (!host || host.includes(":") || /^\d+(?:\.\d+){0,3}$/.test(host) || /^0x[0-9a-f]+$/i.test(host) ||
        host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".invalid")) return null;
    if (/^(?:0|10|127|169\.254|192\.168)\./.test(host) ||
        /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
        /^169\.254\./.test(host) ||
        /^(?:fc|fd|fe8|fe9|fea|feb)/i.test(host) ||
        host === "::1" || host === "::" || host === "0.0.0.0") return null;
    if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function boundedText(value, max) {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, max) : "";
}

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

export async function crawlWithBrowserRun(options = {}) {
  const accountId = boundedText(options.accountId, 80);
  const apiToken = boundedText(options.apiToken, 300);
  const startUrl = safePublicUrl(options.url);
  const fetchImpl = options.fetchImpl || fetch;
  const wait = options.wait || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const attempts = Math.max(1, Math.min(Number(options.attempts) || 4, 6));
  const delayMs = Math.max(0, Math.min(Number(options.delayMs) || 850, 1500));

  if (!accountId || !apiToken || !startUrl) {
    return { configured: Boolean(accountId && apiToken), started: false, status: "not_configured_or_invalid", jobId: "", records: [] };
  }

  const endpoint = API_BASE + "/accounts/" + encodeURIComponent(accountId) + "/browser-run/crawl";
  const headers = { Authorization: "Bearer " + apiToken, "Content-Type": "application/json" };

  let startResponse;
  try {
    startResponse = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        url: startUrl,
        limit: Math.max(1, Math.min(Number(options.limit) || 4, 6)),
        depth: Math.max(0, Math.min(Number(options.depth) || 1, 2)),
        source: "all",
        formats: ["markdown"],
        render: true,
        maxAge: 1800,
        crawlPurposes: ["search", "ai-input"],
        contentUse: "reference",
        options: { includeExternalLinks: false, includeSubdomains: true }
      }),
      signal: AbortSignal.timeout(10000)
    });
  } catch (error) {
    return { configured: true, started: false, status: "start_network_error", error: boundedText(error?.message, 180), jobId: "", records: [] };
  }

  const startData = await readJson(startResponse);
  const jobId = typeof startData?.result === "string" ? startData.result : startData?.result?.id;
  if (!startResponse.ok || !startData?.success || typeof jobId !== "string" || !jobId) {
    return {
      configured: true, started: false, status: "start_failed", httpStatus: startResponse.status,
      error: boundedText(startData?.errors?.[0]?.message || startData?.error, 180), jobId: "", records: []
    };
  }

  let latest = null;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await wait(delayMs);
    try {
      const statusResponse = await fetchImpl(endpoint + "/" + encodeURIComponent(jobId) + "?limit=10", {
        headers: { Authorization: "Bearer " + apiToken },
        signal: AbortSignal.timeout(10000)
      });
      latest = await readJson(statusResponse);
      if (!statusResponse.ok || !latest?.success) {
        return { configured: true, started: true, status: "poll_failed", httpStatus: statusResponse.status, jobId, records: [] };
      }
      const state = latest?.result?.status || "unknown";
      if (state !== "running") break;
    } catch (error) {
      return { configured: true, started: true, status: "poll_network_error", error: boundedText(error?.message, 180), jobId, records: [] };
    }
  }

  const state = latest?.result?.status || "running";
  if (state !== "completed") {
    return { configured: true, started: true, status: state, jobId, records: [] };
  }

  let resultData = latest;
  if (!Array.isArray(latest?.result?.records)) {
    try {
      const fullResponse = await fetchImpl(endpoint + "/" + encodeURIComponent(jobId) + "?limit=10", {
        headers: { Authorization: "Bearer " + apiToken },
        signal: AbortSignal.timeout(10000)
      });
      resultData = await readJson(fullResponse);
      if (!fullResponse.ok || !resultData?.success) {
        return { configured: true, started: true, status: "result_fetch_failed", jobId, records: [] };
      }
    } catch (error) {
      return { configured: true, started: true, status: "result_network_error", error: boundedText(error?.message, 180), jobId, records: [] };
    }
  }

  const records = (Array.isArray(resultData?.result?.records) ? resultData.result.records : [])
    .filter(record => record?.status === "completed" && record?.outcome === "success")
    .map(record => {
      const url = safePublicUrl(record.url || record.metadata?.url);
      const text = boundedText(record.markdown || record.text || "", MAX_MARKDOWN_CHARS);
      const title = boundedText(record.metadata?.title || record.title || url, 240);
      return url && title && text.length >= 100 ? { url, title, text, status: "browser_rendered" } : null;
    })
    .filter(Boolean)
    .filter((record, index, all) => all.findIndex(other => other.url === record.url) === index)
    .slice(0, MAX_RECORDS);

  return {
    configured: true,
    started: true,
    status: "completed",
    jobId,
    total: Number(resultData?.result?.total) || records.length,
    finished: Number(resultData?.result?.finished) || records.length,
    robots: Array.isArray(resultData?.result?.robots) ? resultData.result.robots.slice(0, 10) : [],
    records
  };
}

export { safePublicUrl };
