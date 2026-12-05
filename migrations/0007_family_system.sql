PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS families (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL REFERENCES users(uid),
  pin_salt TEXT,
  pin_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS family_members (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  uid TEXT REFERENCES users(uid) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('parent','child')),
  relation TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted')),
  invited_by TEXT REFERENCES users(uid),
  invited_to_uid TEXT REFERENCES users(uid),
  grade TEXT NOT NULL DEFAULT '',
  daily_minutes INTEGER NOT NULL DEFAULT 30,
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  UNIQUE(family_id,uid)
);
CREATE INDEX IF NOT EXISTS family_members_uid_idx ON family_members(uid,status);
CREATE UNIQUE INDEX IF NOT EXISTS family_one_active_parent_uid ON family_members(uid) WHERE role='parent' AND status='accepted' AND uid IS NOT NULL;

CREATE TABLE IF NOT EXISTS family_child_usage (
  member_id TEXT NOT NULL REFERENCES family_members(id) ON DELETE CASCADE,
  usage_date TEXT NOT NULL,
  used_minutes INTEGER NOT NULL DEFAULT 0,
  extra_minutes INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(member_id,usage_date)
);

CREATE TABLE IF NOT EXISTS family_child_sessions (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES family_members(id) ON DELETE CASCADE,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  last_tick_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS family_child_profiles (
  member_id TEXT PRIMARY KEY REFERENCES family_members(id) ON DELETE CASCADE,
  preferred_name TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'नेपाली',
  interests TEXT NOT NULL DEFAULT '[]',
  behavior_style TEXT NOT NULL DEFAULT 'मिल्ने साथी',
  memory_consent INTEGER NOT NULL DEFAULT 0,
  onboarding_complete INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
