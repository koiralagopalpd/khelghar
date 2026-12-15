-- 24-hour user statuses / stories and view tracking
CREATE TABLE IF NOT EXISTS user_statuses (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'text',
  text TEXT NOT NULL DEFAULT '',
  bg_css TEXT NOT NULL DEFAULT '',
  media_key TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS user_statuses_uid_expires_idx ON user_statuses(uid, expires_at DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS status_views (
  status_id TEXT NOT NULL REFERENCES user_statuses(id) ON DELETE CASCADE,
  viewer_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (status_id, viewer_uid)
);
CREATE INDEX IF NOT EXISTS status_views_viewer_idx ON status_views(viewer_uid, status_id);
