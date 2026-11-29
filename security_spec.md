# Khelghar Cloudflare Security Specification

## 1. Identity and sessions
1. Email/password accounts are stored in D1; passwords are salted and hashed with PBKDF2-SHA-256. Plain passwords are never stored.
2. Session tokens are random, stored only as SHA-256 hashes in D1, and delivered in Secure, HttpOnly, SameSite=Lax cookies.
3. Every private API route requires a valid, unexpired session. Logout revokes the session.
4. Google OAuth must validate the state cookie, exchange the authorization code server-side, and accept only Google-verified email addresses.
5. API mutations reject cross-origin requests. WebSocket handshakes must be same-origin and authenticated.

## 2. Personal data and profiles
1. Email addresses are returned only to the authenticated account owner; public profile and leaderboard queries never select email.
2. User profile creation and edits are scoped to the current session UID.
3. Usernames and normalized usernames are unique in D1.
4. Public user discovery and leaderboard queries exclude incomplete profiles.

## 3. Friends and chat
1. A user can only create a friend request as themselves and cannot send one to themselves.
2. Only the recipient UID can accept or decline a friend request.
3. Only chat participants can read messages, send messages, or open the chat WebSocket.
4. Message sender UID is derived from the session, never trusted from the browser.
5. Chat messages are persisted in D1; live delivery uses authenticated Durable Objects WebSockets.

## 4. Multiplayer rooms
1. Room state is authoritative in a SQLite-backed Durable Object; D1 stores the durable room listing/checkpoint.
2. Only authenticated room players can read or mutate room state or connect to its WebSocket.
3. Room code joins are serialized inside the Durable Object and are allowed only while waiting and while seats remain.
4. Host UID, room ID/code, game type, capacity, visibility, host name, and creation time cannot be changed after creation.
5. Only the host can start a waiting room. Only the current turn player can submit a game move. Control requests and a waiting player leaving are separately validated.
6. Player identities cannot be edited by a room update. A player may remove only themselves from a waiting room.
7. Finished rooms are locked against further state changes. A room can be deleted only by one of its players.

## 5. Scores
1. Online score claims are accepted only for a finished Durable Object room and a player in that room.
2. Claimed game type and win/loss result must match the authoritative room result. Four-player Carrom uses team parity.
3. Score claim IDs are unique per room and UID, making online claims idempotent.
4. Local AI matches have no shared room record and are recorded as local score claims.

## 6. Storage and runtime
1. D1 stores accounts, profiles, friend requests, chat history, room listings/checkpoints, and score claims.
2. Durable Objects store live game state and deliver room/chat updates through WebSockets. Normal game animation frames are never written to D1.
3. No Firebase SDK, Firebase Auth, Firestore, Firebase rules, or Firebase configuration is used by the app.
4. Cloudflare free-plan quotas are finite; monitor Workers requests, Durable Objects requests/messages, and D1 rows read/written before public scale-up.
