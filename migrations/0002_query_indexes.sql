CREATE INDEX IF NOT EXISTS friend_requests_from_idx ON friend_requests(from_uid, status, updated_at);
CREATE INDEX IF NOT EXISTS friend_requests_to_idx ON friend_requests(to_uid, status, updated_at);
CREATE INDEX IF NOT EXISTS chats_uid_a_idx ON chats(uid_a, last_message_at);
CREATE INDEX IF NOT EXISTS chats_uid_b_idx ON chats(uid_b, last_message_at);
CREATE INDEX IF NOT EXISTS game_rooms_host_idx ON game_rooms(host_uid, status, updated_at);
CREATE INDEX IF NOT EXISTS score_claims_uid_idx ON score_claims(uid, created_at);
