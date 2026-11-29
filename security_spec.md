# Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity Integrity**: A user may only create/modify their own `users/{userId}` and `users/{userId}/private/info` documents where `userId == request.auth.uid`.
2. **PII Isolation**: Emails exist exclusively in `users/{userId}/private/info` and are strictly unreadable by any other user.
3. **Username Uniqueness**: `usernames/{usernameLower}` binds an exact lowercase username to `request.auth.uid` and cannot be overwritten by another user.
4. **Friend Request Integrity**: Only `fromUid == request.auth.uid` may send a `pending` friend request to an existing user (`toUid != fromUid`). Only `toUid` may transition status from `pending` to `accepted` or `declined`.
5. **Chat Membership**: Only participants listed in `chats/{chatId}.participants` may read or write chat metadata or messages; `allow list` on messages validates `request.auth.uid in resource.data.participants` without `get()`.
6. **Multiplayer Room Integrity**: Only authenticated players in `playerUids` (or a new player joining a `waiting` room with open seats) may mutate `rooms/{roomId}`. Once `status == 'finished'`, the room is locked against further updates.
7. **Idempotent Score Claims**: A user can claim points for a `finished` room at most once via `scoreClaims/{roomId}_{uid}` when `uid == request.auth.uid` and the room exists with `status == 'finished'` and `uid in room.playerUids`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write on `/users/u1` -> `PERMISSION_DENIED`
2. Shadow field injection (`isAdmin: true`) on `/users/u1` create -> `PERMISSION_DENIED`
3. Reading another user's PII `/users/u2/private/info` as `u1` -> `PERMISSION_DENIED`
4. Inflating `totalScore: 999999` directly on `/users/u1` create -> `PERMISSION_DENIED`
5. Spoofing `fromUid: 'u2'` when creating a friend request as `u1` -> `PERMISSION_DENIED`
6. Self-accepting a pending friend request as `fromUid` -> `PERMISSION_DENIED`
7. Reading or listing another pair's chat messages `/chats/u2_u3/messages` as `u1` -> `PERMISSION_DENIED`
8. Spoofing `senderUid: 'u2'` inside `/chats/u1_u2/messages` as `u1` -> `PERMISSION_DENIED`
9. Updating a `finished` game room `/rooms/ROOM1` to steal `winnerUid` -> `PERMISSION_DENIED`
10. Modifying `hostUid` or `gameType` on an existing `/rooms/ROOM1` -> `PERMISSION_DENIED`
11. Injecting oversized 2KB document ID or 50KB message string -> `PERMISSION_DENIED`
12. Claiming score on a `waiting` or `playing` room via `/scoreClaims/ROOM1_u1` -> `PERMISSION_DENIED`
