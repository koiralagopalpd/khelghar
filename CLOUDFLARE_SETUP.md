# Cloudflare setup for Khelghar

The application code is prepared for Cloudflare Pages Functions, D1, and a separate SQLite-backed Durable Objects Worker. The Pages site can continue deploying automatically from `main`.

## 1. Pages build settings

Keep the existing Pages project connected to this repository and the `main` branch.

- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: repository root

The `functions/[[path]].ts` handler serves only the API and WebSocket routes listed in `public/_routes.json`. Static files bypass the backend function.

## 2. Create the D1 database

Create a D1 database named `khelghar-db`.

Open its SQL Console and run these files in order:

1. `migrations/0001_cloudflare_core.sql`
2. `migrations/0002_query_indexes.sql`

In the Pages project's Dashboard, open **Settings → Bindings → Add → D1 database** (production environment), then add:

- Binding name: `DB`
- Resource: the `khelghar-db` database

## 3. Deploy the room Durable Objects Worker

Create a separate Worker Build connected to this same GitHub repository.

- Worker name: `khelghar-room-hub`
- Production branch: `main`
- Wrangler configuration: `wrangler-room.jsonc`
- Build/deploy command: `npx wrangler deploy --config wrangler-room.jsonc`

This Worker exports the `GameRoomHub` SQLite-backed Durable Object class. Its public fetch endpoint intentionally returns 404; the class is used through the Pages binding.

After the Worker has deployed, open the Pages project's **Settings → Bindings → Add → Durable Object** (production environment), then add this binding:

- Binding name: `GAME_ROOMS`
- Durable Object class: `GameRoomHub`
- Script name: `khelghar-room-hub`

## 4. Variables and secrets for Pages Functions

Under the Pages project's **Settings → Variables and Secrets**, add these to the production environment:

| Name | Type | Required |
| --- | --- | --- |
| `APP_ORIGIN` | Variable | Recommended; set to the canonical public site origin |
| `GOOGLE_CLIENT_ID` | Secret or variable | Only for Google sign-in |
| `GOOGLE_CLIENT_SECRET` | Secret | Only for Google sign-in |

Email/password sign-in does not require Google OAuth credentials.

If Google sign-in is enabled, add this exact authorized redirect URI in the Google OAuth client:

`https://YOUR_PUBLIC_DOMAIN/api/auth/google/callback`

Use the same public origin for `APP_ORIGIN`. Do not add a trailing path to the origin.

## 5. Final deployment order

1. Deploy the Durable Objects Worker.
2. Create the D1 database and run both migrations.
3. Add the `DB` and `GAME_ROOMS` Pages bindings.
4. Add the optional Google OAuth values and `APP_ORIGIN`.
5. Trigger/retry the Pages production deployment from `main`.
6. Open `/api/health`; it should return `ok: true`, `d1: true`, and `durableObjects: true`. If either binding is missing, the endpoint reports which one is unavailable.

No Firebase project, Firebase SDK, Firestore rules, KV namespace, or R2 bucket is required by the current application backend.

## Free-plan capacity note

This architecture avoids database writes for every Carrom animation frame or ordinary turn update: live room state and chat delivery use Durable Objects WebSockets, while D1 stores account/social/chat history and room checkpoints. Current Free-plan allowances include 100,000 Workers requests/day, 100,000 Durable Objects requests/day (including WebSocket messages), 5 million D1 rows read/day, 100,000 D1 rows written/day, and 5 GB of SQLite-backed Durable Objects storage per account. These are shared account quotas, not dedicated allowances for this app. Monitor actual usage during real multiplayer testing; do not treat the free plan as unlimited.
