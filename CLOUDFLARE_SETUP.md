# G CHAUTARI Cloudflare Setup

The application uses Cloudflare Pages Functions / Workers, D1, R2, and Durable Objects (`GAME_ROOMS`). Static assets are served directly.

## Pages build
- Build command: `npm run build`
- Output directory: `dist`
- Branch: `main`

## D1 Migrations
Database: `khelghar-db`; Production binding: `DB`.
Run migrations in order (`npx wrangler d1 execute khelghar-db --remote --file=<path>`):
1. `migrations/0001_cloudflare_core.sql`
2. `migrations/0002_query_indexes.sql`
3. `migrations/0003_private_chat_objects.sql`
4. `migrations/0004_chat_hides.sql`
5. `migrations/0005_g_ai_profiles.sql`
6. `migrations/0006_g_ai_child_safety.sql`
7. `migrations/0007_family_system.sql`
8. `migrations/0008_hardening.sql`
9. `migrations/0009_g_memory.sql`
10. `migrations/0010_messenger_safety_auth.sql`
11. `migrations/0011_super_app_features.sql`
12. `migrations/0012_social_group_rooms.sql`
13. `migrations/0013_room_wallpapers.sql`

## Durable Objects
Deploy `wrangler-room.jsonc` using `npx wrangler deploy --config wrangler-room.jsonc`.
Production binding:
- `GAME_ROOMS` → class `GameRoomHub` in script `khelghar-room-hub`

Durable Objects remain dedicated to game rooms, presence/typing/read realtime sockets, WebRTC signaling, and scheduled message / reminder alarms. Private Chat media/payloads are stored in R2 + local IndexedDB.

## R2 for Private Chat & Avatars
Create an R2 bucket named `khelghar-private-chat`. Bind:
- Variable name: `CHAT_MEDIA`
- R2 bucket: `khelghar-private-chat`

## Variables and Secrets
Configure in Cloudflare Dashboard (or via `wrangler secret put`):
- `APP_ORIGIN`: canonical site origin (`https://khelghar-b8z.pages.dev`)
- `GEMINI_API_KEY`: Gemini API key for G Live voice WebSocket proxy (`/ws/g/live`) and fallback
- `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`: Google OAuth login (web + Android `gchautari://auth`)
- `TURN_KEY_ID` & `TURN_KEY_API_TOKEN`: Cloudflare TURN server credentials for WebRTC calls across mobile networks
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: Web Push notification keys
- `RESEND_API_KEY` & `EMAIL_FROM`: Email OTP delivery for forgot-password resets (`/api/auth/forgot-password`)
- `FCM_SERVICE_ACCOUNT_JSON`: Single-line Firebase Service Account JSON for Android FCM v1 push notifications (`calls_channel` / `messages_channel`)

## Health check
Open `/api/health`; expect `ok: true`, `d1: true`, `durableObjects: true`, and `r2: true`.
