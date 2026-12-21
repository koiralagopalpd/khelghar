import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const worker = read('worker/index.ts');
const roomWorker = read('worker/room.ts');
const serverTs = read('server.ts');
const service = read('src/lib/cloudflareService.ts');
const e2ee = read('src/lib/e2ee.ts');
const groupView = read('src/components/GroupRoomView.tsx');
const authModal = read('src/components/AuthProfileModal.tsx');
const wallpaperModal = read('src/components/WallpaperPickerModal.tsx');
const adminModal = read('src/components/AdminDashboardModal.tsx');
const socialDrawer = read('src/components/SocialDrawer.tsx');

const queueSync = service.slice(
  service.indexOf('export async function syncPendingPrivateChat'),
  service.indexOf('export function subscribeMyChats')
);
assert.match(queueSync, /Keep the server copy until decryption succeeds/);
assert.match(queueSync, /deliveryStatus:'failed'/);
assert.match(queueSync, /continue;[\s\S]*?await api\('\/private-chat\//);

const scheduled = service.slice(
  service.indexOf('export async function createScheduledMessage'),
  service.indexOf('export async function cancelScheduledMessage')
);
assert.match(scheduled, /encryptScheduledPayload/);
assert.doesNotMatch(scheduled, /return api\('\/scheduled-messages','POST',input\)/);

const scheduledApi = worker.slice(
  worker.indexOf('if(path==="/api/scheduled-messages")'),
  worker.indexOf('if(path.startsWith("/api/scheduled-messages/")')
);
assert.match(scheduledApi, /!validE2ee/);

const savedApi = worker.slice(
  worker.indexOf('if(path==="/api/saved-messages")'),
  worker.indexOf('if(path.startsWith("/api/saved-messages/")')
);
assert.match(savedApi, /e2ee_self_v1:/);
assert.match(savedApi, /!validSavedE2ee/);

const groupSend = groupView.slice(
  groupView.indexOf('const handleSendChat'),
  groupView.indexOf('const handleSendChat') + 4000
);
assert.match(groupSend, /if \(!isWebCryptoSupported\(\) \|\| !detail\?\.room\)/);
assert.match(groupSend, /const encrypted = true/);
assert.doesNotMatch(groupSend, /let encrypted = false/);

assert.match(worker, /Group Chat मा सुरक्षित E2EE सन्देश मात्र पठाउन मिल्छ/);
assert.match(worker, /Number\(parsed\.kv\)!==currentKeyVersion/);
assert.match(worker, /Private Chat मा सुरक्षित E2EE इन्क्रिप्सन अनिवार्य छ/);
assert.match(worker, /ALLOWED_CHAT_INVITE_TYPES/);
assert.match(worker, /!inviteGameType\|\|!ALLOWED_CHAT_INVITE_TYPES\.has\(inviteGameType\)/);
assert.match(worker, /ai_score_cooldown/);
assert.match(worker, /ai_score_daily:/);
assert.match(worker, /function safeDecodeUriComponent/);
assert.match(worker, /group_room_members WHERE group_id=\? AND uid<>\? ORDER BY joined_at ASC LIMIT 1/);

assert.match(e2ee, /envelopes\.length !== input\.members\.length/);
assert.match(worker, /seenTargets\.size!==validMemberSet\.size/);
// Identity ECDH private keys must be extractable so backup recovery never deadlocks
assert.doesNotMatch(e2ee, /name:\s*'ECDH'[\s\S]{0,80}false,\s*\['deriveBits'\]/);

// Durable Object and Node WS handlers must always pin server-verified senderUid
assert.match(roomWorker, /senderUid:\s*attachment\.uid/);
const doChatBlock = roomWorker.slice(roomWorker.indexOf('if (event.type === "room:chat")'), roomWorker.indexOf('async alarm()'));
assert.match(doChatBlock, /senderUid:\s*attachment\.uid/);
assert.doesNotMatch(doChatBlock, /\.\.\.event/);

assert.match(serverTs, /function safeDecodeUriComponent/);
assert.match(serverTs, /!inviteGameType \|\| !ALLOWED_CHAT_INVITE_TYPES\.has\(inviteGameType\)/);
assert.match(serverTs, /soloScoreCooldowns/);
assert.match(serverTs, /senderUid:\s*user\.uid/);

// Wallpaper style and URL rendering must pass through sanitizers across all modals
for (const [name, src] of [
  ['WallpaperPickerModal.tsx', wallpaperModal],
  ['AuthProfileModal.tsx', authModal],
  ['AdminDashboardModal.tsx', adminModal],
  ['SocialDrawer.tsx', socialDrawer],
  ['GroupRoomView.tsx', groupView],
]) {
  assert.match(src, /sanitizeWallpaperCss/, `${name} must use sanitizeWallpaperCss`);
  assert.match(src, /sanitizeWallpaperImageUrl/, `${name} must use sanitizeWallpaperImageUrl`);
}

const revoke = worker.slice(
  worker.indexOf('async function revokeUserWebSockets'),
  worker.indexOf('async function getRequestSessionHash')
);
assert.match(revoke, /SELECT id FROM game_rooms WHERE status IN/);
assert.doesNotMatch(revoke, /if\(!sessionHash\)/);

const cleanup = worker.slice(
  worker.indexOf('async function cleanupTemporaryData'),
  worker.indexOf('function computeChildRemaining')
);
assert.match(cleanup, /recipient_ack=1/);
const mediaCleanup = cleanup.slice(
  cleanup.indexOf('for(const row of expiredMedia'),
  cleanup.indexOf('// 2) Purge abandoned')
);
assert.match(mediaCleanup, /await env\.CHAT_MEDIA\.delete\(String\(row\.objectKey\)\);[\s\S]*?await db\.prepare\("DELETE FROM private_chat_objects/);
assert.doesNotMatch(mediaCleanup, /CHAT_MEDIA\.delete\([^\n]*\.catch/);
assert.match(mediaCleanup, /if\(!env\.CHAT_MEDIA\)continue/);

const turn = worker.slice(
  worker.indexOf('if(path==="/api/turn-credentials"'),
  worker.indexOf('if(path==="/api/e2ee/keys"')
);
assert.match(turn, /turn_credentials/);

// Game isolation & mandatory Rules/Settings dropdown enforcement for current & future games
const appTsx = read('src/App.tsx');
const gameCatalog = read('src/games/catalog.ts');
const gameStage = read('src/games/GameStage.tsx');
assert.match(appTsx, /from '\.\/games\/GameStage'/);
assert.doesNotMatch(appTsx, /components\/games\//, 'App.tsx must stay decoupled from individual game components');
for (const removedGame of ['changa_chet', 'dandi_biyo', 'gatti', 'rang_aakar']) {
  assert.doesNotMatch(gameCatalog, new RegExp(`['"]${removedGame}['"]`), `${removedGame} must remain removed`);
  assert.doesNotMatch(worker, new RegExp(`['"]${removedGame}['"]`), `${removedGame} must not exist in worker`);
  assert.doesNotMatch(serverTs, new RegExp(`['"]${removedGame}['"]`), `${removedGame} must not exist in server.ts`);
}
const stageImports = [...gameStage.matchAll(/\.\.\/components\/games\/([A-Za-z0-9_]+)/g)].map((m) => m[1]);
assert.ok(stageImports.length >= 14, 'GameStage must mount all active games');
for (const compName of stageImports) {
  const compSrc = read(`src/components/games/${compName}.tsx`);
  assert.match(compSrc, /GameTopMenu/, `${compName}.tsx must render GameTopMenu with rules and settings`);
}
assert.match(gameCatalog, /export const GAME_GUIDE_SPECS:\s*Record<GameType,\s*GameGuideSpec>/);

console.log('Security & engineering invariant checks passed.');

