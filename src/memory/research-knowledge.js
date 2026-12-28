// Persistent, source-backed research knowledge for ECHO.
// Uses the existing web_sources table; no schema migration is required.
const MAX_SOURCE_TEXT = 9000;
const MAX_SOURCES_PER_TURN = 10;
const MAX_QUERY_TERMS = 6;

function cleanText(value, limit) {
  return String(value || "")
    .replace(/[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]/g, " ")
    .replace(/\\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function getDomain(url) {
  try { return new URL(url).hostname.toLowerCase().slice(0, 255); }
  catch { return ""; }
}

function queryTerms(query) {
  const terms = cleanText(query, 1000)
    .toLowerCase()
    .split(/[^\\p{L}\\p{N}]+/u)
    .filter(term => term.length >= 3 && term.length <= 40);
  return [...new Set(terms)].slice(0, MAX_QUERY_TERMS);
}

export async function persistResearchSources(env, visitorId, conversationId, documents, query) {
  if (!env?.DB || !visitorId || !Array.isArray(documents)) {
    return { saved: 0, skipped: 0, available: false };
  }

  let saved = 0;
  let skipped = 0;
  const bounded = documents.slice(0, MAX_SOURCES_PER_TURN);

  for (const item of bounded) {
    const title = cleanText(item?.title, 240);
    const url = cleanText(item?.url, 2048);
    const snippet = cleanText(item?.text, MAX_SOURCE_TEXT);
    let parsed;
    try { parsed = new URL(url); } catch { skipped++; continue; }
    if (!["http:", "https:"].includes(parsed.protocol) || !title || snippet.length < 80) {
      skipped++;
      continue;
    }

    const sourceId = crypto.randomUUID();
    const metadata = JSON.stringify({
      capture: "autonomous_web_research",
      query: cleanText(query, 500),
      contentLength: snippet.length,
      version: 1
    });

    try {
      const existing = await env.DB.prepare(
        "SELECT source_id FROM web_sources WHERE visitor_id = ? AND url = ? ORDER BY retrieved_at DESC LIMIT 1"
      ).bind(visitorId, parsed.toString()).first();

      if (existing?.source_id) {
        await env.DB.prepare(
          "UPDATE web_sources SET title = ?, domain = ?, snippet = ?, retrieved_at = CURRENT_TIMESTAMP, metadata_json = ? WHERE source_id = ? AND visitor_id = ?"
        ).bind(title, getDomain(parsed.toString()), snippet, metadata, existing.source_id, visitorId).run();
      } else {
        await env.DB.prepare(
          "INSERT INTO web_sources (source_id, visitor_id, conversation_id, title, url, domain, source_type, snippet, metadata_json) VALUES (?, ?, ?, ?, ?, ?, 'web', ?, ?)"
        ).bind(sourceId, visitorId, conversationId || null, title, parsed.toString(), getDomain(parsed.toString()), snippet, metadata).run();
      }
      saved++;
    } catch (error) {
      console.warn("Research source save skipped:", error?.message || error);
      skipped++;
    }
  }

  return { saved, skipped, available: true };
}

export async function retrieveResearchKnowledge(env, visitorId, query, limit = 5) {
  if (!env?.DB || !visitorId) return [];
  const terms = queryTerms(query);
  if (!terms.length) return [];

  const clauses = terms.map(() => "(LOWER(COALESCE(title, '')) LIKE ? OR LOWER(COALESCE(snippet, '')) LIKE ? OR LOWER(COALESCE(domain, '')) LIKE ?)");
  const bindings = [visitorId];
  for (const term of terms) {
    const pattern = "%" + term + "%";
    bindings.push(pattern, pattern, pattern);
  }
  bindings.push(Math.max(1, Math.min(Number(limit) || 5, 8)));

  try {
    const result = await env.DB.prepare(
      "SELECT title, url, domain, snippet, retrieved_at FROM web_sources WHERE visitor_id = ? AND (" +
      clauses.join(" OR ") +
      ") ORDER BY retrieved_at DESC LIMIT ?"
    ).bind(...bindings).all();
    return (result.results || []).filter(row => row.url && row.snippet);
  } catch (error) {
    console.warn("Research knowledge lookup unavailable:", error?.message || error);
    return [];
  }
}
