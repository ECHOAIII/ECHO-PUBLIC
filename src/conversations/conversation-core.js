// ECHO conversation persistence core. Existing D1 schema and ownership rules are preserved.
class ConversationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function getOrCreateConversation(
  env,
  visitorId,
  conversationId,
  title
) {
  if (conversationId) {
    if (
      typeof conversationId !== "string" ||
      conversationId.length > 100
    ) {
      throw new ConversationError(
        "معرّف المحادثة غير صالح."
      );
    }

    const existing = await env.DB.prepare(`
      SELECT conversation_id
      FROM conversations
      WHERE conversation_id = ?
        AND visitor_id = ?
      LIMIT 1
    `).bind(
      conversationId,
      visitorId
    ).first();

    if (!existing) {
      throw new ConversationError(
        "المحادثة غير موجودة أو لا تملك صلاحية الوصول إليها.",
        404
      );
    }

    return conversationId;
  }

  const newId = crypto.randomUUID();

  const safeTitle = String(
    title || "محادثة جديدة"
  )
    .trim()
    .slice(0, 100) || "محادثة جديدة";

  await env.DB.prepare(`
    INSERT INTO conversations
    (conversation_id, visitor_id, title)
    VALUES (?, ?, ?)
  `).bind(
    newId,
    visitorId,
    safeTitle
  ).run();

  return newId;
}

export async function loadTrustedConversationHistory(
  env,
  visitorId,
  conversationId,
  limit = 19,
  maxHistoryMessages = 19
) {
  const safeLimit = Math.max(
    1,
    Math.min(
      Number(limit) || maxHistoryMessages,
      maxHistoryMessages
    )
  );

  const result = await env.DB.prepare(`
    SELECT role, content
    FROM messages
    WHERE visitor_id = ?
      AND conversation_id = ?
      AND role IN ('user', 'assistant')
    ORDER BY created_at DESC, rowid DESC
    LIMIT ?
  `).bind(
    visitorId,
    conversationId,
    safeLimit
  ).all();

  return (result.results || [])
    .reverse()
    .filter(message =>
      ["user", "assistant"].includes(message.role) &&
      typeof message.content === "string"
    )
    .map(message => ({
      role: message.role,
      content: message.content.slice(0, 8000)
    }));
}

export async function saveConversationMessages(
  env,
  visitorId,
  conversationId,
  userText,
  reply
) {
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO messages
      (message_id, conversation_id, visitor_id, role, content)
      VALUES (?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      conversationId,
      visitorId,
      "user",
      userText.slice(0, 8000)
    ),

    env.DB.prepare(`
      INSERT INTO messages
      (message_id, conversation_id, visitor_id, role, content)
      VALUES (?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      conversationId,
      visitorId,
      "assistant",
      reply.slice(0, 8000)
    ),

    env.DB.prepare(`
      UPDATE conversations
      SET updated_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ?
        AND visitor_id = ?
    `).bind(
      conversationId,
      visitorId
    )
  ]);
}

// GET /conversations

export async function listConversations(env, visitorId, url, pageSize = 50) {
  const rawOffset = Number(
    url.searchParams.get("offset") || 0
  );

  const offset = Number.isInteger(rawOffset)
    ? Math.max(0, Math.min(rawOffset, 100000))
    : 0;

  const result = await env.DB.prepare(`
    SELECT
      c.conversation_id,
      c.title,
      c.created_at,
      c.updated_at,
      (
        SELECT COUNT(*)
        FROM messages m
        WHERE m.conversation_id = c.conversation_id
          AND m.visitor_id = c.visitor_id
      ) AS message_count
    FROM conversations c
    WHERE c.visitor_id = ?
    ORDER BY c.updated_at DESC
    LIMIT ? OFFSET ?
  `).bind(
    visitorId,
    pageSize,
    offset
  ).all();

  return {
    conversations: result.results || [],
    limit: pageSize,
    offset,
    hasMore: (result.results || []).length === pageSize
  };
}

// GET /conversations/:id

export async function getConversation(
  env,
  visitorId,
  conversationId
) {
  const conversation = await env.DB.prepare(`
    SELECT conversation_id, title, created_at, updated_at
    FROM conversations
    WHERE conversation_id = ?
      AND visitor_id = ?
    LIMIT 1
  `).bind(
    conversationId,
    visitorId
  ).first();

  if (!conversation) {
    throw new ConversationError(
      "المحادثة غير موجودة.",
      404
    );
  }

  const result = await env.DB.prepare(`
    SELECT message_id, role, content, created_at
    FROM messages
    WHERE conversation_id = ?
      AND visitor_id = ?
    ORDER BY created_at ASC, rowid ASC
    LIMIT 500
  `).bind(
    conversationId,
    visitorId
  ).all();

  return {
    conversation,
    messages: result.results || []
  };
}

// POST /conversations/delete

export async function deleteConversation(env, visitorId, body) {
  const conversationId = String(
    body.conversationId || ""
  );

  if (
    !conversationId ||
    conversationId.length > 100
  ) {
    throw new ConversationError(
      "معرّف المحادثة غير صالح."
    );
  }

  const existing = await env.DB.prepare(`
    SELECT conversation_id
    FROM conversations
    WHERE conversation_id = ?
      AND visitor_id = ?
    LIMIT 1
  `).bind(
    conversationId,
    visitorId
  ).first();

  if (!existing) {
    throw new ConversationError(
      "المحادثة غير موجودة.",
      404
    );
  }

  await env.DB.batch([
    env.DB.prepare(`
      DELETE FROM messages
      WHERE conversation_id = ?
        AND visitor_id = ?
    `).bind(
      conversationId,
      visitorId
    ),

    env.DB.prepare(`
      DELETE FROM conversations
      WHERE conversation_id = ?
        AND visitor_id = ?
    `).bind(
      conversationId,
      visitorId
    )
  ]);

  return {
    deleted: true,
    conversationId
  };
}
