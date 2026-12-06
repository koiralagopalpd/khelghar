CREATE TABLE IF NOT EXISTS g_ai_memories (
  actor_key TEXT PRIMARY KEY,
  notes TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);

ALTER TABLE g_ai_messages ADD COLUMN suggested_game TEXT NOT NULL DEFAULT '';
