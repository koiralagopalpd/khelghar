import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ChatMessage,
  ChatThread,
  FriendRequest,
  GameRoom,
  GameType,
  RoomControlMeta,
  RoomPlayer,
  UserProfile,
} from '../types/game';

// Firestore rejects an array directly inside another array. Keep the game
// state shape unchanged in React, and encode only those nested arrays at the
// Firestore boundary. The tagged map is reversible and does not affect the UI.
const FIRESTORE_ARRAY_TAG = '__khelgharArray';

function encodeFirestoreValue(value: unknown, insideArray = false): unknown {
  if (Array.isArray(value)) {
    const items = value.map((item) => encodeFirestoreValue(item, true));
    return insideArray ? { [FIRESTORE_ARRAY_TAG]: items } : items;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      result[key] = encodeFirestoreValue(item, false);
    }
    return result;
  }
  return value;
}

function decodeFirestoreValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeFirestoreValue);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record[FIRESTORE_ARRAY_TAG])) {
      return (record[FIRESTORE_ARRAY_TAG] as unknown[]).map(decodeFirestoreValue);
    }
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(record)) {
      result[key] = decodeFirestoreValue(item);
    }
    return result;
  }
  return value;
}

function decodeGameRoom(id: string, data: Record<string, unknown>): GameRoom {
  return {
    id,
    ...data,
    gameState: decodeFirestoreValue(data.gameState) as Record<string, unknown>,
  } as GameRoom;
}

export const AVATAR_COLORS = [
  '#D97706', // Amber Brass
  '#E11D48', // Crimson Sindoor
  '#059669', // Himalayan Emerald
  '#2563EB', // Royal Indigo
  '#7C3AED', // Deep Plum
  '#EA580C', // Terracotta Copper
];

export function getSortedPair(uidA: string, uidB: string): [string, string] {
  return uidA < uidB ? [uidA, uidB] : [uidB, uidA];
}

export function getPairId(uidA: string, uidB: string): string {
  const [first, second] = getSortedPair(uidA, uidB);
  return `${first}_${second}`;
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

let serverClockOffsetMs = 0;

export function getServerNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        if (!snap.metadata.hasPendingWrites) {
          const updatedMs = toMillis(data.updatedAt);
          if (updatedMs > 0) {
            serverClockOffsetMs = updatedMs - Date.now();
          }
        }
        onData(data);
      } else {
        onData(null);
      }
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export async function createUserProfile(params: {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  avatarColor: string;
}): Promise<UserProfile> {
  const cleanUsername = params.username.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24);
  const usernameLower = cleanUsername.toLowerCase();
  const cleanDisplay = params.displayName.trim().slice(0, 40) || cleanUsername;

  if (cleanUsername.length < 3) {
    throw new Error('Username must be at least 3 characters (letters, numbers, or _).');
  }

  // Check availability first
  const usernameDocRef = doc(db, 'usernames', usernameLower);
  try {
    const existingUsername = await getDoc(usernameDocRef);
    if (existingUsername.exists()) {
      throw new Error(`@${cleanUsername} पहिले नै प्रयोगमा छ। अर्को username रोज्नुहोस्।`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('username')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, `usernames/${usernameLower}`);
  }

  const batch = writeBatch(db);
  const userRef = doc(db, 'users', params.uid);
  const privateRef = doc(db, 'users', params.uid, 'private', 'info');

  const profilePayload: UserProfile = {
    uid: params.uid,
    username: cleanUsername,
    usernameLower,
    displayName: cleanDisplay,
    avatarColor: params.avatarColor,
    totalScore: 0,
    wins: 0,
    losses: 0,
    gamesPlayed: 0,
    ludoWins: 0,
    kaudiWins: 0,
    baghChalWins: 0,
    carromWins: 0,
    isPublicProfile: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(userRef, profilePayload);
  batch.set(privateRef, {
    uid: params.uid,
    email: params.email.slice(0, 160),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(usernameDocRef, {
    uid: params.uid,
    username: cleanUsername,
    displayName: cleanDisplay,
    avatarColor: params.avatarColor,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return profilePayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function updateUserDisplayName(
  uid: string,
  displayName: string,
  avatarColor: string
): Promise<void> {
  const cleanDisplay = displayName.trim().slice(0, 40);
  if (!cleanDisplay) {
    throw new Error('कृपया प्रदर्शन नाम (Display Name) लेख्नुहोस्।');
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanDisplay,
      avatarColor,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export const ONLINE_THRESHOLD_MS = 75_000;

export function isUserOnline(profile: UserProfile | null | undefined, nowMs = getServerNowMs()): boolean {
  if (!profile) return false;
  const lastMs = toMillis(profile.updatedAt);
  if (!lastMs) return false;
  return nowMs - lastMs <= ONLINE_THRESHOLD_MS;
}

export async function touchUserPresence(profile: UserProfile): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      displayName: profile.displayName,
      avatarColor: profile.avatarColor,
      isPublicProfile: profile.isPublicProfile,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical background presence heartbeat
  }
}

export async function findUserByUsername(usernameInput: string): Promise<UserProfile | null> {
  const cleaned = usernameInput.trim().replace(/^@/, '').toLowerCase();
  if (!cleaned || !/^[a-z0-9_]{3,24}$/.test(cleaned)) {
    return null;
  }

  const path = `usernames/${cleaned}`;
  try {
    const idxSnap = await getDoc(doc(db, 'usernames', cleaned));
    if (!idxSnap.exists()) return null;
    const { uid } = idxSnap.data() as { uid: string };
    return await getUserProfile(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeLeaderboard(
  onData: (players: UserProfile[]) => void
): Unsubscribe {
  const path = 'users';
  const q = query(
    collection(db, 'users'),
    where('isPublicProfile', '==', true),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: UserProfile[] = snap.docs
        .map((d) => d.data() as UserProfile)
        .sort((a, b) => b.totalScore - a.totalScore)
        .slice(0, 20);
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

// Friend Requests & Friends
export function subscribeFriendRequests(
  uid: string,
  onData: (requests: FriendRequest[]) => void
): Unsubscribe {
  const path = 'friendRequests';
  const q = query(
    collection(db, 'friendRequests'),
    where('participants', 'array-contains', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FriendRequest, 'id'>),
      }));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function sendFriendRequest(
  fromUser: UserProfile,
  toUser: UserProfile
): Promise<void> {
  if (fromUser.uid === toUser.uid) {
    throw new Error('आफैलाई फ्रेन्ड रिक्वेस्ट पठाउन मिल्दैन।');
  }
  const requestId = getPairId(fromUser.uid, toUser.uid);
  const ref = doc(db, 'friendRequests', requestId);
  const path = `friendRequests/${requestId}`;

  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'friendRequests'),
        where('participants', 'array-contains', fromUser.uid)
      )
    );
    const existingDoc = existingSnap.docs.find((d) => d.id === requestId);
    if (existingDoc) {
      const data = existingDoc.data() as FriendRequest;
      if (data.status === 'accepted') {
        throw new Error('तपाईंहरू पहिले नै साथी हुनुहुन्छ।');
      }
      if (data.status === 'pending') {
        throw new Error('फ्रेन्ड रिक्वेस्ट पहिले नै पठाइएको छ।');
      }
      // If previously declined, delete before creating a fresh request
      await deleteDoc(ref);
    }

    await setDoc(ref, {
      fromUid: fromUser.uid,
      fromUsername: fromUser.username,
      fromDisplayName: fromUser.displayName,
      toUid: toUser.uid,
      toUsername: toUser.username,
      toDisplayName: toUser.displayName,
      participants: [fromUser.uid, toUser.uid],
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && (error.message.includes('साथी') || error.message.includes('पठाइएको'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function respondFriendRequest(
  requestId: string,
  decision: 'accepted' | 'declined'
): Promise<void> {
  const path = `friendRequests/${requestId}`;
  try {
    await updateDoc(doc(db, 'friendRequests', requestId), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeFriendRequest(requestId: string): Promise<void> {
  const path = `friendRequests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'friendRequests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// 1-on-1 Direct Chat
export async function ensureChatThread(uidA: string, uidB: string): Promise<string> {
  const participants = getSortedPair(uidA, uidB);
  const chatId = `${participants[0]}_${participants[1]}`;
  const chatRef = doc(db, 'chats', chatId);
  const path = `chats/${chatId}`;

  try {
    const existingChats = await getDocs(
      query(
        collection(db, 'chats'),
        where('participants', 'array-contains', uidA)
      )
    );
    const chatExists = existingChats.docs.some((d) => d.id === chatId);
    if (!chatExists) {
      await setDoc(chatRef, {
        participants,
        lastMessage: '',
        lastSenderUid: '',
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return chatId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export async function fetchRecentThreadMessages(chatId: string, uid: string): Promise<ChatMessage[]> {
  try {
    const q = query(
      collection(db, 'chats', chatId, 'messages'),
      where('participants', 'array-contains', uid),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatMessage, 'id'>),
      }))
      .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
  } catch {
    return [];
  }
}

export function subscribeChatMessages(
  chatId: string,
  uid: string,
  onData: (messages: ChatMessage[]) => void
): Unsubscribe {
  const path = `chats/${chatId}/messages`;
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    where('participants', 'array-contains', uid),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const msgs: ChatMessage[] = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }))
        .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onData(msgs);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeMyChats(
  uid: string,
  onData: (threads: ChatThread[]) => void
): Unsubscribe {
  const path = 'chats';
  const q = query(
    collection(db, 'chats'),
    where('participants', 'array-contains', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatThread, 'id'>),
        }))
        .sort((a, b) => toMillis(b.lastMessageAt) - toMillis(a.lastMessageAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function sendChatMessage(params: {
  sender: UserProfile;
  recipientUid: string;
  text: string;
  inviteRoomId?: string;
  inviteGameType?: string;
}): Promise<void> {
  const participants = getSortedPair(params.sender.uid, params.recipientUid);
  const chatId = await ensureChatThread(params.sender.uid, params.recipientUid);
  const cleanText = params.text.trim().slice(0, 500);
  if (!cleanText) return;

  // Inverted timestamp with '0_' prefix so newest messages always sort FIRST in doc-ID order
  const invTs = String(Math.max(0, 9_999_999_999_999 - Date.now())).padStart(13, '0');
  const msgId = `0_${invTs}_${Math.random().toString(36).slice(2, 8)}`;
  const batch = writeBatch(db);
  const chatRef = doc(db, 'chats', chatId);
  const msgRef = doc(db, 'chats', chatId, 'messages', msgId);

  batch.set(msgRef, {
    senderUid: params.sender.uid,
    senderName: params.sender.displayName.slice(0, 40),
    participants,
    text: cleanText,
    inviteRoomId: (params.inviteRoomId || '').slice(0, 64),
    inviteGameType: (params.inviteGameType || '').slice(0, 32),
    createdAt: serverTimestamp(),
  });

  batch.update(chatRef, {
    lastMessage: cleanText,
    lastSenderUid: params.sender.uid,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `chats/${chatId}/messages/${msgId}`);
  }
}

export async function sendInGameChatBurst(params: {
  sender: UserProfile;
  room: GameRoom;
  text: string;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 120);
  if (!cleanText) return;
  const recipients = params.room.players.filter((p) => p.uid !== params.sender.uid);
  await Promise.all(
    recipients.map((recipient) =>
      sendChatMessage({
        sender: params.sender,
        recipientUid: recipient.uid,
        text: cleanText,
        inviteRoomId: params.room.id,
        inviteGameType: 'INGAME',
      }).catch(() => {})
    )
  );
}

// Multiplayer Game Rooms
function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export async function createGameRoom(params: {
  host: UserProfile;
  gameType: GameType;
  maxPlayers: number;
  isPublic: boolean;
  initialGameState: Record<string, unknown>;
}): Promise<GameRoom> {
  const roomCode = generateRoomCode();
  const roomRef = doc(db, 'rooms', roomCode);

  const hostPlayer: RoomPlayer = {
    uid: params.host.uid,
    username: params.host.username,
    displayName: params.host.displayName,
    avatarColor: params.host.avatarColor,
    seatIndex: 0,
  };

  const payload = {
    roomCode,
    gameType: params.gameType,
    hostUid: params.host.uid,
    hostName: params.host.displayName.slice(0, 40),
    status: 'waiting' as const,
    maxPlayers: Math.min(4, Math.max(2, params.maxPlayers)),
    playerUids: [params.host.uid],
    players: [hostPlayer],
    currentTurnSeat: 0,
    winnerUid: '',
    winnerName: '',
    isPublic: params.isPublic,
    moveCount: 0,
    gameState: encodeFirestoreValue(params.initialGameState),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(roomRef, payload);
    return { id: roomCode, ...payload, gameState: params.initialGameState };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${roomCode}`);
  }
}

export async function joinGameRoomByCode(
  roomCodeInput: string,
  player: UserProfile
): Promise<GameRoom> {
  const roomCode = roomCodeInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!roomCode || roomCode.length < 4) {
    throw new Error('कृपया सही Room Code लेख्नुहोस्।');
  }

  const roomRef = doc(db, 'rooms', roomCode);
  const path = `rooms/${roomCode}`;

  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      throw new Error('यो Room Code फेला परेन।');
    }
    const room = decodeGameRoom(snap.id, snap.data() as Record<string, unknown>);

    if (room.playerUids.includes(player.uid)) {
      return room;
    }

    if (room.status !== 'waiting') {
      throw new Error('यो खेल पहिले नै सुरु भइसकेको छ।');
    }

    if (room.playerUids.length >= room.maxPlayers) {
      throw new Error('यो रुम भरिइसकेको छ।');
    }

    const nextSeat = room.players.length;
    const newPlayer: RoomPlayer = {
      uid: player.uid,
      username: player.username,
      displayName: player.displayName,
      avatarColor: player.avatarColor,
      seatIndex: nextSeat,
    };

    const nextPlayerUids = [...room.playerUids, player.uid];
    const nextPlayers = [...room.players, newPlayer];

    await updateDoc(roomRef, {
      playerUids: nextPlayerUids,
      players: nextPlayers,
      updatedAt: serverTimestamp(),
    });

    return {
      ...room,
      playerUids: nextPlayerUids,
      players: nextPlayers,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Room') ||
        error.message.includes('सुरु') ||
        error.message.includes('भरि') ||
        error.message.includes('फेला'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function startGameRoom(
  roomId: string,
  initialGameState: Record<string, unknown>
): Promise<void> {
  const path = `rooms/${roomId}`;
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      status: 'playing',
      currentTurnSeat: 0,
      gameState: encodeFirestoreValue(initialGameState),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitRoomMove(params: {
  roomId: string;
  moveCount: number;
  currentTurnSeat: number;
  gameState: Record<string, unknown>;
  winnerUid?: string;
  winnerName?: string;
}): Promise<void> {
  const path = `rooms/${params.roomId}`;
  const isFinished = Boolean(params.winnerUid);
  try {
    await updateDoc(doc(db, 'rooms', params.roomId), {
      status: isFinished ? 'finished' : 'playing',
      currentTurnSeat: params.currentTurnSeat,
      winnerUid: params.winnerUid || '',
      winnerName: (params.winnerName || '').slice(0, 40),
      moveCount: params.moveCount,
      gameState: encodeFirestoreValue(params.gameState),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Permanently remove a game room. Used by the dashboard Dismiss action.
export async function deleteGameRoom(roomId: string): Promise<void> {
  const path = `rooms/${roomId}`;
  const roomRef = doc(db, 'rooms', roomId);
  try {
    await deleteDoc(roomRef);
    // Confirm against the server, not the optimistic local snapshot. This
    // prevents the dashboard from claiming success while a delete is pending
    // offline or was rejected by the deployed Firestore rules.
    const confirmed = await getDocFromServer(roomRef);
    if (confirmed.exists()) {
      throw new Error('Firestore ले Room Delete पुष्टि गरेन। कृपया पुनः प्रयास गर्नुहोस्।');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteWaitingRoom(roomId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'rooms', roomId));
  } catch {
    // Ignore if already started or removed
  }
}

export async function updateRoomControl(params: {
  room: GameRoom;
  control: RoomControlMeta;
  statusOverride?: 'playing' | 'finished';
}): Promise<void> {
  const path = `rooms/${params.room.id}`;
  const roomRef = doc(db, 'rooms', params.room.id);

  const attemptWrite = async (targetRoom: GameRoom) => {
    const nextGameState: Record<string, unknown> = {
      ...(targetRoom.gameState || {}),
      _roomControl: params.control,
    };
    await updateDoc(roomRef, {
      status: params.statusOverride ?? targetRoom.status,
      currentTurnSeat: targetRoom.currentTurnSeat,
      winnerUid: targetRoom.winnerUid || '',
      winnerName: targetRoom.winnerName || '',
      moveCount: targetRoom.moveCount + 1,
      gameState: encodeFirestoreValue(nextGameState),
      updatedAt: serverTimestamp(),
    });
  };

  try {
    await attemptWrite(params.room);
  } catch (firstErr) {
    try {
      const snap = await getDocFromServer(roomRef);
      if (snap.exists()) {
        const latest = decodeGameRoom(snap.id, snap.data() as Record<string, unknown>);
        if (latest.status === 'playing') {
          await attemptWrite(latest);
          return;
        }
      }
      handleFirestoreError(firstErr, OperationType.UPDATE, path);
    } catch (retryErr) {
      handleFirestoreError(retryErr, OperationType.UPDATE, path);
    }
  }
}

export async function leaveGameRoom(room: GameRoom, uid: string): Promise<void> {
  const path = `rooms/${room.id}`;
  try {
    if (room.hostUid === uid && room.status === 'waiting') {
      await deleteDoc(doc(db, 'rooms', room.id));
      return;
    }
    if (room.status === 'waiting' && room.playerUids.includes(uid)) {
      const nextUids = room.playerUids.filter((id) => id !== uid);
      const nextPlayers = room.players
        .filter((p) => p.uid !== uid)
        .map((p, idx) => ({ ...p, seatIndex: idx }));
      await updateDoc(doc(db, 'rooms', room.id), {
        playerUids: nextUids,
        players: nextPlayers,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeRoom(
  roomId: string,
  onData: (room: GameRoom | null) => void
): Unsubscribe {
  const path = `rooms/${roomId}`;
  return onSnapshot(
    doc(db, 'rooms', roomId),
    (snap) => {
      onData(snap.exists() ? decodeGameRoom(snap.id, snap.data() as Record<string, unknown>) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export async function getRoomById(roomId: string): Promise<GameRoom | null> {
  const path = `rooms/${roomId}`;
  try {
    // Room-control decisions must use the authoritative server state rather
    // than a potentially stale offline cache.
    const snap = await getDocFromServer(doc(db, 'rooms', roomId));
    if (!snap.exists()) return null;
    return decodeGameRoom(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeMyActiveRooms(
  uid: string,
  onData: (rooms: GameRoom[]) => void
): Unsubscribe {
  const path = 'rooms';
  const q = query(
    collection(db, 'rooms'),
    where('playerUids', 'array-contains', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          ...decodeGameRoom(d.id, d.data() as Record<string, unknown>),
        }))
        .filter((r) => {
          if (r.status !== 'playing' && r.status !== 'waiting') return false;
          const ctrl = (r.gameState as Record<string, unknown> | undefined)?._roomControl as
            | RoomControlMeta
            | undefined;
          return ctrl?.phase !== 'dismissed';
        })
        .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribePublicWaitingRooms(
  onData: (rooms: GameRoom[]) => void
): Unsubscribe {
  const path = 'rooms';
  const q = query(
    collection(db, 'rooms'),
    where('isPublic', '==', true),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({
          ...decodeGameRoom(d.id, d.data() as Record<string, unknown>),
        }))
        .filter((r) => r.status === 'waiting')
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        .slice(0, 15);
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function recordMatchResult(params: {
  uid: string;
  gameType: GameType;
  won: boolean;
  roomId?: string;
}): Promise<number> {
  const points = params.won ? 25 : 5;
  const userRef = doc(db, 'users', params.uid);

  try {
    if (params.roomId) {
      const claimId = `${params.roomId}_${params.uid}`;
      const claimRef = doc(db, 'scoreClaims', claimId);
      const existingClaims = await getDocs(
        query(collection(db, 'scoreClaims'), where('uid', '==', params.uid))
      );
      if (existingClaims.docs.some((d) => d.id === claimId)) {
        return 0;
      }
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) return 0;
      const cur = userSnap.data() as UserProfile;

      const batch = writeBatch(db);
      batch.set(claimRef, {
        roomId: params.roomId,
        uid: params.uid,
        gameType: params.gameType,
        won: params.won,
        pointsAwarded: points,
        createdAt: serverTimestamp(),
      });
      batch.update(userRef, {
        totalScore: cur.totalScore + points,
        wins: cur.wins + (params.won ? 1 : 0),
        losses: cur.losses + (params.won ? 0 : 1),
        gamesPlayed: cur.gamesPlayed + 1,
        ludoWins: cur.ludoWins + (params.won && params.gameType === 'pasa_ludo' ? 1 : 0),
        kaudiWins: cur.kaudiWins + (params.won && params.gameType === 'kaudi_ludo' ? 1 : 0),
        baghChalWins: cur.baghChalWins + (params.won && params.gameType === 'bagh_chal' ? 1 : 0),
        carromWins: cur.carromWins + (params.won && params.gameType === 'carrom' ? 1 : 0),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return points;
    }

    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return 0;
    const cur = userSnap.data() as UserProfile;
    await updateDoc(userRef, {
      totalScore: cur.totalScore + points,
      wins: cur.wins + (params.won ? 1 : 0),
      losses: cur.losses + (params.won ? 0 : 1),
      gamesPlayed: cur.gamesPlayed + 1,
      ludoWins: cur.ludoWins + (params.won && params.gameType === 'pasa_ludo' ? 1 : 0),
      kaudiWins: cur.kaudiWins + (params.won && params.gameType === 'kaudi_ludo' ? 1 : 0),
      baghChalWins: cur.baghChalWins + (params.won && params.gameType === 'bagh_chal' ? 1 : 0),
      carromWins: cur.carromWins + (params.won && params.gameType === 'carrom' ? 1 : 0),
      updatedAt: serverTimestamp(),
    });
    return points;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function getFriendsProfiles(
  requests: FriendRequest[],
  myUid: string
): Promise<UserProfile[]> {
  const accepted = requests.filter((r) => r.status === 'accepted');
  const friendUids = accepted.map((r) => (r.fromUid === myUid ? r.toUid : r.fromUid));
  const uniqueUids = Array.from(new Set(friendUids));
  const profiles: UserProfile[] = [];
  for (const uid of uniqueUids) {
    const p = await getUserProfile(uid);
    if (p) profiles.push(p);
  }
  return profiles;
}

export async function fetchAllPublicUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(
      collection(db, 'users'),
      where('isPublicProfile', '==', true),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => b.totalScore - a.totalScore)
      .slice(0, 30);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
