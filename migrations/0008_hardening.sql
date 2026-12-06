ALTER TABLE family_child_usage ADD COLUMN used_seconds INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  rate_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS g_ai_messages (
  id TEXT PRIMARY KEY,
  actor_key TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS g_ai_messages_actor_created_idx ON g_ai_messages(actor_key, created_at);

CREATE TABLE IF NOT EXISTS g_ai_usage (
  usage_date TEXT NOT NULL,
  actor_key TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(usage_date, actor_key)
);
