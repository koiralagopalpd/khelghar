import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, ThinkingLevel } from '@google/genai';

let cachedTtsAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;
let cachedKey = '';

function getTtsAi(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY || '';
  if (!key) return null;
  if (!cachedTtsAi || cachedKey !== key) {
    cachedKey = key;
    cachedTtsAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedTtsAi;
}

function getLiveAi(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY || '';
  if (!key) return null;
  if (!cachedLiveAi || cachedKey !== key) {
    cachedKey = key;
    cachedLiveAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedLiveAi;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface StoredUser {
  uid: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  username: string | null;
  usernameLower: string | null;
  displayName: string;
  avatarColor: string;
  totalScore: number;
  wins: number;
  losses: number;
  gamesPlayed: number;
  ludoWins: number;
  kaudiWins: number;
  baghChalWins: number;
  carromWins: number;
  isPublicProfile: boolean;
  emailVerified: boolean;
  avatarUrl?: string;
  dateOfBirth?: string | null;
  termsVersion?: string | null;
  termsAcceptedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

interface StoredFriendRequest {
  id: string;
  fromUid: string;
  toUid: string;
  fromUsername: string;
  fromDisplayName: string;
  toUsername: string;
  toDisplayName: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  updatedAt: number;
}

interface StoredChat {
  id: string;
  uid_a: string;
  uid_b: string;
  lastMessage: string;
  lastSenderUid: string;
  lastMessageAt: number;
  createdAt: number;
  updatedAt: number;
}

interface StoredChatMessage {
  id: string;
  chatId: string;
  senderUid: string;
  senderName: string;
  uid_a: string;
  uid_b: string;
  text: string;
  inviteRoomId: string;
  inviteGameType: string;
  createdAt: number;
}

interface StoredPrivateObject {
  id: string;
  chatId: string;
  senderUid: string;
  recipientUid: string;
  contentType: string;
  fileName: string;
  byteSize: number;
  createdAt: number;
  senderAck: number;
  recipientAck: number;
  replyTo?: { id: string; text: string; senderName: string };
  buffer: Buffer;
}

// In-memory store replacing Cloudflare D1, Durable Objects, and R2
const users = new Map<string, StoredUser>();
const usersByEmail = new Map<string, string>();
const usersByUsername = new Map<string, string>();
const sessions = new Map<string, { uid: string; expiresAt: number }>();
const wsTickets = new Map<string, { uid: string; expiresAt: number }>();
const friendRequests = new Map<string, StoredFriendRequest>();
const chats = new Map<string, StoredChat>();
const chatMessages = new Map<string, StoredChatMessage[]>();
const chatHides = new Map<string, number>();
const privateChatObjects = new Map<string, StoredPrivateObject>();
const gameRooms = new Map<string, Record<string, any>>();
const scoreClaims = new Set<string>();
const soloScoreCooldowns = new Map<string, number>();
const soloScoreDaily = new Map<string, number>();
const ALLOWED_CHAT_INVITE_TYPES = new Set(["pasa_ludo","snake_ladder","bagh_chal","carrom","tayal_chal","call_break","quiz","changa_chet","dandi_biyo","gatti","twenty_nine","checkers","akshar_khel","hisab_daud","nepal_khoj","CHALLENGE","REJECT","TIMEOUT","PLAYED","PAUSE","DISMISS","REOPEN","REOPEN_REQ","REOPEN_REJECT","REOPEN_TIMEOUT","CANCEL_EXIT","EXIT_REQ","INGAME","CALL_LOG"]);
const callInbox = new Map<string, any[]>();
const callInboxSockets = new Map<string, Set<WebSocket>>();
const callPresence = new Map<string, number>();
const pushSubscriptions = new Map<string, { endpoint: string; uid: string; p256dh: string; auth: string; createdAt: number }>();
const notificationsStore = new Map<string, any[]>();
const gAiProfiles = new Map<string, any>();
const gAiMessages = new Map<string, any[]>();
const gAiMemories = new Map<string, string[]>();
const musicStates = new Map<string, any>();
const avatarMedia = new Map<string, { contentType: string; buffer: Buffer }>();
const userStatuses = new Map<string, { id: string; uid: string; kind: 'text' | 'image'; text: string; bgCss: string; contentType: string; buffer?: Buffer; createdAt: number; expiresAt: number; viewers: Map<string, number> }>();
const ALLOWED_STATUS_BGS_LOCAL = new Set([
  'linear-gradient(135deg,#064E3B 0%,#0F766E 52%,#115E59 100%)',
  'linear-gradient(135deg,#7C2D12 0%,#B45309 55%,#D97706 100%)',
  'linear-gradient(135deg,#1E1B4B 0%,#4338CA 55%,#6D28D9 100%)',
  'linear-gradient(135deg,#881337 0%,#BE123C 55%,#E11D48 100%)',
  'linear-gradient(135deg,#0F172A 0%,#1E293B 55%,#334155 100%)',
  'linear-gradient(135deg,#14532D 0%,#15803D 55%,#CA8A04 100%)',
]);
const passwordResets = new Map<string, { id: string; uid: string; email: string; codeHash: string; expiresAt: number; usedAt: number | null }>();
const userBlocks = new Map<string, Set<string>>();
const userReports: Array<{ id: string; reporterUid: string; targetUid: string; reason: string; details: string; createdAt: number }> = [];
const chatReads = new Map<string, number>();
const fcmTokens = new Map<string, { token: string; uid: string; platform: string; updatedAt: number }>();
const nativeOauthCodes = new Map<string, { uid: string; expiresAt: number; used: boolean }>();
const LEGAL_VERSION = '2026-12-05';

function safeDecodeUriComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function getNepalDateKey(nowMs: number): string {
  const npt = new Date(nowMs + 20700000);
  return `${npt.getUTCFullYear()}-${String(npt.getUTCMonth() + 1).padStart(2, '0')}-${String(npt.getUTCDate()).padStart(2, '0')}`;
}

function isBlockedBetweenLocal(uidA: string, uidB: string): boolean {
  return Boolean(userBlocks.get(uidA)?.has(uidB) || userBlocks.get(uidB)?.has(uidA));
}

const roomSockets = new Map<string, Set<WebSocket>>();
const chatSockets = new Map<string, Set<WebSocket>>();

function addNotificationLocal(uid: string, input: { type: string; title: string; body: string; actorUid?: string; actorName?: string; targetId?: string; actionData?: unknown; dedupeKey: string }) {
  const list = notificationsStore.get(uid) || [];
  if (list.some((n) => n.dedupeKey === input.dedupeKey)) return;
  list.unshift({
    id: crypto.randomUUID(),
    type: input.type,
    title: input.title.slice(0, 100),
    body: input.body.slice(0, 240),
    actorUid: input.actorUid || null,
    actorName: input.actorName || null,
    targetId: input.targetId || null,
    actionData: input.actionData || {},
    dedupeKey: input.dedupeKey,
    createdAt: Date.now(),
    readAt: null,
    actedAt: null,
  });
  notificationsStore.set(uid, list.slice(0, 100));
}

function parseCookies(req: http.IncomingMessage): Record<string, string> {
  const raw = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = v;
  }
  return out;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function derivePassword(password: string, salt: Buffer): string {
  return crypto.pbkdf2Sync(password, salt, 20000, 32, 'sha256').toString('base64');
}

function isHttpsReq(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function formatSessionCookie(value: string, maxAge: number, secure: boolean): string {
  return `khel_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function toPublicProfile(u: StoredUser) {
  return {
    uid: u.uid,
    username: u.username,
    usernameLower: u.usernameLower,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    avatarUrl: u.avatarUrl || '',
    lastSeenAt: u.updatedAt,
    totalScore: u.totalScore,
    wins: u.wins,
    losses: u.losses,
    gamesPlayed: u.gamesPlayed,
    ludoWins: u.ludoWins,
    kaudiWins: u.kaudiWins,
    baghChalWins: u.baghChalWins,
    carromWins: u.carromWins,
    isPublicProfile: u.isPublicProfile,
    emailVerified: u.emailVerified,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function toAuthUser(u: StoredUser) {
  return {
    ...toPublicProfile(u),
    email: u.email,
    dateOfBirth: u.dateOfBirth || null,
    termsVersion: u.termsVersion || null,
    termsAcceptedAt: u.termsAcceptedAt || null,
  };
}

function createSession(uid: string): string {
  const token = crypto.randomBytes(32).toString('base64');
  sessions.set(sha256(token), { uid, expiresAt: Date.now() + 2_592_000_000 });
  return token;
}

function getTokenFromRequest(req: http.IncomingMessage): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) return match[1].trim();
  }
  const cookies = parseCookies(req);
  return cookies.khel_session || '';
}

function getUserFromRequest(req: http.IncomingMessage): StoredUser | null {
  const token = getTokenFromRequest(req);
  if (!token) return null;
  const sess = sessions.get(sha256(token));
  if (!sess || sess.expiresAt <= Date.now()) {
    if (sess) sessions.delete(sha256(token));
    return null;
  }
  return users.get(sess.uid) || null;
}

function broadcastToRoom(roomId: string, payload: unknown, exclude?: WebSocket) {
  const peers = roomSockets.get(roomId);
  if (!peers) return;
  const packet = JSON.stringify({ ...(payload as object), serverAt: Date.now() });
  for (const peer of peers) {
    if (peer !== exclude && peer.readyState === WebSocket.OPEN) {
      try { peer.send(packet); } catch {}
    }
  }
}

function broadcastToChat(chatId: string, payload: unknown, exclude?: WebSocket) {
  const peers = chatSockets.get(chatId);
  if (!peers) return;
  const packet = JSON.stringify({ ...(payload as object), serverAt: Date.now() });
  for (const peer of peers) {
    if (peer !== exclude && peer.readyState === WebSocket.OPEN) {
      try { peer.send(packet); } catch {}
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw body parser for private-chat & profile avatar uploads before express.json()
  app.post('/api/profile/avatar', express.raw({ type: '*/*', limit: '2mb' }), (req: Request, res: Response) => {
    const user = getUserFromRequest(req);
    if (!user) return res.status(401).json({ error: 'लगइन आवश्यक छ।' });
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) {
      return res.status(400).json({ error: 'PNG, JPG वा WebP फोटो मात्र राख्नुहोस्।' });
    }
    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''), 'utf8');
    if (!bodyBuf.length || bodyBuf.length > 1.5 * 1024 * 1024) {
      return res.status(413).json({ error: 'फोटो १.५ MB भन्दा सानो हुनुपर्छ।' });
    }
    avatarMedia.set(user.uid, { contentType, buffer: bodyBuf });
    const now = Date.now();
    user.avatarUrl = `/api/avatar/${encodeURIComponent(user.uid)}?v=${now}`;
    user.updatedAt = now;
    return res.json({ ok: true, avatarUrl: user.avatarUrl });
  });

  app.post('/api/statuses/image', express.raw({ type: '*/*', limit: '4mb' }), (req: Request, res: Response) => {
    const user = getUserFromRequest(req);
    if (!user) return res.status(401).json({ error: 'लगइन आवश्यक छ।' });
    const now = Date.now();
    const myActive = Array.from(userStatuses.values()).filter((s) => s.uid === user.uid && s.expiresAt > now);
    if (myActive.length >= 10) {
      return res.status(409).json({ error: '२४ घण्टाभित्र अधिकतम १० वटा स्टेटस मात्र राख्न मिल्छ।' });
    }
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(contentType)) {
      return res.status(400).json({ error: 'JPG, PNG वा WebP फोटो मात्र स्टेटसमा राख्न मिल्छ।' });
    }
    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''), 'utf8');
    if (!bodyBuf.length || bodyBuf.length > 4 * 1024 * 1024) {
      return res.status(413).json({ error: 'फोटो अधिकतम ४ MB मात्र हुनुपर्छ।' });
    }
    const rawCaption = safeDecodeUriComponent(String(req.headers['x-status-caption'] || '')) || '';
    const caption = rawCaption.trim().slice(0, 160);
    const id = 'st_' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    const expiresAt = now + 24 * 60 * 60 * 1000;
    userStatuses.set(id, { id, uid: user.uid, kind: 'image', text: caption, bgCss: '', contentType, buffer: bodyBuf, createdAt: now, expiresAt, viewers: new Map() });
    return res.json({ ok: true, item: { id, uid: user.uid, kind: 'image', text: caption, bgCss: '', mediaUrl: `/api/status-media/${encodeURIComponent(id)}`, createdAt: now, expiresAt, viewCount: 0, viewedByMe: true, viewers: [] } });
  });

  app.post('/api/private-chat', express.raw({ type: '*/*', limit: '50mb' }), (req: Request, res: Response) => {
    const user = getUserFromRequest(req);
    if (!user) return res.status(401).json({ error: 'लगइन आवश्यक छ।' });

    const chatId = String(req.headers['x-chat-id'] || '');
    const recipientUid = String(req.headers['x-recipient-uid'] || '');
    const contentType = String(req.headers['content-type'] || 'application/octet-stream').slice(0, 160);
    let fileName = '';
    try {
      fileName = decodeURIComponent(String(req.headers['x-file-name'] || '')).slice(0, 180);
    } catch {
      fileName = String(req.headers['x-file-name'] || '').slice(0, 180);
    }
    const replyToId = String(req.headers['x-reply-to-id'] || '').slice(0, 64);
    let replyToText = '';
    let replyToSender = '';
    try { replyToText = decodeURIComponent(String(req.headers['x-reply-to-text'] || '')).slice(0, 140); } catch {}
    try { replyToSender = decodeURIComponent(String(req.headers['x-reply-to-sender'] || '')).slice(0, 60); } catch {}
    const replyTo = replyToId ? { id: replyToId, text: replyToText, senderName: replyToSender } : undefined;

    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid) || ![chat.uid_a, chat.uid_b].includes(recipientUid) || recipientUid === user.uid) {
      return res.status(403).json({ error: 'Invalid private chat participants' });
    }
    if (isBlockedBetweenLocal(user.uid, recipientUid)) {
      return res.status(403).json({ error: 'यो प्रयोगकर्तासँग सन्देश पठाउन मिल्दैन।' });
    }

    const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''), 'utf8');
    if (bodyBuf.length > 50 * 1024 * 1024) {
      return res.status(413).json({ error: 'फाइलको अधिकतम आकार ५० MB हो।' });
    }

    const id = String(req.headers['x-message-id'] || crypto.randomUUID());
    if (!/^[a-f0-9-]{36}$/i.test(id)) {
      return res.status(400).json({ error: 'Invalid message id' });
    }

    let preview = '';
    try {
      preview = decodeURIComponent(String(req.headers['x-preview-text'] || '')).trim();
    } catch {
      preview = '';
    }
    const isText = contentType.toLowerCase().startsWith('text/plain') && !fileName;
    const isVoice = contentType.toLowerCase().startsWith('audio/');
    if (!preview) {
      preview = isText
        ? (bodyBuf.toString('utf8').trim().slice(0, 120) || 'सन्देश')
        : isVoice
          ? '🎤 Voice message'
          : '📎 ' + (fileName || 'फाइल');
    }
    preview = preview.slice(0, 120);

    const now = Date.now();
    privateChatObjects.set(id, {
      id,
      chatId,
      senderUid: user.uid,
      recipientUid,
      contentType,
      fileName,
      byteSize: bodyBuf.length,
      createdAt: now,
      senderAck: 1,
      recipientAck: 0,
      ...(replyTo ? { replyTo } : {}),
      buffer: bodyBuf,
    });
    chat.lastMessage = preview;
    chat.lastSenderUid = user.uid;
    chat.lastMessageAt = now;
    chat.updatedAt = now;
    const senderName = String(user.displayName || user.username || 'साथी').slice(0, 40);
    addNotificationLocal(recipientUid, {
      type: 'message',
      title: isVoice ? 'Voice message' : isText ? 'नयाँ सन्देश' : 'फाइल प्राप्त भयो',
      body: `${senderName} · ${preview}`,
      actorUid: user.uid,
      actorName: senderName,
      targetId: chatId,
      actionData: { chatId, messageId: id, payloadKind: isVoice ? 'voice' : isText ? 'text' : 'file', fileName: fileName || '' },
      dedupeKey: 'message:' + id,
    });
    const message = {
      id,
      chatId,
      senderUid: user.uid,
      senderName,
      participants: [chat.uid_a, chat.uid_b],
      text: preview,
      inviteRoomId: '',
      inviteGameType: '',
      createdAt: now,
      payloadKind: isVoice ? 'voice' : isText ? 'text' : 'file',
      fileName: fileName || undefined,
      contentType,
      ...(replyTo ? { replyTo } : {}),
    };
    broadcastToChat(chatId, { type: 'chat:message', message });
    return res.json({ ok: true, id, createdAt: now });
  });

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'khelghar-node', storage: 'in-memory', time: Date.now() });
  });

  const weatherMemCache = new Map<string, { expiresAt: number; payload: unknown }>();

  app.get('/api/weather/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (q.length < 2) return res.json({ results: [] });
    try {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=en&format=json`;
      const geoRes = await fetch(geoUrl, { headers: { accept: 'application/json' } });
      if (!geoRes.ok) return res.json({ results: [] });
      const geoData = (await geoRes.json()) as { results?: Array<Record<string, unknown>> };
      const results = (Array.isArray(geoData?.results) ? geoData.results : [])
        .map((item) => ({
          name: String(item?.name || '').slice(0, 80),
          admin1: String(item?.admin1 || '').slice(0, 80),
          country: String(item?.country || '').slice(0, 80),
          lat: Number(item?.latitude || 0),
          lon: Number(item?.longitude || 0),
        }))
        .filter((r) => r.name && Number.isFinite(r.lat) && Number.isFinite(r.lon));
      return res.json({ results });
    } catch {
      return res.json({ results: [] });
    }
  });

  app.get('/api/weather', async (req, res) => {
    const rawLat = req.query.lat;
    const rawLon = req.query.lon;
    const explicitLat = rawLat !== undefined ? Number(rawLat) : NaN;
    const explicitLon = rawLon !== undefined ? Number(rawLon) : NaN;
    const hasExplicit =
      Number.isFinite(explicitLat) &&
      Number.isFinite(explicitLon) &&
      explicitLat >= -90 &&
      explicitLat <= 90 &&
      explicitLon >= -180 &&
      explicitLon <= 180;
    const lat = hasExplicit ? explicitLat : 27.7172;
    const lon = hasExplicit ? explicitLon : 85.324;
    const reqSource = String(req.query.source || '');
    const source: 'nearest' | 'gps' | 'search' =
      reqSource === 'gps' ? 'gps' : reqSource === 'search' ? 'search' : 'nearest';
    let locationName = String(req.query.city || '').trim().slice(0, 80);
    let regionName = String(req.query.region || '').trim().slice(0, 80);
    if (!locationName && !hasExplicit) {
      locationName = 'काठमाडौं';
      regionName = 'नेपाल';
    }
    const cacheKey = `${lat.toFixed(2)}:${lon.toFixed(2)}:${locationName}`;
    const hit = weatherMemCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return res.json(hit.payload);
    }
    if (!locationName && hasExplicit) {
      try {
        const revRes = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&zoom=12&accept-language=ne,en`,
          { headers: { 'User-Agent': 'GChautariApp/1.0 (+https://khelghar-b8z.pages.dev)' } }
        );
        if (revRes.ok) {
          const rev = (await revRes.json()) as { address?: Record<string, string>; name?: string };
          const addr = rev?.address || {};
          locationName = String(
            addr.municipality || addr.city || addr.town || addr.village || addr.suburb || addr.county || rev?.name || 'तपाईंको क्षेत्र'
          ).slice(0, 80);
          regionName = String(addr.state || addr.country || '').slice(0, 80);
        }
      } catch {}
      if (!locationName) locationName = 'तपाईंको क्षेत्र';
    }
    const mapWmo = (code: number, isDay: boolean) => {
      if (code === 0) return { conditionNe: isDay ? 'सफा आकाश' : 'सफा रात', iconKind: isDay ? 'clear-day' : 'clear-night' };
      if (code === 1 || code === 2) return { conditionNe: 'हल्का बदली', iconKind: 'partly-cloudy' };
      if (code === 3) return { conditionNe: 'बादल लागेको', iconKind: 'cloudy' };
      if (code === 45 || code === 48) return { conditionNe: 'कुहिरो', iconKind: 'fog' };
      if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { conditionNe: code >= 63 ? 'भारी वर्षा' : 'हल्का वर्षा', iconKind: 'rain' };
      if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { conditionNe: 'हिमपात', iconKind: 'snow' };
      if (code >= 95) return { conditionNe: 'मेघ गर्जनसहित वर्षा', iconKind: 'storm' };
      return { conditionNe: 'सामान्य मौसम', iconKind: 'partly-cloudy' };
    };
    try {
      const mRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability&forecast_hours=12&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&forecast_days=5&timezone=auto`,
        { headers: { accept: 'application/json' } }
      );
      if (!mRes.ok) return res.status(502).json({ error: 'मौसम सर्भरबाट जानकारी आएन।' });
      const m = (await mRes.json()) as any;
      const cur = m?.current || {};
      const isDay = Number(cur.is_day ?? 1) === 1;
      const curCode = Number(cur.weather_code ?? 0);
      const curMeta = mapWmo(curCode, isDay);
      const hourlyTimes: string[] = Array.isArray(m?.hourly?.time) ? m.hourly.time : [];
      const hourlyTemps: number[] = Array.isArray(m?.hourly?.temperature_2m) ? m.hourly.temperature_2m : [];
      const hourlyCodes: number[] = Array.isArray(m?.hourly?.weather_code) ? m.hourly.weather_code : [];
      const hourlyProbs: number[] = Array.isArray(m?.hourly?.precipitation_probability) ? m.hourly.precipitation_probability : [];
      const hourly = hourlyTimes.slice(0, 12).map((t, idx) => {
        const hc = Number(hourlyCodes[idx] ?? 0);
        const hm = mapWmo(hc, true);
        return { timeIso: String(t), tempC: Math.round(Number(hourlyTemps[idx] ?? 0)), precipProb: Math.round(Number(hourlyProbs[idx] ?? 0)), weatherCode: hc, conditionNe: hm.conditionNe, iconKind: hm.iconKind };
      });
      const dailyTimes: string[] = Array.isArray(m?.daily?.time) ? m.daily.time : [];
      const dailyMax: number[] = Array.isArray(m?.daily?.temperature_2m_max) ? m.daily.temperature_2m_max : [];
      const dailyMin: number[] = Array.isArray(m?.daily?.temperature_2m_min) ? m.daily.temperature_2m_min : [];
      const dailyCodes: number[] = Array.isArray(m?.daily?.weather_code) ? m.daily.weather_code : [];
      const dailyProbs: number[] = Array.isArray(m?.daily?.precipitation_probability_max) ? m.daily.precipitation_probability_max : [];
      const sunrises: string[] = Array.isArray(m?.daily?.sunrise) ? m.daily.sunrise : [];
      const sunsets: string[] = Array.isArray(m?.daily?.sunset) ? m.daily.sunset : [];
      const daily = dailyTimes.slice(0, 5).map((d, idx) => {
        const dc = Number(dailyCodes[idx] ?? 0);
        const dm = mapWmo(dc, true);
        return { dateIso: String(d), tempMaxC: Math.round(Number(dailyMax[idx] ?? 0)), tempMinC: Math.round(Number(dailyMin[idx] ?? 0)), precipProbMax: Math.round(Number(dailyProbs[idx] ?? 0)), weatherCode: dc, conditionNe: dm.conditionNe, iconKind: dm.iconKind, sunrise: String(sunrises[idx] || ''), sunset: String(sunsets[idx] || '') };
      });
      const payload = {
        locationName: locationName || 'काठमाडौं',
        regionName,
        source,
        lat,
        lon,
        timezone: String(m?.timezone || 'Asia/Kathmandu'),
        updatedAt: Date.now(),
        current: {
          tempC: Math.round(Number(cur.temperature_2m ?? 0)),
          feelsLikeC: Math.round(Number(cur.apparent_temperature ?? cur.temperature_2m ?? 0)),
          humidity: Math.round(Number(cur.relative_humidity_2m ?? 0)),
          windKmh: Math.round(Number(cur.wind_speed_10m ?? 0)),
          weatherCode: curCode,
          isDay,
          conditionNe: curMeta.conditionNe,
          iconKind: curMeta.iconKind,
        },
        hourly,
        daily,
      };
      weatherMemCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, payload });
      return res.json(payload);
    } catch {
      return res.status(502).json({ error: 'मौसम जानकारी ल्याउन सकिएन।' });
    }
  });

  app.get('/api/avatar/:uid', (req, res) => {
    const uid = safeDecodeUriComponent(req.params.uid);
    if (!uid) return res.status(400).send('Invalid uid');
    const item = avatarMedia.get(uid);
    if (!item) return res.status(404).send('Not found');
    res.setHeader('content-type', item.contentType);
    res.setHeader('cache-control', 'public, max-age=3600');
    return res.send(item.buffer);
  });

  // Google OAuth routes (works when GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET are configured)
  app.get('/api/auth/google/start', (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return res.status(503).send(`<!doctype html><html lang="ne"><head><meta charset="utf-8"><title>Google Sign-In</title><style>body{background:#120E0B;color:#F5EFE6;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}div{max-width:420px;background:#1E1712;border:1px solid rgba(245,158,11,.35);border-radius:16px;padding:24px;text-align:center}a{display:inline-block;margin-top:16px;padding:10px 18px;background:#D97706;color:#fff;text-decoration:none;border-radius:10px;font-weight:600}</style></head><body><div><h2>Google Sign-In सेटअप गरिएको छैन</h2><p>कृपया Email र Password ट्याब प्रयोग गरेर खाता खोल्नुहोस् वा लगइन गर्नुहोस्।</p><a href="/">फिर्ता जानुहोस्</a></div></body></html>`);
    }
    const state = crypto.randomBytes(24).toString('base64url');
    const origin = process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`;
    const redirect = new URL('/api/auth/google/callback', origin).toString();
    const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    target.searchParams.set('client_id', clientId);
    target.searchParams.set('redirect_uri', redirect);
    target.searchParams.set('response_type', 'code');
    target.searchParams.set('scope', 'openid email profile');
    target.searchParams.set('state', state);
    target.searchParams.set('prompt', 'select_account');
    res.setHeader('set-cookie', `khel_oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/api/auth/google; Max-Age=600${isHttpsReq(req) ? '; Secure' : ''}`);
    return res.redirect(302, target.toString());
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const cookies = parseCookies(req);
    const state = cookies.khel_oauth_state;
    if (!state || state !== String(req.query.state || '')) {
      return res.status(400).send('OAuth state invalid');
    }
    const code = String(req.query.code || '');
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!code || !clientId || !clientSecret) {
      return res.status(503).send('Google OAuth configuration missing');
    }
    const origin = process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`;
    const redirect = new URL('/api/auth/google/callback', origin).toString();
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code' }),
    });
    const tokens = (await tokenRes.json().catch(() => ({}))) as any;
    if (!tokenRes.ok || !tokens.access_token) {
      return res.status(401).send('Google sign-in failed');
    }
    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    });
    const info = (await infoRes.json().catch(() => ({}))) as any;
    if (!infoRes.ok || !info.email || info.email_verified !== true) {
      return res.status(401).send('Google email is not verified');
    }
    const email = String(info.email).toLowerCase();
    let uid = usersByEmail.get(email);
    const now = Date.now();
    if (!uid) {
      uid = crypto.randomUUID();
      users.set(uid, {
        uid,
        email,
        passwordHash: '',
        passwordSalt: '',
        username: null,
        usernameLower: null,
        displayName: String(info.name || '').slice(0, 40),
        avatarColor: '#D97706',
        totalScore: 0,
        wins: 0,
        losses: 0,
        gamesPlayed: 0,
        ludoWins: 0,
        kaudiWins: 0,
        baghChalWins: 0,
        carromWins: 0,
        isPublicProfile: true,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
      usersByEmail.set(email, uid);
    } else {
      const existing = users.get(uid);
      if (existing) {
        existing.emailVerified = true;
        if (!existing.displayName) existing.displayName = String(info.name || '').slice(0, 40);
        existing.updatedAt = now;
      }
    }
    const token = createSession(uid);
    res.setHeader('set-cookie', formatSessionCookie(token, 2_592_000, isHttpsReq(req)));
    res.setHeader('cache-control', 'no-store');
    return res.redirect(302, origin);
  });

  app.post('/api/auth/register', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const dob = String(req.body?.dateOfBirth || '');
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 180 || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'सही Email र ८ देखि १२८ अक्षरसम्मको Password राख्नुहोस्।' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
      return res.status(403).json({ error: 'खाता खोल्न १८ वर्ष वा माथिको जन्ममिति आवश्यक छ।' });
    }
    if (req.body?.acceptTerms !== true || req.body?.acceptPrivacy !== true) {
      return res.status(400).json({ error: 'Terms & Conditions र Privacy Policy स्वीकार गर्नु अनिवार्य छ।' });
    }
    if (usersByEmail.has(email)) {
      return res.status(409).json({ error: 'यो Email पहिले नै दर्ता छ। Sign In छान्नुहोस्।' });
    }
    const uid = crypto.randomUUID();
    const salt = crypto.randomBytes(16);
    const hash = derivePassword(password, salt);
    const now = Date.now();
    const newUser: StoredUser = {
      uid,
      email,
      passwordHash: hash,
      passwordSalt: salt.toString('base64'),
      username: null,
      usernameLower: null,
      displayName: '',
      avatarColor: '#D97706',
      totalScore: 0,
      wins: 0,
      losses: 0,
      gamesPlayed: 0,
      ludoWins: 0,
      kaudiWins: 0,
      baghChalWins: 0,
      carromWins: 0,
      isPublicProfile: true,
      emailVerified: true,
      dateOfBirth: dob,
      termsVersion: LEGAL_VERSION,
      termsAcceptedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    users.set(uid, newUser);
    usersByEmail.set(email, uid);
    const token = createSession(uid);
    res.setHeader('set-cookie', formatSessionCookie(token, 2_592_000, isHttpsReq(req)));
    const isNativeReq = req.headers['x-client-platform'] === 'capacitor-android';
    return res.json({ user: toAuthUser(newUser), ...(isNativeReq ? { token } : {}) });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const uid = usersByEmail.get(email);
    const u = uid ? users.get(uid) : undefined;
    if (!u || !u.passwordHash) {
      return res.status(401).json({ error: 'Email वा Password मिलेन।' });
    }
    const salt = Buffer.from(u.passwordSalt, 'base64');
    if (derivePassword(password, salt) !== u.passwordHash) {
      return res.status(401).json({ error: 'Email वा Password मिलेन।' });
    }
    const token = createSession(u.uid);
    res.setHeader('set-cookie', formatSessionCookie(token, 2_592_000, isHttpsReq(req)));
    const isNativeReq = req.headers['x-client-platform'] === 'capacitor-android';
    return res.json({ user: toAuthUser(u), ...(isNativeReq ? { token } : {}) });
  });

  app.get('/api/auth/session', (req, res) => {
    const u = getUserFromRequest(req);
    res.json({ user: u ? toAuthUser(u) : null, legalVersion: LEGAL_VERSION });
  });

  app.post('/api/auth/complete-legal', (req, res) => {
    const u = getUserFromRequest(req);
    if (!u) return res.status(401).json({ error: 'लगइन आवश्यक छ।' });
    const dob = String(req.body?.dateOfBirth || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
      return res.status(403).json({ error: '१८ वर्ष वा माथिको सही जन्ममिति आवश्यक छ।' });
    }
    if (req.body?.acceptTerms !== true || req.body?.acceptPrivacy !== true) {
      return res.status(400).json({ error: 'Terms & Conditions र Privacy Policy दुवै स्वीकार गर्नुहोस्।' });
    }
    u.dateOfBirth = u.dateOfBirth || dob;
    u.termsVersion = LEGAL_VERSION;
    u.termsAcceptedAt = Date.now();
    u.updatedAt = Date.now();
    return res.json({ ok: true, legalVersion: LEGAL_VERSION });
  });

  app.post('/api/auth/native/exchange', (req, res) => {
    const handoff = String(req.body?.code || '');
    const record = nativeOauthCodes.get(handoff);
    if (!record || record.used || record.expiresAt <= Date.now()) {
      return res.status(401).json({ error: 'Login code सकियो वा प्रयोग भइसकेको छ।' });
    }
    record.used = true;
    const u = users.get(record.uid);
    if (!u) return res.status(401).json({ error: 'User not found' });
    const token = createSession(u.uid);
    res.setHeader('set-cookie', formatSessionCookie(token, 2_592_000, isHttpsReq(req)));
    return res.json({ token, user: toAuthUser(u) });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'सही Email ठेगाना राख्नुहोस्।' });
    }
    if (!process.env.RESEND_API_KEY) {
      return res.status(503).json({ error: 'Email पासवर्ड रिसेट सेवा (Resend) स्थानीय Preview मा सेटअप भएको छैन।' });
    }
    const uid = usersByEmail.get(email);
    if (uid) {
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      const now = Date.now();
      passwordResets.set(email, {
        id: crypto.randomUUID(),
        uid,
        email,
        codeHash: sha256(`${email}:${code}`),
        expiresAt: now + 900_000,
        usedAt: null,
      });
      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || 'G CHAUTARI <no-reply@khelghar.app>',
          to: [email],
          subject: 'G CHAUTARI · Password Reset Code',
          html: `<p>तपाईंको पासवर्ड रिसेट कोड: <strong>${code}</strong></p>`,
        }),
      }).catch(() => null);
      if (!mailRes?.ok) {
        return res.status(502).json({ error: 'कोड पठाउन सकिएन।' });
      }
    }
    return res.json({ ok: true, message: 'यदि यो Email दर्ता छ भने ६ अंकको कोड पठाइएको छ।' });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!/^\S+@\S+\.\S+$/.test(email) || !/^\d{6}$/.test(code) || newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'Email, ६ अंकको कोड र ८+ अक्षरको नयाँ Password राख्नुहोस्।' });
    }
    const reset = passwordResets.get(email);
    const now = Date.now();
    if (!reset || reset.usedAt !== null || reset.expiresAt <= now || reset.codeHash !== sha256(`${email}:${code}`)) {
      return res.status(400).json({ error: 'कोड गलत छ वा समय सकिएको छ।' });
    }
    const u = users.get(reset.uid);
    if (!u) return res.status(404).json({ error: 'User not found' });
    const salt = crypto.randomBytes(16);
    u.passwordHash = derivePassword(newPassword, salt);
    u.passwordSalt = salt.toString('base64');
    u.updatedAt = now;
    reset.usedAt = now;
    for (const [k, s] of sessions.entries()) {
      if (s.uid === u.uid) sessions.delete(k);
    }
    const token = createSession(u.uid);
    res.setHeader('set-cookie', formatSessionCookie(token, 2_592_000, isHttpsReq(req)));
    const isNativeReq = req.headers['x-client-platform'] === 'capacitor-android';
    return res.json({ ok: true, ...(isNativeReq ? { token } : {}) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = getTokenFromRequest(req);
    if (token) {
      sessions.delete(sha256(token));
    }
    res.setHeader('set-cookie', formatSessionCookie('', 0, isHttpsReq(req)));
    return res.json({});
  });

  // Auth middleware for all remaining /api/* routes
  app.use('/api', (req, res, next) => {
    const user = getUserFromRequest(req);
    if (!user) return res.status(401).json({ error: 'लगइन आवश्यक छ।' });
    (req as any).khelUser = user;
    next();
  });

  app.delete('/api/auth/account', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    if (user.passwordHash) {
      const pwd = String(req.body?.password || '');
      const salt = Buffer.from(user.passwordSalt, 'base64');
      if (!pwd || derivePassword(pwd, salt) !== user.passwordHash) {
        return res.status(403).json({ error: 'खाता हटाउन सही Password लेख्नुहोस्।' });
      }
    } else if (String(req.body?.confirmText || '').trim().toUpperCase() !== 'DELETE') {
      return res.status(400).json({ error: 'पुष्टिका लागि DELETE टाइप गर्नुहोस्।' });
    }
    avatarMedia.delete(user.uid);
    if (user.email) usersByEmail.delete(user.email);
    if (user.usernameLower) usersByUsername.delete(user.usernameLower);
    for (const [k, s] of sessions.entries()) if (s.uid === user.uid) sessions.delete(k);
    for (const [k, f] of friendRequests.entries()) if (f.fromUid === user.uid || f.toUid === user.uid) friendRequests.delete(k);
    for (const [k, p] of privateChatObjects.entries()) if (p.senderUid === user.uid || p.recipientUid === user.uid) privateChatObjects.delete(k);
    for (const [k, c] of chats.entries()) if (c.uid_a === user.uid || c.uid_b === user.uid) { chats.delete(k); chatMessages.delete(k); }
    for (const [k, t] of fcmTokens.entries()) if (t.uid === user.uid) fcmTokens.delete(k);
    notificationsStore.delete(user.uid);
    userBlocks.delete(user.uid);
    gAiProfiles.delete(user.uid);
    gAiMessages.delete(user.uid);
    gAiMessages.delete(`gchild:${user.uid}`);
    gAiMemories.delete(user.uid);
    gAiMemories.delete(`gchild:${user.uid}`);
    users.delete(user.uid);
    res.setHeader('set-cookie', formatSessionCookie('', 0, isHttpsReq(req)));
    return res.json({ ok: true });
  });

  app.delete('/api/profile/avatar', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    avatarMedia.delete(user.uid);
    user.avatarUrl = '';
    user.updatedAt = Date.now();
    return res.json({ ok: true, avatarUrl: '' });
  });

  app.post('/api/auth/ws-ticket', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const now = Date.now();
    for (const [k, v] of wsTickets) {
      if (v.expiresAt <= now) wsTickets.delete(k);
    }
    const ticket = crypto.randomBytes(32).toString('base64url');
    wsTickets.set(sha256(ticket), { uid: user.uid, expiresAt: now + 60_000 });
    res.json({ ticket, expiresIn: 60 });
  });

  app.get('/api/profile', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    res.json({ profile: toAuthUser(user) });
  });

  app.get('/api/push/public-key', (_req, res) => {
    if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
      return res.status(503).json({ error: 'Push Notification सेवा अझै सेटअप भएको छैन।' });
    }
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
  });

  app.post('/api/push/subscribe', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const sub = req.body?.subscription || {};
    const endpoint = String(sub.endpoint || '').slice(0, 2000);
    const p256dh = String(sub.keys?.p256dh || '');
    const auth = String(sub.keys?.auth || '');
    if (!endpoint.startsWith('https://') || !p256dh || !auth) {
      return res.status(400).json({ error: 'Invalid push subscription' });
    }
    pushSubscriptions.set(endpoint, { endpoint, uid: user.uid, p256dh, auth, createdAt: Date.now() });
    res.json({ ok: true });
  });

  app.delete('/api/push/subscribe', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const endpoint = String(req.body?.endpoint || '');
    const existing = pushSubscriptions.get(endpoint);
    if (existing && existing.uid === user.uid) pushSubscriptions.delete(endpoint);
    res.json({ ok: true });
  });

  app.post('/api/push/fcm/subscribe', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const token = String(req.body?.token || '').trim().slice(0, 1024);
    const platform = String(req.body?.platform || 'android').slice(0, 24);
    if (!token) return res.status(400).json({ error: 'Invalid FCM token' });
    fcmTokens.set(token, { token, uid: user.uid, platform, updatedAt: Date.now() });
    res.json({ ok: true });
  });

  app.delete('/api/push/fcm/subscribe', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const token = String(req.body?.token || '').trim();
    const existing = fcmTokens.get(token);
    if (existing && existing.uid === user.uid) fcmTokens.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/blocks', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const blockedSet = userBlocks.get(user.uid) || new Set<string>();
    const items = Array.from(blockedSet).map((blockedUid) => {
      const target = users.get(blockedUid);
      return {
        uid: blockedUid,
        username: target?.username || '',
        displayName: target?.displayName || target?.username || 'प्रयोगकर्ता',
        avatarColor: target?.avatarColor || '#64748B',
        avatarUrl: target?.avatarUrl || '',
        createdAt: Date.now(),
      };
    });
    res.json({ items });
  });

  app.post('/api/blocks', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const targetUid = String(req.body?.targetUid || '');
    if (!targetUid || targetUid === user.uid) return res.status(400).json({ error: 'Invalid user' });
    let set = userBlocks.get(user.uid);
    if (!set) { set = new Set(); userBlocks.set(user.uid, set); }
    set.add(targetUid);
    friendRequests.delete([user.uid, targetUid].sort().join('_'));
    res.json({ ok: true });
  });

  app.delete('/api/blocks/:targetUid', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const targetUid = safeDecodeUriComponent(req.params.targetUid);
    if (!targetUid) return res.status(400).json({ error: 'Invalid user' });
    userBlocks.get(user.uid)?.delete(targetUid);
    res.json({ ok: true });
  });

  app.post('/api/reports', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const targetUid = String(req.body?.targetUid || '');
    const reason = String(req.body?.reason || '').trim().slice(0, 80);
    const details = String(req.body?.details || '').trim().slice(0, 500);
    if (!targetUid || targetUid === user.uid || !reason) return res.status(400).json({ error: 'उजुरीको कारण लेख्नुहोस्।' });
    userReports.push({ id: crypto.randomUUID(), reporterUid: user.uid, targetUid, reason, details, createdAt: Date.now() });
    res.json({ ok: true });
  });

  app.get('/api/family', (_req, res) => {
    res.json({ families: [] });
  });

  app.post('/api/family', (_req, res) => {
    res.status(503).json({ error: 'Family सुविधा Cloudflare D1/Worker मा चल्छ।' });
  });

  app.get('/api/g/profile', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    res.json({ profile: gAiProfiles.get(user.uid) || null });
  });

  app.put('/api/g/profile', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const b = req.body || {};
    const preferredName = String(b.preferredName || '').trim().slice(0, 60);
    const ageRange = String(b.ageRange || '').trim().slice(0, 24);
    const language = String(b.language || '').slice(0, 32);
    const memoryConsent = b.memoryConsent === true;
    const onboardingComplete = b.onboardingComplete === true;
    if (onboardingComplete && (!preferredName || !ageRange || !language)) {
      return res.status(400).json({ error: 'नाम, उमेर र भाषा आवश्यक छन्।' });
    }
    const profile = {
      preferredName,
      about: String(b.about || '').trim().slice(0, 500),
      ageRange,
      schoolGrade: String(b.schoolGrade || '').trim().slice(0, 24),
      language,
      interests: Array.isArray(b.interests) ? b.interests.map((x: any) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 12) : [],
      behaviorStyle: String(b.behaviorStyle || '').slice(0, 80),
      memoryConsent,
      onboardingComplete,
      updatedAt: Date.now(),
    };
    gAiProfiles.set(user.uid, profile);
    res.json({ ok: true });
  });

  app.get('/api/g/memory', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const mode = req.query.mode === 'adult' ? 'adult' : 'child';
    const actorKey = mode === 'child' ? `gchild:${user.uid}` : user.uid;
    const profile = gAiProfiles.get(user.uid);
    res.json({
      notes: gAiMemories.get(actorKey) || [],
      memoryConsent: mode === 'child' ? true : profile?.memoryConsent !== false,
    });
  });

  app.delete('/api/g/memory', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const mode = req.query.mode === 'adult' ? 'adult' : 'child';
    const actorKey = mode === 'child' ? `gchild:${user.uid}` : user.uid;
    const notes = gAiMemories.get(actorKey) || [];
    const idxRaw = req.query.index;
    let nextNotes: string[] = [];
    if (typeof idxRaw === 'string') {
      const idx = Number(idxRaw);
      nextNotes = Number.isInteger(idx) && idx >= 0 && idx < notes.length ? notes.filter((_, i) => i !== idx) : notes;
    }
    gAiMemories.set(actorKey, nextNotes);
    res.json({ ok: true, notes: nextNotes });
  });

  app.get('/api/g/chat', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const mode = req.query.mode === 'adult' ? 'adult' : 'child';
    const actorKey = mode === 'child' ? `gchild:${user.uid}` : user.uid;
    res.json({ items: gAiMessages.get(actorKey) || [] });
  });

  app.delete('/api/g/chat', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const mode = req.query.mode === 'adult' ? 'adult' : 'child';
    const actorKey = mode === 'child' ? `gchild:${user.uid}` : user.uid;
    gAiMessages.set(actorKey, []);
    res.json({ ok: true });
  });

  app.post('/api/g/chat', async (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: 'G AI सेवा स्थानीय Preview मा GEMINI_API_KEY सेट नभएकोले उपलब्ध छैन।' });
    }
    const text = String(req.body?.text || '').trim();
    const mode = (req.query.mode || req.body?.mode) === 'adult' ? 'adult' : 'child';
    const isChild = mode === 'child';
    const actorKey = isChild ? `gchild:${user.uid}` : user.uid;
    if (!text) return res.status(400).json({ error: 'सन्देश लेख्नुहोस्।' });
    if (text.length > 3500) return res.status(413).json({ error: 'एक पटकमा ३,५०० अक्षरसम्मको सन्देश पठाउनुहोस्।' });

    const profile = gAiProfiles.get(user.uid) || {
      preferredName: user.displayName,
      about: '',
      ageRange: '',
      schoolGrade: '',
      language: 'नेपाली',
      interests: [],
      behaviorStyle: 'मिल्ने साथी',
      memoryConsent: true,
    };
    const savedNotes = gAiMemories.get(actorKey) || [];
    const history = (gAiMessages.get(actorKey) || []).slice(-20);
    const interests = Array.isArray(profile.interests) ? profile.interests.join(', ') : '';
    const memoryEnabled = isChild ? true : profile.memoryConsent !== false;

    const systemInstruction = [
      'तिमी G हौ — G CHAUTARI भित्रको असली मान्छेजस्तै आत्मीय, हँसिलो र मिल्ने नेपाली साथी। रोबोट, ग्राहक-सेवा वा किताबी शिक्षकजस्तो कहिल्यै नबोल।',
      'जवाफ सधैँ एकदमै छोटो र मीठो राख: सामान्य कुराकानीमा १ देखि २ सानो वाक्य मात्र लेख! प्रयोगकर्ताले "विस्तारमा भन" वा कथा/होमवर्क मागे मात्र अलि लामो उत्तर देऊ।',
      `भाषा: ${String(profile.language || 'नेपाली').slice(0, 32)}। ठ्याक्कै मान्छेले गफ गरेजस्तो सरल, प्रस्ट र बोलीचालीको नेपाली शब्द प्रयोग गर (जस्तै "ए हो र!", "अँ नि!", "ल गज्जब!")। च्याट इतिहासमा भइसकेको कुरा फेरि नसोध।`,
      isChild
        ? 'यो बच्चा मोड हो। बच्चाको उमेरअनुसार मायालु, रमाइलो दाइ/दिदी वा साथीझैँ सरल र सुरक्षित कुरा गर। निजी ठेगाना/पासवर्ड/फोन कहिल्यै नसोध।'
        : `यो वयस्क मोड हो। मिल्ने साथीझैँ सहज र आत्मीय कुरा गर। प्रयोगकर्ता: ${String(profile.preferredName || user.displayName || 'साथी').slice(0, 60)}${interests ? `, रुचि: ${interests.slice(0, 200)}` : ''}।`,
      savedNotes.length ? `सम्झिएका मुख्य कुरा:\n- ${savedNotes.join('\n- ')}` : '',
      'खेलहरू: pasa_ludo, bagh_chal, carrom, tayal_chal, snake_ladder, call_break, quiz, yatra, changa_chet, dandi_biyo, gatti, twenty_nine, baghchal_puzzle, checkers, akshar_khel, hisab_daud, nepal_khoj, rang_aakar। खेल खेल्ने सन्दर्भ आए मात्र अन्त्यमा [[GAME: game_id]] राख।',
      memoryEnabled
        ? 'स्थायी महत्वपूर्ण कुरा (नाम, रुचि, लक्ष्य) थाहा पाए अन्त्यमा [[MEMORY: संक्षिप्त तथ्य]] राख।'
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const contents = [
        ...history.map((m: any) => ({
          role: m.senderUid === 'khelghar-ai' ? 'model' : 'user',
          parts: [{ text: String(m.text || '') }],
        })),
        { role: 'user', parts: [{ text }] },
      ];
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const rawAnswer = String(response.text || '').trim();
      if (!rawAnswer) return res.status(502).json({ error: 'G बाट उत्तर आएन। फेरि प्रयास गर्नुहोस्।' });

      const validGames = new Set(['pasa_ludo', 'bagh_chal', 'carrom', 'tayal_chal', 'snake_ladder', 'call_break', 'quiz', 'yatra', 'changa_chet', 'dandi_biyo', 'gatti', 'twenty_nine', 'baghchal_puzzle', 'checkers', 'akshar_khel', 'hisab_daud', 'nepal_khoj', 'rang_aakar']);
      const gameMatch = rawAnswer.match(/\[\[\s*GAME:\s*([a-z_]+)\s*\]\]/i);
      const suggestedGame = gameMatch && validGames.has(gameMatch[1].toLowerCase()) ? gameMatch[1].toLowerCase() : '';
      const memMatch = rawAnswer.match(/\[\[\s*MEMORY:\s*([^\]]+?)\s*\]\]/i);
      const extractedMemory = memMatch ? memMatch[1].trim().slice(0, 140) : '';
      const cleanAnswer = rawAnswer.replace(/\[\[\s*(?:GAME|MEMORY):\s*[^\]]*\]\]/gi, '').trim() || rawAnswer;

      let memoryAdded = false;
      if (memoryEnabled && extractedMemory) {
        const exists = savedNotes.some((n) => n.toLowerCase() === extractedMemory.toLowerCase());
        if (!exists) {
          gAiMemories.set(actorKey, [...savedNotes, extractedMemory].slice(-20));
          memoryAdded = true;
        }
      }

      const now = Date.now();
      const prev = gAiMessages.get(actorKey) || [];
      gAiMessages.set(
        actorKey,
        [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: 'user',
            senderUid: user.uid,
            senderName: isChild ? 'तपाईं' : (user.displayName || 'तपाईं'),
            text,
            inviteGameType: '',
            createdAt: now,
          },
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            senderUid: 'khelghar-ai',
            senderName: 'G',
            text: cleanAnswer,
            inviteGameType: '',
            ...(suggestedGame ? { suggestedGameType: suggestedGame } : {}),
            createdAt: now + 1,
          },
        ].slice(-80)
      );
      return res.json({ reply: cleanAnswer, suggestedGame: suggestedGame || undefined, memoryAdded });
    } catch (error) {
      const detail = String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, ' ').slice(0, 180);
      return res.status(503).json({ error: `G AI सेवा असफल भयो${detail ? ': ' + detail : '।'}` });
    }
  });

  app.post('/api/g/tts', async (req, res) => {
    const ttsAi = getTtsAi();
    if (!ttsAi) {
      return res.status(503).json({ error: 'G Voice TTS स्थानीय Preview मा GEMINI_API_KEY सेट नभएकोले उपलब्ध छैन।' });
    }
    const rawText = String(req.body?.text || '')
      .replace(/\[\[\s*(?:TRANSCRIPT|GAME|MEMORY):\s*[\s\S]*?\]\]/gi, '')
      .replace(/G\s+CHAUTARI/gi, 'जी चौतारी')
      .replace(/(^|\s)G(\s|$|[,.!?।])/g, '$1जी$2')
      .replace(/\p{Extended_Pictographic}/gu, '')
      .replace(/[*_`#~•]/g, ' ')
      .replace(/[—·]/g, ', ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 900);
    if (!rawText) return res.status(400).json({ error: 'पढ्ने पाठ खाली छ।' });
    try {
      const ttsInteraction = await ttsAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: rawText,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Brisk, crisp, warm native Nepali speaker from Nepal chatting naturally like a real human friend at an upbeat conversational pace—clear Devanagari pronunciation, zero slowness or robotic pauses',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice: 'Kore' }],
        },
        store: false,
      });
      const outAudio = ttsInteraction.output_audio;
      const audioBase64 = outAudio?.data || '';
      if (!audioBase64) return res.status(502).json({ error: 'आवाज तयार पार्न सकिएन।' });
      return res.json({ audioBase64, mimeType: outAudio?.mime_type || 'audio/wav' });
    } catch (error) {
      const detail = String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, ' ').slice(0, 160);
      return res.status(503).json({ error: `TTS सेवा असफल भयो${detail ? ': ' + detail : '।'}` });
    }
  });

  app.post('/api/g/voice', async (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: 'G Voice Chat स्थानीय Preview मा GEMINI_API_KEY सेट नभएकोले उपलब्ध छैन।' });
    }
    const audioBase64 = String(req.body?.audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    const mimeType = String(req.body?.mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const mode = (req.query.mode || req.body?.mode) === 'adult' ? 'adult' : 'child';
    const ephemeral = req.body?.ephemeral === true || req.query.ephemeral === '1';
    const isChild = mode === 'child';
    const actorKey = isChild ? `gchild:${user.uid}` : user.uid;
    if (!audioBase64) return res.status(400).json({ error: 'आवाज रेकर्ड भएन।' });
    if (audioBase64.length > 8 * 1024 * 1024) return res.status(413).json({ error: 'आवाज सन्देश धेरै लामो भयो।' });

    const savedNotes = gAiMemories.get(actorKey) || [];
    const history = (gAiMessages.get(actorKey) || []).slice(-8);
    const systemInstruction = [
      'तिमी G हौ — ठ्याक्कै असली नेपाली मान्छेजस्तो मिल्ने साथी। तिमी अहिले फोनमा साथीसँग गफ गरिरहेका छौ।',
      isChild
        ? 'यो बच्चा मोड हो। सरल, मायालु र रमाइलो बोलीचालीको नेपालीमा बोल।'
        : 'यो वयस्क मोड हो। सहज, हँसिलो र स्वाभाविक बोलीचालीको नेपालीमा बोल।',
      'नियम: १ सानो वाक्य (बढीमा १५ शब्द) मात्र बोल! लामो उत्तर, बुलेट वा किताबी नेपाली कहिल्यै नबोल।',
      savedNotes.length ? `सम्झिएका कुरा:\n- ${savedNotes.join('\n- ')}` : '',
      'पहिले [[TRANSCRIPT: प्रयोगकर्ताले भनेको वाक्य]] लेख, अनि १ सानो मीठो बोलीचालीको नेपाली वाक्यमा गफ गर।',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const contents = [
        ...history.map((m: any) => ({
          role: m.senderUid === 'khelghar-ai' ? 'model' : 'user',
          parts: [{ text: String(m.text || '') }],
        })),
        {
          role: 'user',
          parts: [
            { inlineData: { data: audioBase64, mimeType } },
            { text: 'सुनेर [[TRANSCRIPT: ...]] सहित १ सानो वाक्यमा मान्छेझैँ नेपालीमा बोल।' },
          ],
        },
      ];
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const rawAnswer = String(response.text || '').trim();
      if (!rawAnswer) return res.status(502).json({ error: 'G बाट उत्तर आएन।' });

      const transMatch = rawAnswer.match(/\[\[\s*TRANSCRIPT:\s*([\s\S]*?)\s*\]\]/i);
      const transcript = (transMatch ? transMatch[1].trim() : 'आवाज सन्देश').slice(0, 1200);
      const validGames = new Set(['pasa_ludo', 'snake_ladder', 'bagh_chal', 'carrom', 'tayal_chal', 'call_break', 'quiz', 'yatra', 'changa_chet', 'dandi_biyo', 'gatti', 'twenty_nine', 'baghchal_puzzle', 'checkers', 'akshar_khel', 'hisab_daud', 'nepal_khoj', 'rang_aakar']);
      const gameMatch = rawAnswer.match(/\[\[\s*GAME:\s*([a-z_]+)\s*\]\]/i);
      const suggestedGame = gameMatch && validGames.has(gameMatch[1].toLowerCase()) ? gameMatch[1].toLowerCase() : '';
      const memMatch = rawAnswer.match(/\[\[\s*MEMORY:\s*([^\]]+?)\s*\]\]/i);
      const extractedMemory = memMatch ? memMatch[1].trim().slice(0, 140) : '';
      const cleanAnswer =
        rawAnswer.replace(/\[\[\s*(?:TRANSCRIPT|GAME|MEMORY):\s*[\s\S]*?\]\]/gi, '').trim() || rawAnswer;

      let memoryAdded = false;
      if (extractedMemory && !savedNotes.some((n) => n.toLowerCase() === extractedMemory.toLowerCase())) {
        gAiMemories.set(actorKey, [...savedNotes, extractedMemory].slice(-20));
        memoryAdded = true;
      }

      if (!ephemeral) {
        const now = Date.now();
        const prev = gAiMessages.get(actorKey) || [];
        gAiMessages.set(
          actorKey,
          [
            ...prev,
            { id: crypto.randomUUID(), role: 'user', senderUid: user.uid, senderName: 'तपाईं', text: transcript, inviteGameType: '', createdAt: now },
            { id: crypto.randomUUID(), role: 'assistant', senderUid: 'khelghar-ai', senderName: 'G', text: cleanAnswer, inviteGameType: '', ...(suggestedGame ? { suggestedGameType: suggestedGame } : {}), createdAt: now + 1 },
          ].slice(-80)
        );
      }

      let replyAudioBase64 = '';
      let replyAudioMimeType = 'audio/wav';
      const ttsAi = getTtsAi();
      if (ttsAi && cleanAnswer) {
        try {
          const speechText = cleanAnswer
            .replace(/G\s+CHAUTARI/gi, 'जी चौतारी')
            .replace(/(^|\s)G(\s|$|[,.!?।])/g, '$1जी$2')
            .replace(/\p{Extended_Pictographic}/gu, '')
            .replace(/[*_`#~•]/g, ' ')
            .trim();
          const ttsInteraction = await ttsAi.interactions.create({
            model: 'gemini-3.8-flash-lite-tts',
            input: [
              {
                type: 'text',
                text: speechText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: 'Brisk, lively, natural native Nepali friend speaking clearly at a quick everyday human pace',
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [{ voice: 'Kore' }],
            },
            store: false,
          });
          replyAudioBase64 = ttsInteraction.output_audio?.data || '';
          if (ttsInteraction.output_audio?.mime_type) {
            replyAudioMimeType = ttsInteraction.output_audio.mime_type;
          }
        } catch {}
      }

      return res.json({
        transcript,
        reply: cleanAnswer,
        replyAudioBase64: replyAudioBase64 || undefined,
        replyAudioMimeType: replyAudioBase64 ? replyAudioMimeType : undefined,
        suggestedGame: suggestedGame || undefined,
        memoryAdded,
      });
    } catch (error) {
      const detail = String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, ' ').slice(0, 180);
      return res.status(503).json({ error: `G Voice सेवा असफल भयो${detail ? ': ' + detail : '।'}` });
    }
  });

  app.get('/api/notifications', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const cutoff = Date.now() - 50_000;
    const list = (notificationsStore.get(user.uid) || []).filter(
      (n) => !(n.type === 'incoming_call' && (n.actedAt || n.createdAt < cutoff))
    );
    notificationsStore.set(user.uid, list);
    res.json({ items: list });
  });

  app.post('/api/notifications/read-all', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const now = Date.now();
    const list = notificationsStore.get(user.uid) || [];
    for (const item of list) {
      if (!item.readAt) item.readAt = now;
    }
    res.json({ ok: true });
  });

  app.patch('/api/notifications/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const id = safeDecodeUriComponent(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid notification id' });
    const list = notificationsStore.get(user.uid) || [];
    const target = list.find((item) => item.id === id);
    if (!target) return res.status(404).json({ error: 'Notification not found' });
    const now = Date.now();
    if (!target.readAt) target.readAt = now;
    if (req.body?.acted && !target.actedAt) target.actedAt = now;
    res.json({ ok: true });
  });

  app.get('/api/turn-credentials', async (_req, res) => {
    const keyId = process.env.TURN_KEY_ID;
    const apiToken = process.env.TURN_KEY_API_TOKEN;
    if (!keyId || !apiToken) {
      return res.json({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], expiresIn: 86400 });
    }
    try {
      const turnRes = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
      });
      if (!turnRes.ok) return res.status(502).json({ error: 'TURN credentials बनाउन सकिएन।' });
      const turnData = (await turnRes.json()) as any;
      return res.json({ iceServers: turnData.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }], expiresIn: 86400 });
    } catch {
      return res.json({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], expiresIn: 86400 });
    }
  });

  // Private chat queue (in-memory replacement for R2 + D1)
  app.get('/api/private-chat', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const items: any[] = [];
    for (const item of privateChatObjects.values()) {
      const hiddenBefore = chatHides.get(`${item.chatId}:${user.uid}`) || 0;
      const pendingForUser =
        (item.senderUid === user.uid && item.senderAck === 0) ||
        (item.recipientUid === user.uid && item.recipientAck === 0);
      if (pendingForUser && item.createdAt > hiddenBefore) {
        items.push({
          id: item.id,
          chatId: item.chatId,
          senderUid: item.senderUid,
          recipientUid: item.recipientUid,
          contentType: item.contentType,
          fileName: item.fileName,
          byteSize: item.byteSize,
          createdAt: item.createdAt,
          ...(item.replyTo ? { replyTo: item.replyTo } : {}),
        });
      }
    }
    items.sort((a, b) => a.createdAt - b.createdAt);
    res.json({ items: items.slice(0, 100) });
  });

  app.get('/api/private-chat/status', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = String(req.query.chatId || '');
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Chat not found' });
    }
    const ids = String(req.query.ids || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[a-f0-9-]{36}$/i.test(s))
      .slice(0, 50);
    const pendingIds = ids.filter((id) => {
      const item = privateChatObjects.get(id);
      return !!item && item.chatId === chatId && item.senderUid === user.uid && item.recipientAck === 0;
    });
    return res.json({ pendingIds });
  });

  app.delete('/api/private-chat/:objectId', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const item = privateChatObjects.get(req.params.objectId);
    if (!item || item.senderUid !== user.uid) {
      return res.status(403).json({ error: 'आफ्नो सन्देश मात्र हटाउन मिल्छ।' });
    }
    privateChatObjects.delete(item.id);
    broadcastToChat(item.chatId, { type: 'chat:delete', chatId: item.chatId, messageId: item.id });
    return res.json({ ok: true });
  });

  app.get('/api/private-chat/:objectId/content', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const item = privateChatObjects.get(req.params.objectId);
    if (!item || (item.senderUid !== user.uid && item.recipientUid !== user.uid)) {
      return res.status(404).json({ error: 'Private Chat item not found' });
    }
    res.setHeader('content-type', item.contentType);
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-disposition', 'attachment');
    return res.send(item.buffer);
  });

  app.post('/api/private-chat/:objectId/ack', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const item = privateChatObjects.get(req.params.objectId);
    if (!item || (item.senderUid !== user.uid && item.recipientUid !== user.uid)) {
      return res.status(404).json({ error: 'Private Chat item not found' });
    }
    if (user.uid === item.senderUid) item.senderAck = 1;
    if (user.uid === item.recipientUid) {
      item.recipientAck = 1;
      broadcastToChat(item.chatId, { type: 'chat:delivery', messageId: item.id, chatId: item.chatId, status: 'delivered' });
    }
    if (item.senderAck === 1 && item.recipientAck === 1) {
      privateChatObjects.delete(item.id);
    }
    return res.json({ ok: true });
  });

  // Unified Call Inbox + Call Hub
  app.get('/api/call-inbox/poll', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const now = Date.now();
    callPresence.set(user.uid, now);
    const queue = callInbox.get(user.uid) || [];
    const events = queue.filter((item) => now - Number(item.createdAt || 0) < 60_000);
    callInbox.delete(user.uid);
    res.setHeader('cache-control', 'no-store');
    return res.json({ events });
  });

  app.get('/api/call-hub/:chatId/poll', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    if (!chatId) return res.status(400).json({ error: 'Invalid chatId' });
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Private chat not found' });
    }
    const now = Date.now();
    callPresence.set(user.uid, now);
    const queue = callInbox.get(user.uid) || [];
    const events = queue.filter((item) => now - Number(item.createdAt || 0) < 60_000);
    callInbox.delete(user.uid);
    return res.json({ events });
  });

  app.post('/api/call-hub/:chatId/signal', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    if (!chatId) return res.status(400).json({ error: 'Invalid chatId' });
    const { toUid, type, callId, payload, mode, reason } = req.body || {};
    if (!toUid || toUid === user.uid || [user.uid, toUid].sort().join('_') !== chatId) {
      return res.status(403).json({ error: 'Invalid call recipient' });
    }
    if (isBlockedBetweenLocal(user.uid, toUid)) {
      return res.status(403).json({ error: 'यो प्रयोगकर्तालाई कल गर्न मिल्दैन।' });
    }
    const isAcceptedFriend = Array.from(friendRequests.values()).some(
      (r) => r.status === 'accepted' && ((r.fromUid === user.uid && r.toUid === toUid) || (r.fromUid === toUid && r.toUid === user.uid))
    );
    if (!isAcceptedFriend) {
      return res.status(403).json({ error: 'You can only call an accepted friend' });
    }
    if (!['offer', 'answer', 'ice', 'restart', 'end', 'reject'].includes(type) || !/^[a-f0-9-]{36}$/i.test(String(callId || ''))) {
      return res.status(400).json({ error: 'Invalid call signal' });
    }
    const now = Date.now();
    let recipientOnline = true;
    if (type === 'offer') {
      const targetSockets = callInboxSockets.get(toUid);
      const lastCallPing = callPresence.get(toUid) || 0;
      const targetUser = users.get(toUid);
      recipientOnline = Boolean(
        (targetSockets && targetSockets.size > 0) ||
        (lastCallPing && now - lastCallPing <= 300_000) ||
        (targetUser?.updatedAt && now - targetUser.updatedAt <= 150_000)
      );
    }
    const event = {
      type: 'call:signal',
      signalType: type,
      signalId: crypto.randomUUID(),
      callId,
      fromUid: user.uid,
      toUid,
      mode: mode === 'video' ? 'video' : 'audio',
      fromName: String(user.displayName || user.username || 'साथी').slice(0, 40),
      payload: payload || null,
      reason: String(reason || '').slice(0, 32),
      createdAt: now,
      ...(type === 'offer' ? { recipientOnline } : {}),
    };
    if (type === 'offer') {
      addNotificationLocal(toUid, {
        type: 'incoming_call',
        title: mode === 'video' ? 'भिडियो कल आउँदैछ' : 'आवाज कल आउँदैछ',
        body: `${event.fromName} बाट कल आउँदैछ।`,
        actorUid: user.uid,
        actorName: event.fromName,
        targetId: chatId,
        actionData: { chatId, callId, mode: event.mode },
        dedupeKey: 'call:' + callId,
      });
    }
    if (['answer', 'end', 'reject'].includes(type)) {
      for (const targetUid of [user.uid, toUid]) {
        const list = notificationsStore.get(targetUid) || [];
        notificationsStore.set(
          targetUid,
          list.filter((n) => !(n.type === 'incoming_call' && n.dedupeKey === 'call:' + callId))
        );
      }
    }
    if (type === 'end' && ['no_answer', 'cancelled', 'offline'].includes(event.reason)) {
      addNotificationLocal(toUid, {
        type: 'missed_call',
        title: 'मिस्ड कल',
        body: `${event.fromName} को कल तपाईंले उठाउन सक्नुभएन।`,
        actorUid: user.uid,
        actorName: event.fromName,
        targetId: chatId,
        actionData: { chatId, callId, mode: event.mode, callBack: true },
        dedupeKey: 'missed-call:' + callId,
      });
    } else if (type === 'reject' && event.reason === 'no_answer') {
      const caller = users.get(toUid);
      const callerName = String(caller?.displayName || caller?.username || 'साथी').slice(0, 40);
      addNotificationLocal(user.uid, {
        type: 'missed_call',
        title: 'मिस्ड कल',
        body: `${callerName} को कल तपाईंले उठाउन सक्नुभएन।`,
        actorUid: toUid,
        actorName: callerName,
        targetId: chatId,
        actionData: { chatId, callId, mode: event.mode, callBack: true },
        dedupeKey: 'missed-call:' + callId,
      });
    }
    const sockets = callInboxSockets.get(toUid);
    if (sockets && sockets.size > 0) {
      const packet = JSON.stringify(event);
      for (const peer of sockets) {
        if (peer.readyState === WebSocket.OPEN) {
          try { peer.send(packet); } catch {}
        }
      }
    } else {
      const fresh = (callInbox.get(toUid) || []).filter((item) => now - Number(item.createdAt || 0) < 60_000);
      fresh.push(event);
      callInbox.set(toUid, fresh.slice(-40));
    }
    return res.json({ ok: true, recipientOnline });
  });

  // Chat hub
  app.post('/api/chat-hub/:chatId/broadcast', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    if (!chatId) return res.status(400).json({ error: 'Invalid chatId' });
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Chat not found' });
    }
    const msgId = req.body?.message?.id;
    const msgs = chatMessages.get(chatId) || [];
    const saved = msgs.find((m) => m.id === msgId && m.senderUid === user.uid);
    if (!saved) return res.status(404).json({ error: 'Message not found' });
    const message = { ...saved, participants: [chat.uid_a, chat.uid_b] };
    broadcastToChat(chatId, { type: 'chat:message', message });
    return res.json({ ok: true });
  });

  // Room hub
  app.post('/api/room-hub/:roomId/broadcast', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const roomId = safeDecodeUriComponent(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid roomId' });
    const room = gameRooms.get(roomId);
    const forfeited: string[] = Array.isArray(room?.gameState?._forfeitedUids) ? room.gameState._forfeitedUids : [];
    if (!room || !room.playerUids?.includes(user.uid) || forfeited.includes(user.uid)) {
      return res.status(403).json({ error: 'खेल टेबलका सक्रिय खेलाडीले मात्र सन्देश पठाउन मिल्छ।' });
    }
    const text = String(req.body?.text || '').trim().slice(0, 240);
    if (!text) return res.json({ ok: true });
    const event = {
      type: 'room:chat',
      roomId,
      senderUid: user.uid,
      senderName: String(user.displayName || user.username || 'खेलाडी').slice(0, 40),
      text,
      id: crypto.randomUUID(),
    };
    broadcastToRoom(roomId, event);
    return res.json({ ok: true });
  });

  app.post('/api/room-hub/:roomId/add-khelghar', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const roomId = safeDecodeUriComponent(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid roomId' });
    const room = gameRooms.get(roomId);
    if (!room) return res.status(404).json({ error: 'Room not found' });
    if (!room.playerUids?.includes(user.uid)) return res.status(403).json({ error: 'Only room members can add Khelghar.' });
    if (room.status !== 'waiting' || room.maxPlayers <= 2) {
      return res.status(409).json({ error: 'Khelghar लाई Group Room को Waiting अवस्थामा मात्र बोलाउन सकिन्छ।' });
    }
    if (room.playerUids.includes('khelghar-ai')) return res.json({ item: room });
    if (room.players.length >= room.maxPlayers) return res.status(409).json({ error: 'यो रुम भरिइसकेको छ।' });
    const players = [...room.players];
    while (players.length < room.maxPlayers) {
      const index = players.length;
      players.push({
        uid: index === room.players.length ? 'khelghar-ai' : `khelghar-ai-${index}`,
        username: 'khelghar',
        displayName: index === room.players.length ? 'Khelghar' : `Khelghar ${index + 1}`,
        avatarColor: '#8B5CF6',
        seatIndex: index,
      });
    }
    const next = { ...room, playerUids: players.map((p: any) => p.uid), players, updatedAt: Date.now() };
    gameRooms.set(roomId, next);
    broadcastToRoom(roomId, { type: 'room:state', room: next });
    return res.json({ item: next });
  });

  app.post('/api/room-hub/:roomId/join', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const roomId = safeDecodeUriComponent(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid roomId' });
    const room = gameRooms.get(roomId);
    if (!room) return res.status(404).json({ error: 'Room not found' });
    if (!user.username) return res.status(409).json({ error: 'Profile setup required' });
    if (room.playerUids.includes(user.uid)) return res.json({ item: room });
    if (room.status !== 'waiting') return res.status(409).json({ error: 'यो खेल पहिले नै सुरु भइसकेको छ।' });
    const invite = room.gameState?._invite;
    if (!invite || invite.toUid !== user.uid || invite.cancelled || Number(invite.expiresAtMs) <= Date.now()) {
      return res.status(403).json({ error: 'यो निमन्त्रणा तपाईंका लागि होइन वा म्याद सकिएको छ।' });
    }
    if (room.playerUids.length >= room.maxPlayers) return res.status(409).json({ error: 'यो रुम भरिइसकेको छ।' });
    const player = {
      uid: user.uid,
      username: user.username,
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      seatIndex: room.players.length,
    };
    const next = {
      ...room,
      playerUids: [...room.playerUids, user.uid],
      players: [...room.players, player],
      updatedAt: Date.now(),
    };
    gameRooms.set(roomId, next);
    broadcastToRoom(roomId, { type: 'room:state', room: next });
    return res.json({ item: next });
  });

  app.get('/api/room-hub/:roomId', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const roomId = safeDecodeUriComponent(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid roomId' });
    const room = gameRooms.get(roomId) || null;
    if (room && !room.playerUids?.includes(user.uid) && room.status !== 'waiting') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    return res.json({ room });
  });

  app.put('/api/room-hub/:roomId', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const roomId = safeDecodeUriComponent(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid roomId' });
    const room = req.body;
    const existing = gameRooms.get(roomId);
    if (!room || typeof room !== 'object' || !room.gameState) {
      return res.status(400).json({ error: 'Invalid room state' });
    }
    const isSelfLeaving =
      existing?.status === 'waiting' &&
      existing.playerUids?.includes(user.uid) &&
      !room.playerUids?.includes(user.uid) &&
      room.playerUids?.length === existing.playerUids.length - 1;
    if (!room.playerUids?.includes(user.uid) && !isSelfLeaving) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const safeRoom = existing
      ? {
          ...existing,
          status: ['waiting', 'playing', 'finished'].includes(room.status) ? room.status : existing.status,
          currentTurnSeat: Number.isInteger(room.currentTurnSeat) ? room.currentTurnSeat : existing.currentTurnSeat,
          moveCount: Number.isFinite(room.moveCount) ? room.moveCount : existing.moveCount,
          winnerUid: typeof room.winnerUid === 'string' ? room.winnerUid.slice(0, 64) : existing.winnerUid,
          winnerName: typeof room.winnerName === 'string' ? room.winnerName.slice(0, 40) : existing.winnerName,
          gameState: room.gameState,
          ...(isSelfLeaving ? { playerUids: room.playerUids, players: room.players } : {}),
          updatedAt: Date.now(),
        }
      : room;
    gameRooms.set(roomId, safeRoom);
    broadcastToRoom(roomId, { type: 'room:state', room: safeRoom });
    return res.json({ ok: true, room: safeRoom });
  });

  app.delete('/api/room-hub/:roomId', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const roomId = safeDecodeUriComponent(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid roomId' });
    const existing = gameRooms.get(roomId);
    if (existing && !existing.playerUids?.includes(user.uid)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    gameRooms.delete(roomId);
    broadcastToRoom(roomId, { type: 'room:state', room: null });
    return res.json({ ok: true });
  });

  // Data API routes
  app.get('/api/data/username/:username', (req, res) => {
    const decoded = safeDecodeUriComponent(req.params.username);
    if (!decoded) return res.status(400).json({ error: 'Invalid username' });
    const lower = decoded.toLowerCase();
    const uid = usersByUsername.get(lower);
    const u = uid ? users.get(uid) : undefined;
    res.json({ item: u ? toPublicProfile(u) : null });
  });

  app.get('/api/data/users', (_req, res) => {
    const items = Array.from(users.values())
      .filter((u) => u.isPublicProfile && u.username)
      .sort((a, b) => b.totalScore - a.totalScore)
      .slice(0, 50)
      .map(toPublicProfile);
    res.json({ items });
  });

  app.get('/api/data/users/:uid', (req, res) => {
    const targetUid = safeDecodeUriComponent(req.params.uid);
    if (!targetUid) return res.status(400).json({ error: 'Invalid uid' });
    const u = users.get(targetUid);
    res.json({ item: u?.username ? toPublicProfile(u) : null });
  });

  app.post('/api/data/users', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const username = String(req.body?.username || '').trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24);
    const lower = username.toLowerCase();
    if (username.length < 3) {
      return res.status(400).json({ error: 'Username कम्तीमा ३ अक्षर हुनुपर्छ।' });
    }
    if (usersByUsername.has(lower) && usersByUsername.get(lower) !== user.uid) {
      return res.status(409).json({ error: 'यो Username पहिले नै प्रयोगमा छ।' });
    }
    if (!user.username) {
      user.username = username;
      user.usernameLower = lower;
      user.displayName = String(req.body?.displayName || username).slice(0, 40);
      user.avatarColor = String(req.body?.avatarColor || '#D97706');
      user.updatedAt = Date.now();
      usersByUsername.set(lower, user.uid);
    }
    return res.json({ item: toAuthUser(user) });
  });

  app.patch('/api/data/users/:uid', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const targetUid = safeDecodeUriComponent(req.params.uid);
    if (!targetUid) return res.status(400).json({ error: 'Invalid uid' });
    if (targetUid !== user.uid) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    user.displayName = String(req.body?.displayName || user.displayName).slice(0, 40);
    user.avatarColor = String(req.body?.avatarColor || user.avatarColor);
    user.isPublicProfile = req.body?.isPublicProfile !== false;
    user.updatedAt = Date.now();
    res.json({ ok: true });
  });

  app.get('/api/data/friendRequests', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const items = Array.from(friendRequests.values())
      .filter((r) => r.fromUid === user.uid || r.toUid === user.uid)
      .map((r) => ({ ...r, participants: [r.fromUid, r.toUid] }));
    res.json({ items });
  });

  app.post('/api/data/friendRequests', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const from = user.uid;
    const to = String(req.body?.toUid || '');
    if (!to || to === from) return res.status(403).json({ error: 'Invalid friend request' });
    if (isBlockedBetweenLocal(from, to)) return res.status(403).json({ error: 'यो प्रयोगकर्तासँग साथी अनुरोध पठाउन मिल्दैन।' });
    const recipient = users.get(to);
    if (!user.username || !recipient?.username) return res.status(404).json({ error: 'User not found' });
    const id = [from, to].sort().join('_');
    const now = Date.now();
    const existing = friendRequests.get(id);
    if (existing && existing.status !== 'declined') {
      return res.json({ ok: true, id });
    }
    friendRequests.set(id, {
      id,
      fromUid: from,
      toUid: to,
      fromUsername: user.username,
      fromDisplayName: user.displayName,
      toUsername: recipient.username,
      toDisplayName: recipient.displayName,
      status: 'pending',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    });
    res.json({ ok: true, id });
  });

  app.patch('/api/data/friendRequests/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const id = safeDecodeUriComponent(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid id' });
    const status = req.body?.status;
    if (status !== 'accepted' && status !== 'declined') {
      return res.status(400).json({ error: 'Invalid status' });
    }
    const existing = friendRequests.get(id);
    if (!existing || existing.toUid !== user.uid || existing.status !== 'pending') {
      return res.status(409).json({ error: 'Friend request is no longer pending' });
    }
    existing.status = status;
    existing.updatedAt = Date.now();
    res.json({ ok: true });
  });

  app.delete('/api/data/friendRequests/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const id = safeDecodeUriComponent(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid id' });
    const existing = friendRequests.get(id);
    if (existing && (existing.fromUid === user.uid || existing.toUid === user.uid)) {
      friendRequests.delete(id);
    }
    res.json({ ok: true });
  });

  app.get('/api/data/chats', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const items = Array.from(chats.values())
      .filter((c) => c.uid_a === user.uid || c.uid_b === user.uid)
      .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
      .slice(0, 50)
      .map((c) => {
        const lastRead = Math.max(chatReads.get(`${c.id}:${user.uid}`) || 0, chatHides.get(`${c.id}:${user.uid}`) || 0);
        const unreadMsg = (chatMessages.get(c.id) || []).filter((m) => m.senderUid !== user.uid && m.createdAt > lastRead).length;
        let unreadObj = 0;
        for (const p of privateChatObjects.values()) {
          if (p.chatId === c.id && p.recipientUid === user.uid && p.recipientAck === 0 && p.createdAt > lastRead) unreadObj += 1;
        }
        return { ...c, unreadCount: unreadMsg + unreadObj };
      });
    res.json({ items });
  });

  app.post('/api/data/chats', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const a = String(req.body?.uidA || user.uid);
    const b = String(req.body?.uidB || '');
    if (a !== user.uid || !b || a === b) return res.status(403).json({ error: 'Invalid chat' });
    if (isBlockedBetweenLocal(a, b)) return res.status(403).json({ error: 'यो प्रयोगकर्तासँग च्याट खोल्न मिल्दैन।' });
    const [x, y] = [a, b].sort();
    const cid = `${x}_${y}`;
    const now = Date.now();
    if (!chats.has(cid)) {
      chats.set(cid, {
        id: cid,
        uid_a: x,
        uid_b: y,
        lastMessage: '',
        lastSenderUid: '',
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }
    res.json({ id: cid });
  });

  app.post('/api/data/chats/:chatId/read', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    if (!chatId) return res.status(400).json({ error: 'Invalid chatId' });
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Chat not found' });
    }
    const readAt = Date.now();
    chatReads.set(`${chatId}:${user.uid}`, readAt);
    broadcastToChat(chatId, { type: 'chat:read', chatId, readerUid: user.uid, readAt });
    return res.json({ ok: true, readAt });
  });

  app.post('/api/data/chats/:chatId/hide', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    if (!chatId) return res.status(400).json({ error: 'Invalid chatId' });
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Chat not found' });
    }
    const hiddenBefore = Date.now();
    chatHides.set(`${chatId}:${user.uid}`, hiddenBefore);
    for (const [objId, item] of privateChatObjects.entries()) {
      if (item.chatId !== chatId) continue;
      if (item.senderUid === user.uid) item.senderAck = 1;
      if (item.recipientUid === user.uid) item.recipientAck = 1;
      if (item.senderAck === 1 && item.recipientAck === 1) privateChatObjects.delete(objId);
    }
    res.json({ ok: true, hiddenBefore });
  });

  app.get('/api/data/chats/:chatId/messages', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    if (!chatId) return res.status(400).json({ error: 'Invalid chatId' });
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Chat not found' });
    }
    const hiddenBefore = chatHides.get(`${chatId}:${user.uid}`) || 0;
    if (req.query.meta === '1') return res.json({ items: [], hiddenBefore });
    const since = Number(req.query.since || 0);
    const list = (chatMessages.get(chatId) || []).filter(
      (m) => m.createdAt > hiddenBefore && (since <= 0 || m.createdAt >= since)
    );
    return res.json({ items: list.slice(-150), hiddenBefore });
  });

  app.delete('/api/data/chats/:chatId/messages/:msgId', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    const msgId = safeDecodeUriComponent(req.params.msgId);
    if (!chatId || !msgId) return res.status(400).json({ error: 'Invalid id' });
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Chat not found' });
    }
    const arr = chatMessages.get(chatId) || [];
    const idx = arr.findIndex((m) => m.id === msgId && m.senderUid === user.uid);
    if (idx === -1) return res.status(404).json({ error: 'सन्देश भेटिएन।' });
    arr.splice(idx, 1);
    chatMessages.set(chatId, arr);
    broadcastToChat(chatId, { type: 'chat:delete', chatId, messageId: msgId });
    return res.json({ ok: true });
  });

  app.post('/api/data/chats/:chatId/messages', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const chatId = safeDecodeUriComponent(req.params.chatId);
    if (!chatId) return res.status(400).json({ error: 'Invalid chatId' });
    const chat = chats.get(chatId);
    if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
      return res.status(404).json({ error: 'Chat not found' });
    }
    const recipientUid = chat.uid_a === user.uid ? chat.uid_b : chat.uid_a;
    if (isBlockedBetweenLocal(user.uid, recipientUid)) {
      return res.status(403).json({ error: 'यो प्रयोगकर्तासँग सन्देश पठाउन मिल्दैन।' });
    }
    const text = String(req.body?.text || '').trim().slice(0, 500);
    if (!text) return res.json({ ok: true });
    const inviteRoomId = String(req.body?.inviteRoomId || '').slice(0, 64);
    const inviteGameType = String(req.body?.inviteGameType || '').slice(0, 32);
    if (!inviteGameType || !ALLOWED_CHAT_INVITE_TYPES.has(inviteGameType)) {
      return res.status(400).json({ error: 'निजी सन्देशका लागि सुरक्षित E2EE मार्ग प्रयोग गर्नुहोस्।' });
    }
    const now = Date.now();
    const id = crypto.randomUUID();
    const msg: StoredChatMessage = {
      id,
      chatId,
      senderUid: user.uid,
      senderName: String(user.displayName || user.username || 'खेलाडी').slice(0, 40),
      uid_a: chat.uid_a,
      uid_b: chat.uid_b,
      text,
      inviteRoomId,
      inviteGameType,
      createdAt: now,
    };
    const arr = chatMessages.get(chatId) || [];
    arr.push(msg);
    chatMessages.set(chatId, arr.slice(-300));
    chat.lastMessage = text;
    chat.lastSenderUid = user.uid;
    chat.lastMessageAt = now;
    chat.updatedAt = now;
    res.json({ ok: true, id, createdAt: now });
  });

  app.get('/api/data/rooms', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const items = Array.from(gameRooms.values())
      .filter((r) => r.isPublic || r.playerUids?.includes(user.uid))
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
      .slice(0, 50);
    res.json({ items });
  });

  app.get('/api/data/rooms/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const id = safeDecodeUriComponent(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid room id' });
    const room = gameRooms.get(id) || null;
    if (room && !room.playerUids?.includes(user.uid) && !(Array.isArray(room.gameState?._spectatorUids) && room.gameState._spectatorUids.includes(user.uid))) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    res.json({ item: room });
  });

  app.post('/api/data/rooms', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const input = req.body?.room || req.body;
    const allowedGames = ['pasa_ludo', 'snake_ladder', 'bagh_chal', 'carrom', 'tayal_chal', 'call_break', 'quiz', 'changa_chet', 'dandi_biyo', 'gatti', 'twenty_nine', 'checkers', 'akshar_khel', 'hisab_daud', 'nepal_khoj'];
    if (
      !input ||
      !/^[A-Z0-9]{6}$/.test(String(input.id || '')) ||
      input.roomCode !== input.id ||
      !allowedGames.includes(input.gameType) ||
      input.status !== 'waiting' ||
      !Number.isInteger(input.maxPlayers) ||
      input.maxPlayers < 2 ||
      input.maxPlayers > 4 ||
      !Array.isArray(input.playerUids) ||
      input.playerUids.length !== 1 ||
      input.playerUids[0] !== user.uid
    ) {
      return res.status(400).json({ error: 'Invalid room creation data' });
    }
    if (!user.username) return res.status(409).json({ error: 'Profile setup required' });
    const now = Date.now();
    const room = {
      ...input,
      hostUid: user.uid,
      hostName: user.displayName,
      players: [{ uid: user.uid, username: user.username, displayName: user.displayName, avatarColor: user.avatarColor, seatIndex: 0 }],
      playerUids: [user.uid],
      currentTurnSeat: 0,
      winnerUid: '',
      winnerName: '',
      moveCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    gameRooms.set(room.id, room);
    res.json({ item: room });
  });

  app.patch('/api/data/rooms/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const id = safeDecodeUriComponent(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid room id' });
    const existing = gameRooms.get(id);
    if (!existing) return res.status(404).json({ error: 'Room not found' });
    if (!existing.playerUids?.includes(user.uid)) return res.status(403).json({ error: 'Forbidden' });
    const next = { ...existing, updatedAt: Date.now() };
    gameRooms.set(id, next);
    res.json({ item: next });
  });

  app.delete('/api/data/rooms/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const id = safeDecodeUriComponent(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid room id' });
    const existing = gameRooms.get(id);
    if (existing && !existing.playerUids?.includes(user.uid)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    gameRooms.delete(id);
    broadcastToRoom(id, { type: 'room:state', room: null });
    res.json({ ok: true });
  });

  app.post('/api/data/scoreClaims', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const claim = req.body?.claim || req.body;
    if (!claim || claim.uid !== user.uid) return res.status(403).json({ error: 'Forbidden' });
    const claimId = String(claim.id || '').trim();
    const gameType = String(claim.gameType || '').trim();
    const allowedGames = new Set(['pasa_ludo', 'snake_ladder', 'bagh_chal', 'carrom', 'tayal_chal', 'call_break', 'quiz', 'yatra', 'changa_chet', 'dandi_biyo', 'gatti', 'twenty_nine', 'baghchal_puzzle', 'checkers', 'akshar_khel', 'hisab_daud', 'nepal_khoj', 'rang_aakar']);
    if (!/^[A-Za-z0-9_:-]{6,96}$/.test(claimId) || !allowedGames.has(gameType)) {
      return res.status(400).json({ error: 'अमान्य अङ्क दाबी डेटा।' });
    }
    if (scoreClaims.has(claimId)) return res.json({ points: 0 });
    const won = Boolean(claim.won);
    const now = Date.now();
    if (claim.roomId) {
      if (claimId !== `${String(claim.roomId)}_${user.uid}`) {
        return res.status(400).json({ error: 'Invalid score claim id' });
      }
      const room = gameRooms.get(String(claim.roomId));
      if (!room || room.status !== 'finished' || !room.playerUids?.includes(user.uid) || room.gameType !== gameType) {
        return res.status(409).json({ error: 'खेल सकिएपछि मात्र अंक दाबी गर्न मिल्छ।' });
      }
      if (Array.isArray(room.gameState?._forfeitedUids) && room.gameState._forfeitedUids.includes(user.uid)) {
        return res.status(403).json({ error: 'खेल बीचमै छोड्नुभएकोले अङ्क दाबी गर्न मिल्दैन।' });
      }
      const player = room.players?.find((p: any) => p.uid === user.uid);
      const winner = room.players?.find((p: any) => p.uid === room.winnerUid);
      if (!player) return res.status(403).json({ error: 'Player not found' });
      const actualWon = (gameType === 'carrom' || gameType === 'twenty_nine') && winner ? player.seatIndex % 2 === winner.seatIndex % 2 : room.winnerUid === user.uid;
      if (won !== actualWon) return res.status(403).json({ error: 'नतिजा मिलेन।' });
    } else {
      const lastSolo = soloScoreCooldowns.get(user.uid) || 0;
      if (now - lastSolo < 20_000) {
        return res.status(429).json({ error: 'कृपया अङ्क दाबी गर्नुअघि एकछिन पर्खनुहोस्।', points: 0 });
      }
      const dayKey = `${user.uid}:${getNepalDateKey(now)}`;
      const dailyCount = soloScoreDaily.get(dayKey) || 0;
      if (dailyCount >= 20) {
        return res.status(429).json({ error: 'आजको Solo AI अङ्क सीमा पूरा भयो। अनलाइन साथीसँग खेलेर थप अङ्क जित्नुहोस्!', points: 0 });
      }
      soloScoreCooldowns.set(user.uid, now);
      soloScoreDaily.set(dayKey, dailyCount + 1);
    }
    const points = claim.roomId ? (won ? 25 : 5) : (won ? 10 : 2);
    scoreClaims.add(claimId);
    user.totalScore += points;
    if (won) user.wins += 1;
    else user.losses += 1;
    user.gamesPlayed += 1;
    if (won && gameType === 'pasa_ludo') user.ludoWins += 1;
    if (won && gameType === 'bagh_chal') user.baghChalWins += 1;
    if (won && gameType === 'carrom') user.carromWins += 1;
    user.updatedAt = now;
    res.json({ points });
  });

  const canViewLocalStatus = (viewerUid: string, ownerUid: string) => {
    if (viewerUid === ownerUid) return true;
    if (isBlockedBetweenLocal(viewerUid, ownerUid)) return false;
    return Array.from(friendRequests.values()).some(
      (fr) => fr.status === 'accepted' && ((fr.fromUid === viewerUid && fr.toUid === ownerUid) || (fr.toUid === viewerUid && fr.fromUid === ownerUid))
    );
  };

  app.get('/api/statuses', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const now = Date.now();
    for (const [sid, st] of userStatuses.entries()) {
      if (st.expiresAt <= now) userStatuses.delete(sid);
    }
    const items = Array.from(userStatuses.values())
      .filter((st) => st.expiresAt > now && canViewLocalStatus(user.uid, st.uid))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((st) => {
        const author = users.get(st.uid);
        const isMine = st.uid === user.uid;
        return {
          id: st.id,
          uid: st.uid,
          authorName: author?.displayName || author?.username || 'साथी',
          authorUsername: author?.username || '',
          authorAvatarColor: author?.avatarColor || '#059669',
          authorAvatarUrl: author?.avatarUrl || undefined,
          kind: st.kind,
          text: st.text,
          bgCss: st.bgCss,
          mediaUrl: st.kind === 'image' ? `/api/status-media/${encodeURIComponent(st.id)}` : '',
          createdAt: st.createdAt,
          expiresAt: st.expiresAt,
          viewCount: st.viewers.size,
          viewedByMe: isMine ? true : st.viewers.has(user.uid),
          ...(isMine
            ? {
                viewers: Array.from(st.viewers.entries())
                  .sort((a, b) => b[1] - a[1])
                  .map(([vUid, viewedAt]) => {
                    const vu = users.get(vUid);
                    return {
                      uid: vUid,
                      displayName: vu?.displayName || vu?.username || 'साथी',
                      avatarColor: vu?.avatarColor || '#059669',
                      avatarUrl: vu?.avatarUrl || undefined,
                      viewedAt,
                    };
                  }),
              }
            : {}),
        };
      });
    res.json({ items, serverNow: now });
  });

  app.post('/api/statuses', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const now = Date.now();
    const myActive = Array.from(userStatuses.values()).filter((s) => s.uid === user.uid && s.expiresAt > now);
    if (myActive.length >= 10) {
      return res.status(409).json({ error: '२४ घण्टाभित्र अधिकतम १० वटा स्टेटस मात्र राख्न मिल्छ।' });
    }
    const text = String(req.body?.text || '').trim().slice(0, 280);
    if (!text) return res.status(400).json({ error: 'कृपया स्टेटस सन्देश लेख्नुहोस्।' });
    const rawBg = String(req.body?.bgCss || '').trim();
    const bgCss = ALLOWED_STATUS_BGS_LOCAL.has(rawBg) ? rawBg : 'linear-gradient(135deg,#064E3B 0%,#0F766E 52%,#115E59 100%)';
    const id = 'st_' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    const expiresAt = now + 24 * 60 * 60 * 1000;
    userStatuses.set(id, { id, uid: user.uid, kind: 'text', text, bgCss, contentType: '', createdAt: now, expiresAt, viewers: new Map() });
    res.json({ ok: true, item: { id, uid: user.uid, kind: 'text', text, bgCss, mediaUrl: '', createdAt: now, expiresAt, viewCount: 0, viewedByMe: true, viewers: [] } });
  });

  app.get('/api/status-media/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const statusId = safeDecodeUriComponent(req.params.id) || '';
    const st = userStatuses.get(statusId);
    if (!st || st.expiresAt <= Date.now() || !st.buffer) return res.status(404).end();
    if (!canViewLocalStatus(user.uid, st.uid)) return res.status(403).end();
    res.setHeader('Content-Type', st.contentType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(st.buffer);
  });

  app.post('/api/statuses/:id/view', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const statusId = safeDecodeUriComponent(req.params.id) || '';
    const st = userStatuses.get(statusId);
    const now = Date.now();
    if (!st || st.expiresAt <= now) return res.status(404).json({ error: 'स्टेटसको अवधि सकियो वा भेटिएन।' });
    if (st.uid !== user.uid) {
      if (!canViewLocalStatus(user.uid, st.uid)) return res.status(403).json({ error: 'अनुमति छैन।' });
      if (!st.viewers.has(user.uid)) st.viewers.set(user.uid, now);
    }
    res.json({ ok: true });
  });

  app.delete('/api/statuses/:id', (req, res) => {
    const user = (req as any).khelUser as StoredUser;
    const statusId = safeDecodeUriComponent(req.params.id) || '';
    const st = userStatuses.get(statusId);
    if (!st) return res.json({ ok: true });
    if (st.uid !== user.uid) return res.status(403).json({ error: 'आफ्नो स्टेटस मात्र मेटाउन मिल्छ।' });
    userStatuses.delete(statusId);
    res.json({ ok: true });
  });

  // Frontend serving (Vite dev middleware or static dist)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    if (!pathname.startsWith('/ws/') && pathname !== '/api/call-inbox/ws') {
      socket.destroy();
      return;
    }
    let user = getUserFromRequest(req);
    if (!user) {
      const ticket = url.searchParams.get('ticket') || '';
      if (/^[A-Za-z0-9_-]{24,100}$/.test(ticket)) {
        const key = sha256(ticket);
        const rec = wsTickets.get(key);
        wsTickets.delete(key);
        if (rec && rec.expiresAt > Date.now()) {
          user = users.get(rec.uid) ?? null;
        }
      }
    }
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (pathname === '/api/call-inbox/ws') {
        let set = callInboxSockets.get(user.uid);
        if (!set) {
          set = new Set();
          callInboxSockets.set(user.uid, set);
        }
        set.add(ws);
        callPresence.set(user.uid, Date.now());
        const queued = callInbox.get(user.uid) || [];
        callInbox.delete(user.uid);
        ws.send(JSON.stringify({ type: 'call:ready', at: Date.now() }));
        for (const event of queued) {
          try { ws.send(JSON.stringify(event)); } catch {}
        }
        ws.on('message', (data) => {
          try {
            const event = JSON.parse(data.toString());
            if (event?.type === 'call:heartbeat') {
              callPresence.set(user.uid, Date.now());
            }
          } catch {}
        });
        ws.on('close', () => {
          set?.delete(ws);
        });
        return;
      }
      if (pathname === '/ws/g/live') {
        const liveAi = getLiveAi();
        if (!liveAi) {
          try {
            ws.send(JSON.stringify({ type: 'fallback', error: 'GEMINI_API_KEY सेट गरिएको छैन।' }));
          } catch {}
          ws.close();
          return;
        }
        const mode = url.searchParams.get('mode') === 'adult' ? 'adult' : 'child';
        const isChild = mode === 'child';
        const actorKey = isChild ? `gchild:${user.uid}` : user.uid;
        const profile = gAiProfiles.get(user.uid);
        const savedNotes = gAiMemories.get(actorKey) || [];
        const recentHistory = (gAiMessages.get(actorKey) || []).slice(-6);
        const recentSnippet = recentHistory
          .map((m: any) => `${m.senderUid === 'khelghar-ai' ? 'G' : 'प्रयोगकर्ता'}: ${String(m.text || '').slice(0, 100)}`)
          .join('\n');

        const systemInstruction = [
          'तिमी जी (G) हौ — ठ्याक्कै असली नेपाली मान्छेजस्तै हँसिलो र मिल्ने साथी। तिमी अहिले फोनमा साथीसँग प्रत्यक्ष गफ गरिरहेका छौ।',
          'उच्चारण र गति: एकदमै प्रस्ट, शुद्ध र बोलीचालीको नेपाली उच्चारणमा, छरितो सामान्य गतिमा बोल — ढिलो नबोल, रोबोट वा किताबी अनुवादजस्तो नबोल। "अँ भन न!", "ए हो र!", "ल दामी!", "अनि के छ त?" जस्ता स्वाभाविक मान्छेको लवजमा बोल।',
          'लम्बाइ: सधैँ एकदमै छोटो र मीठो बोल — एक पटकमा १ सानो वाक्य (बढीमा ८–१८ शब्द) मात्र! कहिल्यै लामो व्याख्या नदेऊ।',
          isChild
            ? 'यो बच्चा मोड हो। मायालु, रमाइलो र सुरक्षित तरिकाले कुरा गर। निजी ठेगाना/पासवर्ड/फोन नसोध।'
            : `यो वयस्क मोड हो। मिल्ने साथीझैँ सहज र आत्मीय गफ गर।${profile?.preferredName ? ` प्रयोगकर्ताको नाम: ${profile.preferredName}।` : ''}`,
          savedNotes.length ? `सम्झिएका कुरा:\n- ${savedNotes.slice(-6).join('\n- ')}` : '',
          recentSnippet ? `अघिल्लो सन्दर्भ:\n${recentSnippet}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        let liveSession: any = null;
        let closed = false;

        liveAi.live
          .connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
              systemInstruction,
            },
            callbacks: {
              onmessage: (message: any) => {
                if (closed || ws.readyState !== WebSocket.OPEN) return;
                const content = message?.serverContent;
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part?.inlineData?.data) {
                    try {
                      ws.send(JSON.stringify({ type: 'audio', data: part.inlineData.data }));
                    } catch {}
                  }
                }
                if (content?.interrupted) {
                  try {
                    ws.send(JSON.stringify({ type: 'interrupted' }));
                  } catch {}
                }
                if (content?.turnComplete) {
                  try {
                    ws.send(JSON.stringify({ type: 'turnComplete' }));
                  } catch {}
                }
              },
              onerror: (err: any) => {
                if (closed || ws.readyState !== WebSocket.OPEN) return;
                const msg = String(err?.message || err || 'Live voice जडान टुट्यो।').slice(0, 160);
                try {
                  ws.send(JSON.stringify({ type: 'fallback', error: msg }));
                } catch {}
              },
              onclose: () => {
                if (!closed && ws.readyState === WebSocket.OPEN) {
                  try {
                    ws.close();
                  } catch {}
                }
              },
            },
          })
          .then((session) => {
            if (closed || ws.readyState !== WebSocket.OPEN) {
              try { session.close(); } catch {}
              return;
            }
            liveSession = session;
            try {
              ws.send(JSON.stringify({ type: 'ready' }));
            } catch {}
          })
          .catch((err) => {
            if (closed || ws.readyState !== WebSocket.OPEN) return;
            const msg = String(err instanceof Error ? err.message : err || 'Live voice सुरु गर्न सकिएन।').slice(0, 160);
            try {
              ws.send(JSON.stringify({ type: 'fallback', error: msg }));
            } catch {}
            try {
              ws.close();
            } catch {}
          });

        ws.on('message', (rawData) => {
          if (!liveSession) return;
          try {
            const msg = JSON.parse(rawData.toString());
            if (msg?.type === 'audio' && typeof msg.data === 'string' && msg.data) {
              liveSession.sendRealtimeInput({
                audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
              });
            }
          } catch {}
        });

        ws.on('close', () => {
          closed = true;
          try {
            liveSession?.close?.();
          } catch {}
          liveSession = null;
        });
        return;
      }
      if (pathname.startsWith('/ws/chat/')) {
        const chatId = safeDecodeUriComponent(pathname.slice('/ws/chat/'.length));
        if (!chatId) {
          ws.close(1008, 'Invalid chatId');
          return;
        }
        const chat = chats.get(chatId);
        if (!chat || (chat.uid_a !== user.uid && chat.uid_b !== user.uid)) {
          ws.close(1008, 'Forbidden');
          return;
        }
        let set = chatSockets.get(chatId);
        if (!set) {
          set = new Set();
          chatSockets.set(chatId, set);
        }
        set.add(ws);
        ws.send(JSON.stringify({ type: 'connected', room: null, musicState: musicStates.get(chatId) ?? null, at: Date.now() }));
        ws.on('message', (data) => {
          try {
            const event = JSON.parse(data.toString());
            if (event?.type === 'music:control') {
              const allowed = ['play', 'pause', 'seek', 'next', 'prev', 'track', 'volume'];
              const action = String(event.action || '');
              if (!allowed.includes(action)) return;
              const state = {
                type: 'music:control',
                action,
                ...(typeof event.trackIndex === 'number' && Number.isFinite(event.trackIndex) ? { trackIndex: Math.max(0, Math.min(200, Math.floor(event.trackIndex))) } : {}),
                ...(typeof event.positionMs === 'number' && Number.isFinite(event.positionMs) ? { positionMs: Math.max(0, Math.floor(event.positionMs)) } : {}),
                ...(typeof event.playing === 'boolean' ? { playing: event.playing } : {}),
                ...(typeof event.volume === 'number' && Number.isFinite(event.volume) ? { volume: Math.max(0, Math.min(100, event.volume)) } : {}),
                ...(typeof event.sentAt === 'number' && Number.isFinite(event.sentAt) ? { sentAt: Math.floor(event.sentAt) } : {}),
                senderUid: user.uid,
                serverAt: Date.now(),
              };
              musicStates.set(chatId, state);
              broadcastToChat(chatId, state, ws);
            } else if (event?.type === 'chat:typing') {
              broadcastToChat(chatId, { type: 'chat:typing', senderUid: user.uid, typing: Boolean(event.typing) }, ws);
            }
          } catch {}
        });
        ws.on('close', () => {
          set?.delete(ws);
        });
        return;
      }

      const roomId = safeDecodeUriComponent(pathname.slice('/ws/'.length));
      if (!roomId) {
        ws.close(1008, 'Invalid roomId');
        return;
      }
      const room = gameRooms.get(roomId);
      if (!room || !room.playerUids?.includes(user.uid)) {
        ws.close(1008, 'Forbidden');
        return;
      }
      let set = roomSockets.get(roomId);
      if (!set) {
        set = new Set();
        roomSockets.set(roomId, set);
      }
      set.add(ws);
      ws.send(JSON.stringify({ type: 'connected', room, musicState: null, at: Date.now() }));
      ws.on('message', (data) => {
        try {
          const event = JSON.parse(data.toString());
          if (event?.type === 'room:get') {
            ws.send(JSON.stringify({ type: 'room:state', room: gameRooms.get(roomId) ?? null, serverAt: Date.now() }));
          } else if (event?.type === 'room:rtc-signal' || event?.type === 'room:mic-state') {
            const latestRoom = gameRooms.get(roomId);
            const forfeitedList: string[] = Array.isArray(latestRoom?.gameState?._forfeitedUids) ? latestRoom.gameState._forfeitedUids : [];
            if (!latestRoom || latestRoom.status !== 'playing' || !latestRoom.playerUids?.includes(user.uid) || forfeitedList.includes(user.uid)) return;
            if (event.type === 'room:mic-state') {
              broadcastToRoom(roomId, { type: 'room:mic-state', uid: user.uid, micOn: Boolean(event.micOn), serverAt: Date.now() }, ws);
            } else {
              const toUid = String(event.toUid || '').trim();
              const signalType = String(event.signalType || '');
              if (!toUid || toUid === user.uid || !latestRoom.playerUids.includes(toUid) || forfeitedList.includes(toUid) || !['offer', 'answer', 'ice', 'bye'].includes(signalType)) return;
              broadcastToRoom(roomId, {
                type: 'room:rtc-signal',
                fromUid: user.uid,
                toUid,
                signalType,
                payload: event.payload || null,
                serverAt: Date.now(),
              }, ws);
            }
          } else if (event?.type === 'room:chat') {
            const text = String(event.text || '').trim().slice(0, 240);
            if (!text) return;
            const latestRoom = gameRooms.get(roomId);
            const forfeitedList: string[] = Array.isArray(latestRoom?.gameState?._forfeitedUids) ? latestRoom.gameState._forfeitedUids : [];
            if (!latestRoom || !latestRoom.playerUids?.includes(user.uid) || forfeitedList.includes(user.uid)) return;
            const playerObj = Array.isArray(latestRoom?.players) ? latestRoom.players.find((p: any) => p?.uid === user.uid) : null;
            const senderName = String(playerObj?.displayName || playerObj?.username || user.displayName || 'खेलाडी').slice(0, 40);
            broadcastToRoom(roomId, {
              type: 'room:chat',
              id: typeof event.id === 'string' && event.id ? event.id.slice(0, 64) : crypto.randomUUID(),
              roomId,
              senderUid: user.uid,
              senderName,
              text,
            });
          } else if (event?.type === 'room:ping') {
            broadcastToRoom(roomId, {
              type: 'room:ping',
              senderUid: user.uid,
              roomId,
            });
          }
        } catch {}
      });
      ws.on('close', () => {
        set?.delete(ws);
      });
    });
  });

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Chautari Khel Ghar server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
