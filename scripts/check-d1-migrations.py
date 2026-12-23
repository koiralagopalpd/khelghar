from pathlib import Path
import re
import sqlite3

root = Path(__file__).resolve().parents[1]
migration_dir = root / "migrations"
migration_files = sorted(migration_dir.glob("*.sql"))

if not migration_files:
    raise SystemExit("No D1 migration files found.")

# Catch missing or misnumbered migrations before applying the schema.
numbers = []
for path in migration_files:
    match = re.match(r"^(\d+)_", path.name)
    if not match:
        raise SystemExit(
            f"Invalid migration filename: {path.name}. "
            "Expected a numeric prefix such as 0001_."
        )
    numbers.append(int(match.group(1)))
expected_numbers = list(range(1, numbers[-1] + 1))
if numbers != expected_numbers:
    raise SystemExit(
        f"D1 migration sequence has a gap or duplicate: found {numbers}, "
        f"expected {expected_numbers}."
    )

database = sqlite3.connect(":memory:")
database.execute("PRAGMA foreign_keys = ON")

for migration in migration_files:
    try:
        database.executescript(migration.read_text(encoding="utf-8"))
    except sqlite3.Error as error:
        raise SystemExit(f"D1 migration failed ({migration.name}): {error}") from error

tables = {
    row[0]
    for row in database.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    )
}
required_tables = {
    "users", "sessions", "friend_requests", "chats", "chat_messages",
    "game_rooms", "score_claims", "private_chat_objects", "chat_hides",
    "g_ai_profiles", "families", "family_members", "family_child_usage",
    "family_child_sessions", "family_child_profiles", "auth_rate_limits",
    "g_ai_messages", "g_ai_usage", "g_ai_memories", "password_resets",
    "user_blocks", "user_reports", "chat_reads", "fcm_tokens",
    "app_settings", "wallpapers", "saved_messages", "scheduled_messages",
    "friend_events", "live_locations", "group_rooms", "group_room_members",
    "group_room_invites", "group_room_messages", "user_group_quotas",
    "user_room_wallpapers", "wallpaper_daily_usage", "user_e2ee_keys",
    "group_room_keys", "user_statuses", "status_views", "realtime_sfu_sessions",
}
missing_tables = required_tables - tables
if missing_tables:
    raise SystemExit(f"Missing D1 tables: {sorted(missing_tables)}")

indexes = {
    row[0]
    for row in database.execute(
        "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'"
    )
}
required_indexes = {
    "sessions_uid_idx", "chat_messages_chat_idx", "rooms_public_idx",
    "friend_requests_from_idx", "friend_requests_to_idx", "chats_uid_a_idx",
    "chats_uid_b_idx", "game_rooms_host_idx", "score_claims_uid_idx",
    "private_chat_objects_sender_idx", "private_chat_objects_recipient_idx",
    "private_chat_objects_chat_idx", "chat_hides_uid_idx",
    "family_members_uid_idx", "family_one_active_parent_uid",
    "g_ai_messages_actor_created_idx", "password_resets_email_idx",
    "user_blocks_blocked_idx", "fcm_tokens_uid_idx",
    "wallpapers_active_sort_idx", "saved_messages_uid_idx",
    "scheduled_messages_due_idx", "scheduled_messages_uid_idx",
    "friend_events_due_idx", "friend_events_uid_idx",
    "live_locations_chat_idx", "group_rooms_host_idx",
    "group_room_members_uid_idx", "group_room_invites_group_idx",
    "group_room_invites_to_idx", "group_room_messages_group_idx",
    "user_room_wallpapers_wp_idx", "group_room_keys_target_idx",
    "private_chat_objects_created_idx", "user_statuses_uid_expires_idx",
    "status_views_viewer_idx", "realtime_sfu_sessions_owner_idx",
}
missing_indexes = required_indexes - indexes
if missing_indexes:
    raise SystemExit(f"Missing D1 indexes: {sorted(missing_indexes)}")

foreign_key_errors = database.execute("PRAGMA foreign_key_check").fetchall()
if foreign_key_errors:
    raise SystemExit(f"D1 foreign-key check failed: {foreign_key_errors[:10]}")

print(
    f"D1 migrations valid: {len(migration_files)} migrations, "
    f"{len(required_tables)} required tables, {len(required_indexes)} required indexes; "
    "foreign keys clean."
)
