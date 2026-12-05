# G CHAUTARI — Product Direction and Non-Negotiable Requirements

Last clarified by the product owner: 2026-12-05.

## 1. Product identity
G CHAUTARI is primarily a **calling and messaging app**, not a game app. Games are secondary activities embedded inside chat rooms. Do not design, prioritize, or describe the product as a game-first app.

## 2. Three communication spaces
1. **Private chat and call** — one-to-one messaging and voice/video calls.
2. **Group chat and call** — group messaging and group voice/video calling; group calling is a planned development area and must be designed as a first-class communication feature.
3. **G AI chat and call** — G is a conversational companion in the same chat-first model. Text interaction is chat; voice interaction is a call. Do not create a separate game/AI destination that breaks this model.

Games, music, and similar activities belong **inside these same private, group, and G conversation spaces**. They are not the app's primary navigation or identity.

## 3. Privacy and security — release blockers
- Private conversation content must never be readable by non-members, including through guessed IDs, public/waiting room state, direct API calls, WebSocket connections, cached state, or fallback database reads.
- Group conversation content must only be readable by authorized group members (and explicitly authorized invitees only for the minimum invitation/join flow). A public/waiting flag must never expose conversation history or private room state.
- Enforce authorization on the server for every read, write, download, websocket, and state transition. Hiding UI controls is not security.
- Verify email ownership before marking an email/password account verified or granting normal account access. Verification must use a secure, expiring, single-use token/link. Do not claim email verification is implemented until an actual email-delivery provider and end-to-end verification flow are configured and tested.
- Improve password storage and authentication abuse protection with a backward-compatible migration; do not lock out existing users by changing hash parameters without versioning/migration.
- Fix missed-call notification and call signaling lifecycle errors.
- Calling should be resilient across app screens and background states to the extent browser/PWA platform capabilities allow. Do not promise native-phone reliability when the OS suspends/kills the browser.

## 4. Unified message/file/voice delivery
Use one consistent message lifecycle and UI state model for text, files, photos, video, and voice notes.

For file delivery, expose distinct delivery states:
- **Not sent / retry** (red): upload to R2 failed or server did not confirm storage. Show a retry action; never imply delivery.
- **Stored on server (R2)** (neutral/white): R2 upload and metadata persistence confirmed; receiver has not yet saved it locally.
- **Received on recipient device/browser** (green): recipient downloaded and successfully saved the content in browser storage.
- Only delete the R2 object after the recipient's successful local-save acknowledgement and the sender's retention/ack policy is satisfied. Offline recipients must still be able to retrieve it later.
- If upload fails, keep sender's local file reference where possible, mark it failed, and offer automatic retry when safe plus explicit user retry. Do not show a successful state before server confirmation.
- Keep large binary payloads out of Durable Objects; store bytes in R2 and metadata/status in D1.

## 5. Game architecture
- Build one shared, server-authoritative game-room framework for every existing game and future games.
- The framework owns membership, invitation/acceptance, room lifecycle, turn ownership/timing, move validation hooks, state versioning, synchronization, reconnect/recovery, result finalization, and score submission.
- Each game supplies its own rules/board-state validator through a common interface; do not duplicate room transport/security/lifecycle logic in every game.
- Validate every move and result on the server. Clients must not be trusted to award wins or scores.
- Keep games as optional activities inside private/group/G chat rooms.

## 6. Engineering constraints
- Preserve working messaging, calling, accounts, UI behavior, and existing games unless a change is required to meet these requirements.
- Cloudflare-first architecture: Pages/Functions, D1, Durable Objects, R2, and existing configured TURN/VAPID infrastructure. Do not reintroduce Firebase.
- Make focused changes, inspect the real code before editing, run lint/build/migration checks, and verify deployment status separately from CI.
- Never claim 100% security/reliability based only on a successful build. Report automated checks and real-device tests separately.
