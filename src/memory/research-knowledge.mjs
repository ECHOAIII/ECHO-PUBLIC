// Persistent source-backed research knowledge and lightweight concept graph.
const MAX_SOURCE_TEXT = 9000;
const MAX_SOURCES_PER_TURN = 10;
const MAX_QUERY_TERMS = 8;
const MAX_CLAIMS = 8;
const MAX_CONCEPTS = 18;

function cleanText(value, limit) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function getDomain(url) {
  try { return new URL(url).hostname.toLowerCase().slice(0, 255); }
  catch { return ""; }
}

function tokenize(value) {
  return cleanText(value, 12000)
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(term => term.length >= 3 && term.length <= 40);
}

const STOP_WORDS = new Set([
  "the","and","for","with","that","this","from","are","was","were","will","into","your","you","not","but","can","has","have","had","its","their","they","them","then","than","also","about","using","used","use",
  "من","في","على","إلى","الى","عن","هذا","هذه","ذلك","تلك","هو","هي","هم","هن","كان","كانت","يكون","تكون","مع","ما","ماذا","كيف","لماذا","كل","بعض","بين","بعد","قبل","أو","او","أن","إن","قد","تم","عند","حتى","مثل","حيث","إذا","اذا"
]);

function uniqueTerms(value, max = MAX_CONCEPTS) {
  const counts = new Map();
  for (const term of tokenize(value)) {
    if (STOP_WORDS.has(term)) continue;
    counts.set(term, (counts.get(term) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([term]) => term);
}

function extractClaims(value) {
  return cleanText(value, MAX_SOURCE_TEXT)
    .split(/(?<=[.!?؟])\s+|\n+/u)
    .map(sentence => cleanText(sentence, 420))
    .filter(sentence => sentence.length >= 45)
    .slice(0, MAX_CLAIMS);
}

function parseMetadata(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function conceptsForQuery(query) {
  return [...new Set(tokenize(query))].slice(0, MAX_QUERY_TERMS);
}

function relateSources(rows) {
  return rows.map((row, index) => {
    const own = new Set(row.concepts || []);
    const related = rows
      .filter((other, otherIndex) => otherIndex !== index)
      .map(other => ({
        source_id: other.source_id,
        title: other.title,
        url: other.url,
        shared_concepts: (other.concepts || []).filter(term => own.has(term)).slice(0, 6)
      }))
      .filter(item => item.shared_concepts.length > 0)
      .sort((a, b) => b.shared_concepts.length - a.shared_concepts.length)
      .slice(0, 4);
    return { ...row, related_sources: related };
  });
}

export function buildResearchKnowledge(document, query) {
  const title = cleanText(document?.title, 240);
  const url = cleanText(document?.url, 2048);
  const text = cleanText(document?.text, MAX_SOURCE_TEXT);
  return {
    capture: "autonomous_web_research",
    version: 2,
    query: cleanText(query, 500),
    concepts: uniqueTerms(title + " " + text),
    claims: extractClaims(text),
    contentLength: text.length,
    extractedAt: new Date().toISOString()
  };
}

export async function persistResearchSources(env, visitorId, conversationId, documents, query) {
  if (!env?.DB || !visitorId || !Array.isArray(documents)) {
    return { saved: 0, skipped: 0, available: false };
  }

  let saved = 0;
  let skipped = 0;
  for (const item of documents.slice(0, MAX_SOURCES_PER_TURN)) {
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
    const knowledge = buildResearchKnowledge({ title, url: parsed.toString(), text: snippet }, query);
    const metadata = JSON.stringify(knowledge);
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
  const terms = conceptsForQuery(query);
  if (!terms.length) return [];

  const clauses = terms.map(() => "(LOWER(COALESCE(title, '')) LIKE ? OR LOWER(COALESCE(snippet, '')) LIKE ? OR LOWER(COALESCE(domain, '')) LIKE ? OR LOWER(COALESCE(metadata_json, '')) LIKE ?)");
  const bindings = [visitorId];
  for (const term of terms) {
    const pattern = "%" + term + "%";
    bindings.push(pattern, pattern, pattern, pattern);
  }
  bindings.push(Math.max(1, Math.min(Number(limit) || 5, 8)));

  try {
    const result = await env.DB.prepare(
      "SELECT source_id, title, url, domain, snippet, retrieved_at, metadata_json FROM web_sources WHERE visitor_id = ? AND (" +
      clauses.join(" OR ") + ") ORDER BY retrieved_at DESC LIMIT ?"
    ).bind(...bindings).all();

    const rows = (result.results || []).filter(row => row.url && row.snippet).map(row => {
      const metadata = parseMetadata(row.metadata_json);
      return {
        source_id: row.source_id,
        title: row.title,
        url: row.url,
        domain: row.domain,
        snippet: row.snippet,
        retrieved_at: row.retrieved_at,
        concepts: Array.isArray(metadata.concepts) ? metadata.concepts.slice(0, MAX_CONCEPTS) : uniqueTerms(row.title + " " + row.snippet),
        claims: Array.isArray(metadata.claims) ? metadata.claims.slice(0, MAX_CLAIMS) : extractClaims(row.snippet)
      };
    });
    return relateSources(rows);
  } catch (error) {
    console.warn("Research knowledge lookup unavailable:", error?.message || error);
    return [];
  }
}
