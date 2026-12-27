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

    await env.DB.prepare(`
      INSERT INTO memories
      (visitor_id, content, category, source)
      VALUES (?, ?, ?, ?)
    `).bind(
      visitorId,
      safeContent,
      safeCategory,
      "chat"
    ).run();

    return true;

  } catch (error) {
    console.error(
      "Memory save:",
      error.message
    );

    return false;
  }
}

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

    await env.DB.prepare(`
      INSERT INTO memories
      (visitor_id, content, category, source)
      VALUES (?, ?, ?, ?)
    `).bind(
      visitorId,
      safeContent,
      safeCategory,
      "chat"
    ).run();

    return true;

  } catch (error) {
    console.error(
      "Memory save:",
      error.message
    );

    return false;
  }
}




export async function deleteMemories(env, visitorId) {
  await env.DB.prepare(`
    DELETE FROM memories
    WHERE visitor_id = ?
  `).bind(visitorId).run();
}


