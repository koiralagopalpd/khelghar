-- Social Group Rooms (max 4 members, 60s seat-holding invites, admin quotas, persistent chat & live mic state)

CREATE TABLE IF NOT EXISTS group_rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  host_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  max_members INTEGER NOT NULL DEFAULT 4,
  active_game_room_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS group_rooms_host_idx ON group_rooms(host_uid, updated_at DESC);

CREATE TABLE IF NOT EXISTS group_room_members (
  group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
  uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('host', 'member')),
  mic_on INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, uid)
);

CREATE INDEX IF NOT EXISTS group_room_members_uid_idx ON group_room_members(uid, joined_at DESC);

CREATE TABLE IF NOT EXISTS group_room_invites (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
  from_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  to_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  responded_at INTEGER
);

CREATE INDEX IF NOT EXISTS group_room_invites_group_idx ON group_room_invites(group_id, status, expires_at);
CREATE INDEX IF NOT EXISTS group_room_invites_to_idx ON group_room_invites(to_uid, status, expires_at);

CREATE TABLE IF NOT EXISTS group_room_messages (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
  sender_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS group_room_messages_group_idx ON group_room_messages(group_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_group_quotas (
  uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
  custom_max_groups INTEGER,
  requested_extra_groups INTEGER NOT NULL DEFAULT 0,
  request_note TEXT NOT NULL DEFAULT '',
  request_status TEXT NOT NULL DEFAULT 'none' CHECK(request_status IN ('none', 'pending', 'approved', 'rejected')),
  requested_at INTEGER,
  reviewed_at INTEGER
);
