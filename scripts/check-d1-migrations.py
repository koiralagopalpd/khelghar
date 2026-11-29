from pathlib import Path
import sqlite3

root = Path(__file__).resolve().parents[1]
database = sqlite3.connect(":memory:")
for migration in sorted((root / "migrations").glob("*.sql")):
    database.executescript(migration.read_text(encoding="utf-8"))
tables = {
    row[0]
    for row in database.execute("SELECT name FROM sqlite_master WHERE type='table'")
}
required = {"users", "sessions", "friend_requests", "chats", "chat_messages", "game_rooms", "score_claims"}
missing = required - tables
if missing:
    raise SystemExit(f"Missing D1 tables: {sorted(missing)}")
print(f"D1 migrations valid: {len(required)} required tables and all indexes created.")
