// ECHO private file metadata persistence. All operations are scoped to visitor_id.
export async function createPendingFile(env, {
  fileId, visitorId, objectKey, fileName, contentType, sizeBytes
}) {
  return env.DB.prepare(
    "INSERT INTO file_objects (file_id, visitor_id, object_key, file_name, content_type, size_bytes, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')"
  ).bind(fileId, visitorId, objectKey, fileName, contentType, sizeBytes).run();
}

export async function getOwnedFile(env, visitorId, fileId, mode = "any") {
  const filters = {
    any: "deleted_at IS NULL AND status != 'deleted'",
    ready: "status = 'ready' AND deleted_at IS NULL",
    pending: "status = 'pending' AND deleted_at IS NULL"
  };
  const filter = filters[mode];
  if (!filter) throw new Error("Unsupported file lookup mode.");
  return env.DB.prepare(
    `SELECT file_id, object_key, file_name, content_type, size_bytes, status
     FROM file_objects
     WHERE file_id = ? AND visitor_id = ? AND ${filter}
     LIMIT 1`
  ).bind(fileId, visitorId).first();
}

export async function markFileReady(env, visitorId, fileId) {
  return env.DB.prepare(
    "UPDATE file_objects SET status = 'ready', updated_at = CURRENT_TIMESTAMP WHERE file_id = ? AND visitor_id = ? AND status = 'pending' AND deleted_at IS NULL"
  ).bind(fileId, visitorId).run();
}

export async function removePendingFileRecord(env, visitorId, fileId) {
  return env.DB.prepare(
    "DELETE FROM file_objects WHERE file_id = ? AND visitor_id = ? AND status = 'pending'"
  ).bind(fileId, visitorId).run();
}

export async function listReadyFiles(env, visitorId, limit = 100) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 100));
  const result = await env.DB.prepare(
    "SELECT file_id, file_name, content_type, size_bytes, created_at FROM file_objects WHERE visitor_id = ? AND status = 'ready' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ?"
  ).bind(visitorId, safeLimit).all();
  return { files: result.results || [], limit: safeLimit };
}

export async function markFileDeleted(env, visitorId, fileId) {
  return env.DB.prepare(
    "UPDATE file_objects SET status = 'deleted', deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE file_id = ? AND visitor_id = ? AND deleted_at IS NULL"
  ).bind(fileId, visitorId).run();
}
