-- Group room enhancements: Co-Host flag, E2EE group media reference, and message reactions

ALTER TABLE group_room_members ADD COLUMN is_cohost INTEGER NOT NULL DEFAULT 0;
ALTER TABLE group_room_messages ADD COLUMN media_key TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS group_room_reactions (
  group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
  msg_id TEXT NOT NULL REFERENCES group_room_messages(id) ON DELETE CASCADE,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (msg_id, uid)
);

CREATE INDEX IF NOT EXISTS group_room_reactions_group_idx ON group_room_reactions(group_id, msg_id);
