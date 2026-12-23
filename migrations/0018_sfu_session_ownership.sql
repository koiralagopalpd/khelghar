-- Cloudflare Realtime SFU session ownership table for strict call/mic authorization

CREATE TABLE IF NOT EXISTS realtime_sfu_sessions (
  session_id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS realtime_sfu_sessions_owner_idx ON realtime_sfu_sessions(owner_uid, expires_at DESC);
