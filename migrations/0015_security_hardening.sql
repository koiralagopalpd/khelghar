-- Security hardening: E2EE key recovery backups, Group Chat E2EE + key rotation, and encrypted scheduled messages

ALTER TABLE user_e2ee_keys ADD COLUMN encrypted_backup TEXT NOT NULL DEFAULT '';
ALTER TABLE user_e2ee_keys ADD COLUMN backup_salt TEXT NOT NULL DEFAULT '';
ALTER TABLE user_e2ee_keys ADD COLUMN backup_kdf_iters INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_e2ee_keys ADD COLUMN backup_updated_at INTEGER NOT NULL DEFAULT 0;

ALTER TABLE group_rooms ADD COLUMN key_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS group_room_keys (
  group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
  key_version INTEGER NOT NULL,
  target_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  sender_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  sender_public_jwk TEXT NOT NULL,
  wrapped_key TEXT NOT NULL,
  iv TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, key_version, target_uid)
);

CREATE INDEX IF NOT EXISTS group_room_keys_target_idx ON group_room_keys(target_uid, group_id, key_version);

ALTER TABLE scheduled_messages ADD COLUMN e2ee_meta TEXT NOT NULL DEFAULT '';
ALTER TABLE scheduled_messages ADD COLUMN e2ee_ciphertext TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS private_chat_objects_created_idx ON private_chat_objects(created_at);
