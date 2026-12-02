-- Private Chat payload queue. Content bytes live in R2; D1 stores delivery metadata only.
CREATE TABLE IF NOT EXISTS private_chat_objects (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  recipient_uid TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  byte_size INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  sender_ack INTEGER NOT NULL DEFAULT 0,
  recipient_ack INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  FOREIGN KEY(sender_uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY(recipient_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS private_chat_objects_sender_idx
  ON private_chat_objects(sender_uid, created_at);
CREATE INDEX IF NOT EXISTS private_chat_objects_recipient_idx
  ON private_chat_objects(recipient_uid, recipient_ack, created_at);
CREATE INDEX IF NOT EXISTS private_chat_objects_chat_idx
  ON private_chat_objects(chat_id, created_at);
