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
        AND COALESCE(source, '') != 'pending-review'
        AND NOT EXISTS (
          SELECT 1 FROM memory_metadata AS mm
          WHERE mm.memory_id = memories.id
            AND mm.visitor_id = memories.visitor_id
            AND mm.status IN ('pending_review', 'archived', 'outdated')
        )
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
        m.id, m.content, m.category, m.created_at, m.source,
        mm.embedding_model, mm.metadata_json, mm.status,
        mm.confidence, mm.importance, mm.valid_from, mm.valid_until,
        mm.last_confirmed_at, mm.access_count
      FROM memories AS m
      LEFT JOIN memory_metadata AS mm
        ON mm.memory_id = m.id
        AND mm.visitor_id = m.visitor_id
      WHERE m.visitor_id = ?
        AND COALESCE(m.source, '') != 'pending-review'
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

export async function listOwnedMemoriesForReview(env, visitorId, limit = 100) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 100));
  const result = await env.DB.prepare(`
    SELECT
      m.id, m.content, m.category, m.created_at, m.source,
      mm.memory_type, mm.confidence, mm.importance, mm.status,
      mm.valid_from, mm.valid_until, mm.last_confirmed_at,
      mm.metadata_json
    FROM memories AS m
    LEFT JOIN memory_metadata AS mm
      ON mm.memory_id = m.id AND mm.visitor_id = m.visitor_id
    WHERE m.visitor_id = ?
    ORDER BY m.id DESC
    LIMIT ?
  `).bind(visitorId, safeLimit).all();
  return (result.results || []).filter(row => row.content).map(row => {
    let metadata = {};
    try { metadata = JSON.parse(row.metadata_json || "{}"); } catch {}
    return {
      id: row.id,
      content: row.content,
      category: row.category || "general",
      created_at: row.created_at,
      memory_type: row.memory_type || "fact",
      confidence: row.confidence,
      importance: row.importance,
      status: row.status || (row.source === "pending-review" ? "pending_review" : "active"),
      valid_from: row.valid_from || null,
      valid_until: row.valid_until || null,
      last_confirmed_at: row.last_confirmed_at || null,
      sourceType: metadata.sourceType || (row.source === "pending-review" ? "user_message" : "legacy_unknown"),
      captureMethod: metadata.captureMethod || (row.source === "pending-review" ? "model_extracted_candidate" : "unknown"),
      sourceRecordedAt: metadata.recordedAt || row.created_at,
      relation: metadata.relation && typeof metadata.relation === "object" ? metadata.relation : null
    };
  });
}

export async function confirmOwnedMemory(env, visitorId, memoryId) {
  const row = await env.DB.prepare(`
    SELECT m.id, m.category, m.source, mm.metadata_json, mm.memory_type, mm.importance
    FROM memories AS m
    LEFT JOIN memory_metadata AS mm
      ON mm.memory_id = m.id AND mm.visitor_id = m.visitor_id
    WHERE m.id = ? AND m.visitor_id = ?
    LIMIT 1
  `).bind(memoryId, visitorId).first();
  if (!row) return false;
  let metadata = {};
  try { metadata = JSON.parse(row.metadata_json || "{}"); } catch {}
  metadata.reviewRequired = false;
  metadata.lastReviewedAt = new Date().toISOString();
  metadata.lastReviewDecision = "confirmed";
  const category = row.category || "general";
  const memoryType = row.memory_type || (category === "preference" ? "preference"
    : category === "goal" ? "goal"
    : ["project", "work", "education"].includes(category) ? "experience" : "fact");
  const importance = Number.isFinite(Number(row.importance)) ? Number(row.importance)
    : category === "goal" || category === "project" ? 0.75 : category === "preference" ? 0.65 : 0.5;
  await env.DB.prepare(`
    INSERT INTO memory_metadata
      (memory_id, visitor_id, memory_type, confidence, importance, status,
       valid_from, last_confirmed_at, metadata_json)
    VALUES (?, ?, ?, 0.95, ?, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)
    ON CONFLICT(memory_id) DO UPDATE SET
      status = 'active',
      confidence = MAX(memory_metadata.confidence, 0.95),
      last_confirmed_at = CURRENT_TIMESTAMP,
      metadata_json = excluded.metadata_json,
      updated_at = CURRENT_TIMESTAMP
    WHERE memory_metadata.visitor_id = excluded.visitor_id
  `).bind(memoryId, visitorId, memoryType, importance, JSON.stringify(metadata)).run();
  if (row.source === "pending-review") {
    await env.DB.prepare(`
      UPDATE memories SET source = 'chat'
      WHERE id = ? AND visitor_id = ?
    `).bind(memoryId, visitorId).run();
  }
  return true;
}

export async function archiveOwnedMemory(env, visitorId, memoryId) {
  const result = await env.DB.prepare(`
    INSERT INTO memory_metadata
      (memory_id, visitor_id, memory_type, confidence, importance, status, valid_from, metadata_json)
    SELECT m.id, m.visitor_id,
      CASE
        WHEN m.category = 'preference' THEN 'preference'
        WHEN m.category = 'goal' THEN 'goal'
        WHEN m.category IN ('project','work','education') THEN 'experience'
        ELSE 'fact'
      END,
      0.65, 0.5, 'archived', CURRENT_TIMESTAMP, '{}'
    FROM memories AS m
    WHERE m.id = ? AND m.visitor_id = ?
    ON CONFLICT(memory_id) DO UPDATE SET
      status = 'archived', updated_at = CURRENT_TIMESTAMP
    WHERE memory_metadata.visitor_id = excluded.visitor_id
  `).bind(memoryId, visitorId).run();
  return Number(result?.meta?.changes ?? result?.changes ?? 0) > 0;
}

export async function replaceOwnedMemory(env, visitorId, memoryId, content, category) {
  const safeContent = String(content || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);
  const allowed = new Set(["general", "preference", "goal", "project", "work", "education"]);
  const safeCategory = allowed.has(category) ? category : "general";
  if (safeContent.length < 8) return { ok: false, reason: "invalid_content" };

  const old = await env.DB.prepare(`
    SELECT m.id, mm.importance, mm.metadata_json
    FROM memories AS m
    LEFT JOIN memory_metadata AS mm
      ON mm.memory_id = m.id AND mm.visitor_id = m.visitor_id
    WHERE m.id = ? AND m.visitor_id = ?
    LIMIT 1
  `).bind(memoryId, visitorId).first();
  if (!old) return { ok: false, reason: "not_found" };
  if (safeContent === (await env.DB.prepare(`
    SELECT content FROM memories WHERE id = ? AND visitor_id = ? LIMIT 1
  `).bind(memoryId, visitorId).first())?.content) return { ok: false, reason: "unchanged" };

  const inserted = await env.DB.prepare(`
    INSERT INTO memories (visitor_id, content, category, source)
    VALUES (?, ?, ?, 'user-confirmed-update')
    RETURNING id
  `).bind(visitorId, safeContent, safeCategory).first();
  const newId = inserted?.id;
  if (!newId) return { ok: false, reason: "insert_failed" };

  const memoryType = safeCategory === "preference" ? "preference"
    : safeCategory === "goal" ? "goal"
    : ["project", "work", "education"].includes(safeCategory) ? "experience" : "fact";
  const provenance = {
    sourceType: "user_confirmation",
    captureMethod: "explicit_user_update",
    category: safeCategory,
    recordedAt: new Date().toISOString(),
    reviewRequired: false,
    supersedesMemoryId: String(memoryId)
  };
  try {
    await env.DB.prepare(`
      INSERT INTO memory_metadata
        (memory_id, visitor_id, memory_type, confidence, importance, status,
         valid_from, last_confirmed_at, metadata_json)
      VALUES (?, ?, ?, 1, ?, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)
    `).bind(newId, visitorId, memoryType, Number(old.importance) || 0.5, JSON.stringify(provenance)).run();
  } catch (error) {
    console.error("Replacement memory metadata:", error?.message || error);
    return { ok: false, reason: "metadata_failed", newMemoryId: newId };
  }

  await env.DB.prepare(`
    INSERT INTO memory_metadata
      (memory_id, visitor_id, memory_type, confidence, importance, status, valid_from, metadata_json)
    SELECT m.id, m.visitor_id,
      CASE
        WHEN m.category = 'preference' THEN 'preference'
        WHEN m.category = 'goal' THEN 'goal'
        WHEN m.category IN ('project','work','education') THEN 'experience'
        ELSE 'fact'
      END,
      0.65, COALESCE(?, 0.5), 'outdated', CURRENT_TIMESTAMP, '{}'
    FROM memories AS m
    WHERE m.id = ? AND m.visitor_id = ?
    ON CONFLICT(memory_id) DO UPDATE SET
      status = 'outdated', updated_at = CURRENT_TIMESTAMP
    WHERE memory_metadata.visitor_id = excluded.visitor_id
  `).bind(Number(old.importance) || 0.5, memoryId, visitorId).run();
  return { ok: true, newMemoryId: newId };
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
  category = "general",
  relation = null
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
      "pending-review"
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
        reviewRequired: true,
        relation: relation && typeof relation === "object" ? {
          type: String(relation.type || "").slice(0, 40),
          relatedMemoryId: String(relation.relatedMemoryId || "").slice(0, 40),
          score: Math.max(0, Math.min(1, Number(relation.score) || 0))
        } : null
      };
      try {
        await env.DB.prepare(`
          INSERT OR IGNORE INTO memory_metadata
            (memory_id, visitor_id, memory_type, confidence, importance, status,
             valid_from, metadata_json)
          VALUES (?, ?, ?, ?, ?, 'pending_review', CURRENT_TIMESTAMP, ?)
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


