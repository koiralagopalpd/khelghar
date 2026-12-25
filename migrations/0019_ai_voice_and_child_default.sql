-- Add per-user AI Voice admin controls and separate daily voice usage tracking.
ALTER TABLE users ADD COLUMN ai_voice_allowed INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN ai_voice_daily_limit INTEGER NOT NULL DEFAULT 15;
ALTER TABLE g_ai_usage ADD COLUMN voice_requests INTEGER NOT NULL DEFAULT 0;
