CREATE TABLE IF NOT EXISTS g_ai_profiles (
  uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
  preferred_name TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  age_range TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '[]',
  behavior_style TEXT NOT NULL DEFAULT '',
  memory_consent INTEGER NOT NULL DEFAULT 0,
  onboarding_complete INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
