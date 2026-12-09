-- Super-app feature expansion:
-- Admin controls (koiralagopalpd@gmail.com exclusive), user remote-help permissions & bans,
-- Admin-managed wallpapers, saved messages, scheduled auto-send messages,
-- friend birthday/event reminders, and real/live location shares.

ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN remote_help_allowed INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN selected_wallpaper_id TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN birthday TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wallpapers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  image_key TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  bg_css TEXT NOT NULL DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT '#10B981',
  bubble_me TEXT NOT NULL DEFAULT '#0B5D4E',
  bubble_peer TEXT NOT NULL DEFAULT '#1B2532',
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wallpapers_active_sort_idx ON wallpapers(is_active, sort_order, created_at DESC);

CREATE TABLE IF NOT EXISTS saved_messages (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  chat_id TEXT NOT NULL DEFAULT '',
  source_sender_name TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  payload_kind TEXT NOT NULL DEFAULT 'text',
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS saved_messages_uid_idx ON saved_messages(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS scheduled_messages (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  recipient_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  text TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  error_msg TEXT NOT NULL DEFAULT '',
  sent_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scheduled_messages_due_idx ON scheduled_messages(status, send_at);
CREATE INDEX IF NOT EXISTS scheduled_messages_uid_idx ON scheduled_messages(uid, send_at DESC);

CREATE TABLE IF NOT EXISTS friend_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  friend_uid TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'birthday',
  event_date TEXT NOT NULL,
  remind_at INTEGER NOT NULL,
  repeat_yearly INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  notified_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS friend_events_due_idx ON friend_events(notified_at, remind_at);
CREATE INDEX IF NOT EXISTS friend_events_uid_idx ON friend_events(uid, remind_at ASC);

CREATE TABLE IF NOT EXISTS live_locations (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy REAL NOT NULL DEFAULT 0,
  label TEXT NOT NULL DEFAULT '',
  is_live INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,
  stopped_at INTEGER,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS live_locations_chat_idx ON live_locations(chat_id, updated_at DESC);
