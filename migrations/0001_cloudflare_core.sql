PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
 uid TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT, password_salt TEXT,
 username TEXT UNIQUE, username_lower TEXT UNIQUE, display_name TEXT NOT NULL DEFAULT '',
 avatar_color TEXT NOT NULL DEFAULT '#D97706', total_score INTEGER NOT NULL DEFAULT 0,
 wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, games_played INTEGER NOT NULL DEFAULT 0,
 ludo_wins INTEGER NOT NULL DEFAULT 0, kaudi_wins INTEGER NOT NULL DEFAULT 0,
 bagh_chal_wins INTEGER NOT NULL DEFAULT 0, carrom_wins INTEGER NOT NULL DEFAULT 0,
 is_public_profile INTEGER NOT NULL DEFAULT 1, email_verified INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (id_hash TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_uid_idx ON sessions(uid);
CREATE TABLE IF NOT EXISTS friend_requests (
 id TEXT PRIMARY KEY, from_uid TEXT NOT NULL REFERENCES users(uid), to_uid TEXT NOT NULL REFERENCES users(uid),
 from_username TEXT NOT NULL, from_display_name TEXT NOT NULL, to_username TEXT NOT NULL, to_display_name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 UNIQUE(from_uid,to_uid)
);
CREATE TABLE IF NOT EXISTS chats (
 id TEXT PRIMARY KEY, uid_a TEXT NOT NULL REFERENCES users(uid), uid_b TEXT NOT NULL REFERENCES users(uid),
 last_message TEXT NOT NULL DEFAULT '', last_sender_uid TEXT NOT NULL DEFAULT '', last_message_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(uid_a,uid_b)
);
CREATE TABLE IF NOT EXISTS chat_messages (
 id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, sender_uid TEXT NOT NULL REFERENCES users(uid),
 sender_name TEXT NOT NULL, text TEXT NOT NULL, invite_room_id TEXT NOT NULL DEFAULT '', invite_game_type TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_chat_idx ON chat_messages(chat_id,created_at);
CREATE TABLE IF NOT EXISTS game_rooms (
 id TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT NOT NULL, is_public INTEGER NOT NULL DEFAULT 0,
 host_uid TEXT NOT NULL REFERENCES users(uid), updated_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rooms_public_idx ON game_rooms(status,is_public,created_at);
CREATE TABLE IF NOT EXISTS score_claims (
 id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users(uid), room_id TEXT NOT NULL, game_type TEXT NOT NULL, won INTEGER NOT NULL, points INTEGER NOT NULL, created_at INTEGER NOT NULL
);