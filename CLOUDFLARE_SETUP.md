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

## G AI (free Cloudflare Workers AI)
In Cloudflare Dashboard → Workers & Pages → `khelghar` Pages project → Settings → Production → Bindings → Add → Workers AI, add:
- Variable name: `AI`
- Variable name: `AI` (exactly)
- Select your Workers AI resource

Then save and redeploy the Pages project. The binding is not active until a deployment after saving it.

G uses `@cf/google/gemma-4-26b-a4b-it` through this binding. No third-party API key is required. Cloudflare's Free plan includes 10,000 Neurons per day; usage stops when the free daily allocation is exhausted. The application also caps G at 40 requests per account profile per day and 200 requests across the app per UTC day to help protect the free allocation. These are app-level request caps, not a guarantee of exact neuron consumption.

G chat text and approved profile/family context are sent to Cloudflare Workers AI for inference. Cloudflare states that Workers AI customer content is not used to train models and is not retained after standard stateless inference, except where the app stores conversation history in its own D1 database. G chat history is stored in D1 per adult profile or child family-member record.
