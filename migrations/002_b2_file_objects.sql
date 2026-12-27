-- Additive ECHO private-file metadata migration.
-- Apply to echo-public-memory and echo-shard-01..09 after verifying each database.
-- Does not alter visitors, profiles, sessions, memories, conversations, or messages.
CREATE TABLE IF NOT EXISTS file_objects (
  file_id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','deleted')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_file_objects_owner_status
  ON file_objects(visitor_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_file_objects_object_key
  ON file_objects(object_key);
