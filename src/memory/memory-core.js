// ECHO memory persistence core. Uses the existing D1 schema without migrations.
const MEMORY_CATEGORIES = new Set([
  "general", "preference", "goal", "project", "work", "education"
]);

export async function loadMemories(env, visitorId) {
  try {
    const result = await env.DB.prepare(`
      SELECT id, content, category, created_at
      FROM memories
      WHERE visitor_id = ?
      ORDER BY id DESC
      LIMIT 30
    `).bind(visitorId).all();

    return (result.results || [])
      .filter(row => row.content)
      .reverse();

  } catch (error) {
    console.error(
      "Memory load:",
      error.message
    );

    return [];
  }
}


function memoryContentHash(content) {
  let hash = 2166136261;
  for (const char of String(content || "")) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function readStoredEmbedding(metadataJson, content) {
  try {
    const metadata = JSON.parse(metadataJson || "{}");
    if (metadata.contentHash !== memoryContentHash(content)) return null;
    const vector = metadata.embedding;
    return Array.isArray(vector) && vector.length >= 64 && vector.length <= 2048 &&
      vector.every(value => Number.isFinite(Number(value)))
      ? vector.map(Number)
      : null;
  } catch {
    return null;
  }
}

export async function loadMemoryCandidates(env, visitorId, limit = 100) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 100));
  try {
    const result = await env.DB.prepare(`
      SELECT
        m.id, m.content, m.category, m.created_at,
        mm.embedding_model, mm.metadata_json, mm.status,
        mm.confidence, mm.importance, mm.valid_from, mm.valid_until,
        mm.last_confirmed_at, mm.access_count
      FROM memories AS m
      LEFT JOIN memory_metadata AS mm
        ON mm.memory_id = m.id
        AND mm.visitor_id = m.visitor_id
      WHERE m.visitor_id = ?
        AND (mm.status IS NULL OR mm.status = 'active')
      ORDER BY m.id DESC
      LIMIT ?
    `).bind(visitorId, safeLimit).all();

    return (result.results || [])
      .filter(row => row.content)
      .map(row => ({
        id: row.id,
        content: row.content,
        category: row.category || "general",
        created_at: row.created_at,
        embedding: readStoredEmbedding(row.metadata_json, row.content),
        embeddingModel: row.embedding_model || null,
        status: row.status || "active",
        confidence: row.confidence,
        importance: row.importance,
        valid_from: row.valid_from || null,
        valid_until: row.valid_until || null,
        last_confirmed_at: row.last_confirmed_at || null,
        access_count: row.access_count || 0,
        sourceType: (() => { try { return JSON.parse(row.metadata_json || "{}").sourceType || "legacy_unknown"; } catch { return "legacy_unknown"; } })(),
        sourceRecordedAt: (() => { try { return JSON.parse(row.metadata_json || "{}").recordedAt || row.created_at; } catch { return row.created_at; } })()
      }));
  } catch (error) {
    console.warn("Semantic memory metadata unavailable; using owner-scoped keyword fallback:", error?.message || error);
    const legacy = await loadMemories(env, visitorId);
    return legacy.map(row => ({ ...row, embedding: null, embeddingModel: null }));
  }
}

export async function saveMemoryEmbedding(env, visitorId, memoryId, vector, model = "@cf/baai/bge-m3", content = "") {
  if (!Array.isArray(vector) || vector.length < 64 || vector.length > 2048 ||
      !vector.every(value => Number.isFinite(Number(value)))) return false;

  try {
    const existing = await env.DB.prepare(`
      SELECT metadata_json
      FROM memory_metadata
      WHERE memory_id = ? AND visitor_id = ?
      LIMIT 1
    `).bind(memoryId, visitorId).first();

    let metadata = {};
    try { metadata = JSON.parse(existing?.metadata_json || "{}"); } catch { metadata = {}; }
    metadata.embedding = vector.map(Number);
    metadata.contentHash = memoryContentHash(content);

    const category = await env.DB.prepare(`
      SELECT category FROM memories
      WHERE id = ? AND visitor_id = ?
      LIMIT 1
    `).bind(memoryId, visitorId).first();
    if (!category) return false;

    const memoryType = category.category === "preference" ? "preference"
      : category.category === "goal" ? "goal"
      : category.category === "project" || category.category === "work" || category.category === "education" ? "experience"
      : "fact";

    await env.DB.prepare(`
      INSERT INTO memory_metadata
        (memory_id, visitor_id, memory_type, embedding_model, content_hash, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(memory_id) DO UPDATE SET
        embedding_model = excluded.embedding_model,
        content_hash = excluded.content_hash,
        metadata_json = excluded.metadata_json,
        updated_at = CURRENT_TIMESTAMP
      WHERE memory_metadata.visitor_id = excluded.visitor_id
    `).bind(
      memoryId,
      visitorId,
      memoryType,
      String(model).slice(0, 100),
      memoryContentHash(content),
      JSON.stringify(metadata)
    ).run();
    return true;
  } catch (error) {
    console.warn("Memory embedding persistence unavailable:", error?.message || error);
    return false;
  }
}

export async function saveMemory(
  env,
  visitorId,
  content,
  category = "general"
) {
  const safeContent = String(content || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);

  const safeCategory = MEMORY_CATEGORIES.has(category)
    ? category
    : "general";

  if (safeContent.length < 8) {
    return false;
  }

  try {
    const duplicate = await env.DB.prepare(`
      SELECT id
      FROM memories
      WHERE visitor_id = ?
        AND content = ?
      LIMIT 1
    `).bind(
      visitorId,
      safeContent
    ).first();

    if (duplicate) {
      return false;
    }

    const inserted = await env.DB.prepare(`
      INSERT INTO memories
      (visitor_id, content, category, source)
      VALUES (?, ?, ?, ?)
    `).bind(
      visitorId,
      safeContent,
      safeCategory,
      "chat"
    ).run();

    const memoryId = inserted?.meta?.last_row_id ?? inserted?.last_row_id ?? null;
    if (memoryId !== null && memoryId !== undefined) {
      const memoryType = safeCategory === "preference" ? "preference"
        : safeCategory === "goal" ? "goal"
        : ["project", "work", "education"].includes(safeCategory) ? "experience"
        : "fact";
      const importance = safeCategory === "goal" || safeCategory === "project" ? 0.75
        : safeCategory === "preference" ? 0.65 : 0.5;
      const provenance = {
        sourceType: "user_message",
        captureMethod: "model_extracted_candidate",
        category: safeCategory,
        recordedAt: new Date().toISOString(),
        reviewRequired: true
      };
      try {
        await env.DB.prepare(`
          INSERT OR IGNORE INTO memory_metadata
            (memory_id, visitor_id, memory_type, confidence, importance, status,
             valid_from, metadata_json)
          VALUES (?, ?, ?, ?, ?, 'active', CURRENT_TIMESTAMP, ?)
        `).bind(
          memoryId,
          visitorId,
          memoryType,
          0.65,
          importance,
          JSON.stringify(provenance)
        ).run();
      } catch (metadataError) {
        console.warn("Memory provenance metadata unavailable; memory content remains saved:", metadataError?.message || metadataError);
      }
    }

    return true;

  } catch (error) {
    console.error(
      "Memory save:",
      error.message
    );

    return false;
  }
}

export function isSensitiveMemoryCandidate(content) {
  const value = String(content || "").toLowerCase();
  const patterns = [
    /password|passcode|كلمة المرور|كلمة السر|رمز الدخول/,
    /api[_ -]?key|secret|token|مفتاح سري|مفتاح api/,
    /رقم البطاقة|بطاقة ائتمان|cvv|cvc/,
    /تشخيص|مرض|دواء|علاج|عملية جراحية|حالة صحية/,
    /راتبي|دخلي الشهري|رصيدي البنكي|رقم حسابي البنكي/
  ];
  return patterns.some(pattern => pattern.test(value));
}

export async function deleteMemories(env, visitorId) {
  await env.DB.prepare(`
    DELETE FROM memories
    WHERE visitor_id = ?
  `).bind(visitorId).run();
}


