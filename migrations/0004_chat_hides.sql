-- Per-user private chat history deletion markers.
-- A hidden conversation is hidden only for the requesting user; the other participant keeps their history.
CREATE TABLE IF NOT EXISTS chat_hides (
  chat_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  hidden_before INTEGER NOT NULL,
  PRIMARY KEY (chat_id, uid),
  FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS chat_hides_uid_idx ON chat_hides(uid, chat_id);
