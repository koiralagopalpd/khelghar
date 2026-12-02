# Khelghar Cloudflare setup

The application uses Cloudflare Pages Functions, D1, and a separate Durable Objects Worker. Static files bypass the API function.

## Pages build
- Build command: `npm run build`
- Output directory: `dist`
- Branch: `main`

## D1
Database: `khelghar-db`; Pages production binding: `DB`.
Run migrations in order:
1. `migrations/0001_cloudflare_core.sql`
2. `migrations/0002_query_indexes.sql`
3. `migrations/0003_private_chat_objects.sql`

## Durable Objects
Deploy `wrangler-room.jsonc` using `npx wrangler deploy --config wrangler-room.jsonc`.
Pages production binding:
- `GAME_ROOMS` → class `GameRoomHub` in script `khelghar-room-hub`

Durable Objects remain dedicated to game rooms and realtime signaling. Private Chat media/payloads must not be stored in Durable Objects.

## R2 for Private Chat
Create an R2 bucket named `khelghar-private-chat`. In Pages → Settings → Bindings → Add → R2 bucket (production), bind:
- Variable name: `CHAT_MEDIA`
- R2 bucket: `khelghar-private-chat`

Private Chat payloads (text, photos, videos, voice and other files) are stored as R2 objects while awaiting local delivery. D1 stores only routing/acknowledgement metadata. Browser IndexedDB stores each participant's local copy. An R2 object is eligible for deletion only after both sender and recipient have acknowledged local storage. Offline recipients are not expired merely because 24 hours elapsed.

## Variables and secrets
- `APP_ORIGIN`: canonical site origin
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: optional Google sign-in

## Health check
Open `/api/health`; expect `ok: true`, `d1: true`, and `durableObjects: true`. R2 availability will be reported separately once the Private Chat delivery API is deployed.

No KV namespace, Firebase, or R2 binding is needed for game-room state. R2 is specifically for Private Chat payload delivery.
