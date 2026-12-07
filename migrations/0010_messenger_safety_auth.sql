ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '';

ALTER TABLE private_chat_objects ADD COLUMN reply_to_id TEXT NOT NULL DEFAULT '';
ALTER TABLE private_chat_objects ADD COLUMN reply_to_text TEXT NOT NULL DEFAULT '';
ALTER TABLE private_chat_objects ADD COLUMN reply_to_sender TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  uid TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS password_resets_email_idx ON password_resets(email, created_at DESC);

CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_uid TEXT NOT NULL,
  blocked_uid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(blocker_uid, blocked_uid)
);
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON user_blocks(blocked_uid);

CREATE TABLE IF NOT EXISTS user_reports (
  id TEXT PRIMARY KEY,
  reporter_uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_reads (
  chat_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY(chat_id, uid)
);

CREATE TABLE IF NOT EXISTS fcm_tokens (
  token TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'android',
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS fcm_tokens_uid_idx ON fcm_tokens(uid);
