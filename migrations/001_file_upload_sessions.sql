-- ECHO file storage foundation
-- Additive only: does not alter visitors, profiles, sessions, memories,
-- conversations, messages, file_documents, or file_chunks.
-- Apply to the primary D1 and all nine shard databases.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS file_upload_sessions (
  upload_id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  conversation_id TEXT,
  document_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  r2_multipart_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  part_size INTEGER NOT NULL CHECK (part_size >= 5242880),
  total_parts INTEGER NOT NULL CHECK (total_parts BETWEEN 1 AND 10000),
  status TEXT NOT NULL DEFAULT 'initiated'
    CHECK (status IN ('initiated','uploading','completing','completed','aborted','failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_file_upload_sessions_owner
  ON file_upload_sessions(visitor_id, created_at);

CREATE INDEX IF NOT EXISTS idx_file_upload_sessions_status
  ON file_upload_sessions(status, expires_at);

CREATE TABLE IF NOT EXISTS file_upload_parts (
  upload_id TEXT NOT NULL,
  part_number INTEGER NOT NULL CHECK (part_number BETWEEN 1 AND 10000),
  etag TEXT NOT NULL,
  part_size INTEGER NOT NULL CHECK (part_size > 0),
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (upload_id, part_number),
  FOREIGN KEY (upload_id) REFERENCES file_upload_sessions(upload_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_file_upload_parts_upload
  ON file_upload_parts(upload_id);
