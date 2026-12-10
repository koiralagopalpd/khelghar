-- Per-room user wallpapers and daily wallpaper change tracking
CREATE TABLE IF NOT EXISTS user_room_wallpapers (
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  room_key TEXT NOT NULL,
  wallpaper_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, room_key)
);

CREATE INDEX IF NOT EXISTS user_room_wallpapers_wp_idx ON user_room_wallpapers(wallpaper_id);

CREATE TABLE IF NOT EXISTS wallpaper_daily_usage (
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  usage_date TEXT NOT NULL,
  change_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, usage_date)
);
