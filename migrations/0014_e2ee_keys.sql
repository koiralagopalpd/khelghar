-- End-to-End Encryption (E2EE) public identity keys and encrypted payload metadata
CREATE TABLE IF NOT EXISTS user_e2ee_keys (
  uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
  public_jwk TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

ALTER TABLE private_chat_objects ADD COLUMN e2ee_meta TEXT NOT NULL DEFAULT '';
