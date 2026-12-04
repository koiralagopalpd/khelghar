import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudflareUser, onCloudflareAuthStateChanged } from './lib/cloudflareAuth';
import {
  Bot,
  Check,
  Clock,
  Gamepad2,
  MessageSquare,
  PauseCircle,
  Play,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  deleteGameRoom,
  deleteWaitingRoom,
  fetchRecentThreadMessages,
  getPairId,
  getRoomById,
  getServerNowMs,
  getUserProfile,
  isUserOnline,
  joinGameRoomByCode,
  leaveGameRoom,
  sendChatMessage,
  sendInGameChatBurst,
  sendGroupRoomChat,
  startGameRoom,
  subscribeChatMessages,
  subscribeFriendRequests,
  subscribeMyActiveRooms,
  subscribeMyChats,
  subscribePublicWaitingRooms,
  subscribeRoom,
  subscribeUserProfile,
  toMillis,
  touchUserPresence,
  updateRoomControl,
  updateGameRoom,
} from './lib/cloudflareService';
import {
  clearActiveSession,
  loadActiveSession,
  saveActiveSession,
} from './lib/sessionStorage';
import { soundFX } from './lib/sound';
import {
  ChatThread,
  FriendRequest,
  GAMES_CATALOG,
  GameRoom,
  GameType,
  PlayMode,
  RoomControlMeta,
  RoomInviteMeta,
  UserProfile,
} from './types/game';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProfileModal } from './components/AuthProfileModal';
import { SocialDrawer } from './components/SocialDrawer';
import { GameLobbyModal, buildRoomInitialState } from './components/GameLobbyModal';
import { PasaLudoGame } from './components/games/PasaLudoGame';
import { KaudiLudoGame } from './components/games/KaudiLudoGame';
import { BaghChalGame } from './components/games/BaghChalGame';
import { CarromGame } from './components/games/CarromGame';
import { TayalChalGame } from './components/games/TayalChalGame';
import { JourneyGame } from './components/games/JourneyGame';

function getRoomControl(room: GameRoom | null | undefined): RoomControlMeta | null {
  if (!room?.gameState || typeof room.gameState !== 'object') return null;
  const ctrl = (room.gameState as Record<string, unknown>)._roomControl;
  if (!ctrl || typeof ctrl !== 'object') return null;
  return ctrl as RoomControlMeta;
}

function getRoomInvite(room: GameRoom | null | undefined): RoomInviteMeta | null {
  if (!room?.gameState || typeof room.gameState !== 'object') return null;
  const inv = (room.gameState as Record<string, unknown>)._invite;
  if (!inv || typeof inv !== 'object') return null;
  return inv as RoomInviteMeta;
}

interface OutgoingChallenge {
  roomId: string;
  gameType: GameType;
  targetUser: UserProfile;
  expiresAtMs: number;
  keepRoomOnTimeout?: boolean;
}

interface IncomingChallenge {
  room: GameRoom;
  fromUid: string;
  fromName: string;
  expiresAtMs: number;
}

interface ReopenWaiting {
  room: GameRoom;
  targetName: string;
  expiresAtMs: number;
  minMoveCount: number;
}

function GameShell() {
  const [authUser, setAuthUser] = useState<CloudflareUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [publicRooms, setPublicRooms] = useState<GameRoom[]>([]);
  const [myActiveRooms, setMyActiveRooms] = useState<GameRoom[]>([]);

  const [savedInitialSession] = useState(() => loadActiveSession());
  const [activeGame, setActiveGame] = useState<GameType | null>(
    () => (savedInitialSession?.playMode === 'ai' ? savedInitialSession.activeGame : null)
  );
  const [playMode, setPlayMode] = useState<PlayMode>(
    () => savedInitialSession?.playMode ?? 'ai'
  );
  const [activeRoom, setActiveRoom] = useState<GameRoom | null>(null);
  const [pendingRoomId, setPendingRoomId] = useState<string | null>(
    () => (savedInitialSession?.playMode === 'online' ? savedInitialSession.activeRoomId : null)
  );
  const [authRefreshTick, setAuthRefreshTick] = useState(0);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showSocialDrawer, setShowSocialDrawer] = useState(() => {
    // G CHAUTARI opens directly into Messenger. A restored active game remains in the foreground.
    if (savedInitialSession?.activeGame) return false;
    return true;
  });
  const [showLobbyModal, setShowLobbyModal] = useState(false);
  const [gameChoice, setGameChoice] = useState<GameType | null>(null);
  const [selectedGameForSocial, setSelectedGameForSocial] = useState<GameType | null>(null);
  const [muted, setMuted] = useState(() => soundFX.isMuted());

  const [outgoingChallenge, setOutgoingChallenge] = useState<OutgoingChallenge | null>(() => {
    try {
      const raw = localStorage.getItem('khelghar.outgoingChallenge');
      return raw ? JSON.parse(raw) as OutgoingChallenge : null;
    } catch { return null; }
  });
  const [incomingChallenge, setIncomingChallenge] = useState<IncomingChallenge | null>(null);
  const [showExitChoiceModal, setShowExitChoiceModal] = useState(false);
  const [reopenWaitingRoom, setReopenWaitingRoom] = useState<ReopenWaiting | null>(null);
  const [exitDecisionBusy, setExitDecisionBusy] = useState(false);
  const [reopenDecisionBusy, setReopenDecisionBusy] = useState(false);
  const [toastBanner, setToastBanner] = useState<{ text: string; tone: 'info' | 'warn' | 'success' } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [chatBubbles, setChatBubbles] = useState<Record<string, string>>({});
  const [groupRoomMessages, setGroupRoomMessages] = useState<Array<{id:string;senderUid:string;senderName:string;text:string;createdAt:number}>>([]);
  const [showGroupRoomChat, setShowGroupRoomChat] = useState(false);
  const [groupRoomChatDraft, setGroupRoomChatDraft] = useState('');
  const groupChatLongPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const seenChatMsgIdsRef = useRef<Set<string>>(new Set());
  const lastSeenThreadAtRef = useRef<Record<string, number>>({});
  const threadsInitializedRef = useRef(false);
  const bubbleTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const outgoingHandledRef = useRef<string | null>(null);
  const reopenHandledRef = useRef<string | null>(null);
  const previousActiveGameRef = useRef<GameType | null>(activeGame);
  const autoPausedExitKeyRef = useRef<string | null>(null);
  const autoExpiredReopenKeyRef = useRef<string | null>(null);
  const lastRoomControlPhaseRef = useRef<string | null>(null);
  const exitLocalDeadlinesRef = useRef<Record<string, number>>({});
  const reopenLocalDeadlinesRef = useRef<Record<string, number>>({});

  // Whenever a game ends, returns to paused state, or is dismissed, land back on Messenger.
  useEffect(() => {
    const previous = previousActiveGameRef.current;
    previousActiveGameRef.current = activeGame;
    if (previous && !activeGame && profile) setShowSocialDrawer(true);
  }, [activeGame, profile?.uid]);

  const showToast = useCallback((text: string, tone: 'info' | 'warn' | 'success' = 'info') => {
    setToastBanner({ text, tone });
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("incomingCall")) setShowSocialDrawer(true);
  }, []);

  useEffect(() => {
    try {
      if (showSocialDrawer) localStorage.setItem('khelghar.social.open', '1');
      else localStorage.removeItem('khelghar.social.open');
    } catch {}
  }, [showSocialDrawer]);

  // Android/browser Back closes the open drawer first instead of leaving the site.
  useEffect(() => {
    if (!showSocialDrawer) return;
    window.history.pushState({ ...(window.history.state || {}), khelgharSocialDrawer: true }, '');
    const handleBack = () => {
      let currentTab = 'friends';
      try { currentTab = localStorage.getItem('khelghar.social.tab') || 'friends'; } catch {}
      if (currentTab === 'chat') {
        window.dispatchEvent(new Event('khelghar-social-back'));
        window.history.pushState({ ...(window.history.state || {}), khelgharSocialDrawer: true }, '');
        return;
      }
      window.history.pushState({ ...(window.history.state || {}), khelgharSocialDrawer: true }, '');
    };
    window.addEventListener('popstate', handleBack);
    return () => {
      window.removeEventListener('popstate', handleBack);
      if (window.history.state?.khelgharSocialDrawer) window.history.back();
    };
  }, [showSocialDrawer]);

  useEffect(() => {
    try {
      if (outgoingChallenge) localStorage.setItem('khelghar.outgoingChallenge', JSON.stringify(outgoingChallenge));
      else localStorage.removeItem('khelghar.outgoingChallenge');
    } catch {}
  }, [outgoingChallenge]);

  // Reconcile a challenge restored after refresh with the authoritative room.
  useEffect(() => {
    if (!profile || !outgoingChallenge) return;
    let cancelled = false;
    void (async () => {
      try {
        const room = await getRoomById(outgoingChallenge.roomId);
        const invite = getRoomInvite(room);
        if (!room || room.hostUid !== profile.uid || room.status !== 'waiting' || !invite || (invite as any).cancelled || invite.toUid !== outgoingChallenge.targetUser.uid) {
          if (!cancelled) setOutgoingChallenge(null);
          return;
        }
        if (!cancelled) setOutgoingChallenge((current) => current?.roomId === room.id ? { ...current, expiresAtMs: invite.expiresAtMs || current.expiresAtMs } : current);
      } catch {
        // Keep the persisted challenge during a temporary network failure.
      }
    })();
    return () => { cancelled = true; };
  }, [profile?.uid, outgoingChallenge?.roomId]);

  useEffect(() => {
    if (!toastBanner) return;
    const t = setTimeout(() => setToastBanner(null), 5000);
    return () => clearTimeout(t);
  }, [toastBanner]);

  const triggerBubble = useCallback((uidKey: string, text: string) => {
    if (!uidKey || !text) return;
    setChatBubbles((prev) => ({ ...prev, [uidKey]: text }));
    if (bubbleTimersRef.current[uidKey]) {
      clearTimeout(bubbleTimersRef.current[uidKey]);
    }
    bubbleTimersRef.current[uidKey] = setTimeout(() => {
      setChatBubbles((prev) => {
        const copy = { ...prev };
        delete copy[uidKey];
        return copy;
      });
    }, 4500);
  }, []);

  const activeControl = useMemo(() => getRoomControl(activeRoom), [activeRoom]);

  // Incoming Call-Style Popups visible ANYWHERE in the app (Dashboard, Lobby, Drawer, AI, or Board)
  const incomingExitRoom = useMemo(() => {
    if (!profile) return null;
    const isIncomingExitForMe = (r: GameRoom | null | undefined) => {
      if (!r || r.status !== 'playing') return false;
      const ctrl = getRoomControl(r);
      return (
        ctrl?.phase === 'exit_pending' &&
        Boolean(ctrl.exitRequestedByUid) &&
        ctrl.exitRequestedByUid !== profile.uid
      );
    };
    if (isIncomingExitForMe(activeRoom)) return activeRoom!;
    return myActiveRooms.find(isIncomingExitForMe) ?? null;
  }, [activeRoom, myActiveRooms, profile]);

  const activeExitPendingRoom = useMemo(() => {
    if (activeRoom && activeRoom.status === 'playing' && activeControl?.phase === 'exit_pending') {
      return activeRoom;
    }
    return incomingExitRoom;
  }, [activeRoom, activeControl?.phase, incomingExitRoom]);

  const incomingReopenRoom = useMemo(() => {
    if (!profile) return null;
    const isIncomingReopenForMe = (r: GameRoom | null | undefined) => {
      if (!r || r.status !== 'playing') return false;
      const ctrl = getRoomControl(r);
      return (
        ctrl?.phase === 'reopen_pending' &&
        Boolean(ctrl.reopenRequestedByUid) &&
        ctrl.reopenRequestedByUid !== profile.uid
      );
    };
    if (isIncomingReopenForMe(activeRoom)) return activeRoom!;
    return myActiveRooms.find(isIncomingReopenForMe) ?? null;
  }, [activeRoom, myActiveRooms, profile]);

  // Anchor a clean local 45s deadline per exit_pending event (immune to phone clock skew)
  useEffect(() => {
    if (!activeExitPendingRoom) return;
    const ctrl = getRoomControl(activeExitPendingRoom);
    if (ctrl?.phase !== 'exit_pending') return;
    const key = `${activeExitPendingRoom.id}_${ctrl.exitExpiresAtMs ?? activeExitPendingRoom.moveCount}`;
    if (!exitLocalDeadlinesRef.current[key]) {
      const serverRem = ctrl.exitExpiresAtMs ? ctrl.exitExpiresAtMs - getServerNowMs() : 45_000;
      const bounded = serverRem > 0 && serverRem <= 46_000 ? serverRem : 45_000;
      exitLocalDeadlinesRef.current[key] = Date.now() + bounded;
    }
  }, [activeExitPendingRoom]);

  // Anchor local 45s deadline for incoming reopen_pending event
  useEffect(() => {
    if (!incomingReopenRoom) return;
    const ctrl = getRoomControl(incomingReopenRoom);
    if (ctrl?.phase !== 'reopen_pending') return;
    const key = `${incomingReopenRoom.id}_${ctrl.reopenExpiresAtMs ?? incomingReopenRoom.moveCount}`;
    if (!reopenLocalDeadlinesRef.current[key]) {
      const serverRem = ctrl.reopenExpiresAtMs ? ctrl.reopenExpiresAtMs - getServerNowMs() : 45_000;
      const bounded = serverRem > 0 && serverRem <= 46_000 ? serverRem : 45_000;
      reopenLocalDeadlinesRef.current[key] = Date.now() + bounded;
    }
  }, [incomingReopenRoom]);

  // 1-second ticker whenever a 45s timer is active
  const needsCountdownTick = Boolean(
    outgoingChallenge ||
      incomingChallenge ||
      activeExitPendingRoom ||
      reopenWaitingRoom ||
      incomingReopenRoom
  );
  useEffect(() => {
    if (!needsCountdownTick) return;
    setNowTick(Date.now());
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [needsCountdownTick]);

  // Persist active session across refresh & browser backgrounding ONLY while truly playing
  useEffect(() => {
    const syncSession = () => {
      if (pendingRoomId) return;
      const isOnlineActive =
        playMode === 'online' &&
        activeRoom &&
        activeRoom.status === 'playing' &&
        (!activeControl || activeControl.phase === 'active');
      if (activeGame && (playMode === 'ai' || isOnlineActive)) {
        saveActiveSession({
          activeGame,
          playMode,
          activeRoomId: activeRoom?.id ?? null,
        });
      } else {
        clearActiveSession();
      }
    };
    syncSession();
    window.addEventListener('pagehide', syncSession);
    document.addEventListener('visibilitychange', syncSession);
    return () => {
      window.removeEventListener('pagehide', syncSession);
      document.removeEventListener('visibilitychange', syncSession);
    };
  }, [activeGame, playMode, activeRoom, activeControl, pendingRoomId]);

  // Session-based presence heartbeat. Do not mark the user offline merely
  // because the tab becomes hidden or the user navigates between app screens.
  // Browsers may throttle timers in the background, so the server-side online
  // window is deliberately longer than the heartbeat interval.
  useEffect(() => {
    if (!profile) return;
    let stopped = false;
    const beat = () => {
      if (!stopped && navigator.onLine) void touchUserPresence(profile);
    };
    beat();
    const interval = window.setInterval(beat, 20_000);
    const onOnline = () => beat();
    const onVisible = () => {
      if (document.visibilityState === 'visible') beat();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [profile?.uid]);

  // Auth listener
  useEffect(() => {
    const unsub = onCloudflareAuthStateChanged((user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setFriendRequests([]);
        setChatThreads([]);
        setPublicRooms([]);
        setMyActiveRooms([]);
        setActiveRoom(null);
        setActiveGame(null);
        setOutgoingChallenge(null);
        setIncomingChallenge(null);
        threadsInitializedRef.current = false;
        lastSeenThreadAtRef.current = {};
      }
    });
    return () => unsub();
  }, []);

  // Cloudflare data listeners (only attached when authenticated & email verified)
  useEffect(() => {
    if (!authReady || !authUser) return;
    if (!authUser.emailVerified) {
      setShowAuthModal(true);
      return;
    }

    let promptedOnce = false;
    const unsubProfile = subscribeUserProfile(authUser.uid, (prof) => {
      setProfile(prof);
      if (!prof && !promptedOnce) {
        promptedOnce = true;
        setShowAuthModal(true);
      }
    });
    const unsubFriends = subscribeFriendRequests(authUser.uid, setFriendRequests);
    const unsubRooms = subscribePublicWaitingRooms(setPublicRooms);

    // Restore saved online room ONLY on page refresh if it is still actively playing
    if (pendingRoomId) {
      getRoomById(pendingRoomId)
        .then((rm) => {
          setPendingRoomId(null);
          if (rm && rm.status === 'playing' && rm.playerUids.includes(authUser.uid)) {
            const ctrl = getRoomControl(rm);
            if (ctrl?.phase && ctrl.phase !== 'active') {
              clearActiveSession();
              return;
            }
            lastRoomControlPhaseRef.current = ctrl?.phase ?? 'active';
            setActiveRoom(rm);
            setPlayMode('online');
            setActiveGame(rm.gameType);
          } else {
            clearActiveSession();
          }
        })
        .catch(() => setPendingRoomId(null));
    }

    // Track user's unresolved rooms; incoming exit_pending & reopen_pending pop up directly over any screen
    const unsubMyActive = subscribeMyActiveRooms(authUser.uid, (myRooms) => {
      setMyActiveRooms(myRooms);
    });

    return () => {
      unsubProfile();
      unsubFriends();
      unsubRooms();
      unsubMyActive();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, authUser, authRefreshTick]);

  // Listen to my chat threads for instant incoming Challenges, Rejects, Reopens, Exit Requests & In-Game Bubbles
  const outgoingRef = useRef(outgoingChallenge);
  outgoingRef.current = outgoingChallenge;
  const activeRoomRef = useRef(activeRoom);
  activeRoomRef.current = activeRoom;

  useEffect(() => {
    if (!authReady || !authUser?.emailVerified) return;
    const myUid = authUser.uid;
    const unsub = subscribeMyChats(myUid, async (threads) => {
      setChatThreads(threads);
      const serverNow = getServerNowMs();
      const isInitialSnapshot = !threadsInitializedRef.current;
      threadsInitializedRef.current = true;

      for (const th of threads) {
        const lastAt = toMillis(th.lastMessageAt);
        const prevSeenAt = lastSeenThreadAtRef.current[th.id] || 0;
        lastSeenThreadAtRef.current[th.id] = Math.max(prevSeenAt, lastAt);

        // Inspect every updated thread: its latest message may be mine while
        // an unseen incoming game challenge is still present in the thread.
        if (isInitialSnapshot) {
          if (!lastAt || serverNow - lastAt > 90_000) continue;
        } else if (lastAt && lastAt < prevSeenAt) {
          continue;
        }

        const msgs = await fetchRecentThreadMessages(th.id, myUid);
        for (const m of msgs) {
          if (seenChatMsgIdsRef.current.has(m.id)) continue;
          seenChatMsgIdsRef.current.add(m.id);

          if (m.senderUid === myUid) continue;
          const createdMs = toMillis(m.createdAt);
          const ageMs = createdMs ? Math.max(0, serverNow - createdMs) : 0;

          if (m.inviteGameType === 'INGAME') {
            if ((!isInitialSnapshot || ageMs <= 20_000) && activeRoomRef.current?.id === m.inviteRoomId) {
              triggerBubble(m.senderUid, m.text);
              soundFX.playPlace();
            }
            continue;
          }

          if (m.inviteGameType === 'REJECT') {
            if (!isInitialSnapshot || ageMs <= 90_000) {
              const curOut = outgoingRef.current;
              if (curOut && curOut.roomId === m.inviteRoomId && outgoingHandledRef.current !== curOut.roomId) {
                outgoingHandledRef.current = curOut.roomId;
                if (curOut.keepRoomOnTimeout) {
                  const room = await getRoomById(curOut.roomId);
                  const invite = getRoomInvite(room);
                  if (room && invite) await updateGameRoom(room, { gameState: { ...room.gameState, _invite: { ...invite, cancelled: true, response: 'rejected' } } }).catch(() => {});
                } else {
                  deleteWaitingRoom(curOut.roomId);
                }
                setOutgoingChallenge(null);
                showToast(`${curOut.targetUser.displayName} अहिले व्यस्त हुनुहुन्छ (Busy)!`, 'warn');
              }
            }
            continue;
          }

          if (m.inviteGameType === 'CHALLENGE' && m.inviteRoomId) {
            if (isInitialSnapshot && ageMs > 50_000) continue;
            const rm = await getRoomById(m.inviteRoomId);
            if (!rm || rm.status !== 'waiting' || rm.playerUids.includes(myUid)) continue;
            const inv = getRoomInvite(rm);
            if (!inv || (inv as any).cancelled || inv.toUid !== myUid) continue;
            const serverRemaining = inv.expiresAtMs ? inv.expiresAtMs - serverNow : 45_000;
            const localRemaining =
              serverRemaining > 0 && serverRemaining <= 50_000 ? serverRemaining : 45_000;
            soundFX.playPlace();
            setIncomingChallenge({
              room: rm,
              fromUid: m.senderUid,
              fromName: m.senderName,
              expiresAtMs: Date.now() + localRemaining,
            });
            continue;
          }

          if (m.inviteGameType === 'EXIT_REQ' && m.inviteRoomId) {
            if (isInitialSnapshot && ageMs > 50_000) continue;
            const rm = await getRoomById(m.inviteRoomId);
            const ctrl = getRoomControl(rm);
            if (
              rm &&
              rm.status === 'playing' &&
              ctrl?.phase === 'exit_pending' &&
              ctrl.exitRequestedByUid !== myUid
            ) {
              soundFX.playPlace();
              setMyActiveRooms((prev) => [rm, ...prev.filter((r) => r.id !== rm.id)]);
            }
            continue;
          }

          if (m.inviteGameType === 'REOPEN_REQ' && m.inviteRoomId) {
            if (isInitialSnapshot && ageMs > 50_000) continue;
            const rm = await getRoomById(m.inviteRoomId);
            const ctrl = getRoomControl(rm);
            if (
              rm &&
              rm.status === 'playing' &&
              ctrl?.phase === 'reopen_pending' &&
              ctrl.reopenRequestedByUid !== myUid
            ) {
              soundFX.playPlace();
              setMyActiveRooms((prev) => [rm, ...prev.filter((r) => r.id !== rm.id)]);
            }
            continue;
          }
        }
      }
    });
    return () => unsub();
  }, [authReady, authUser, showToast, triggerBubble]);

  // Direct fast subscription on all opponent chat threads while playing online (2P and 4P instant In-Game Bubbles)
  useEffect(() => {
    if (!profile || !activeRoom || activeRoom.players.length < 2) return;
    const others = activeRoom.players.filter((p) => p.uid !== profile.uid);
    if (others.length === 0) return;
    const roomId = activeRoom.id;
    const unsubs = others.map((other) => {
      const chatId = getPairId(profile.uid, other.uid);
      return subscribeChatMessages(chatId, profile.uid, (msgs) => {
        const serverNow = getServerNowMs();
        for (const m of msgs) {
          if (seenChatMsgIdsRef.current.has(m.id)) continue;
          seenChatMsgIdsRef.current.add(m.id);
          if (m.senderUid === profile.uid) continue;
          const createdMs = toMillis(m.createdAt);
          const ageMs = createdMs ? Math.max(0, serverNow - createdMs) : 0;
          if (m.inviteGameType === 'INGAME' && m.inviteRoomId === roomId && ageMs <= 20_000) {
            triggerBubble(m.senderUid, m.text);
            soundFX.playPlace();
          }
        }
      });
    });
    return () => unsubs.forEach((u) => u());
  }, [profile, activeRoom?.id, activeRoom?.players, triggerBubble]);

  // Subscribe to Outgoing Challenge Room: auto-start when B joins!
  useEffect(() => {
    if (!outgoingChallenge || !profile) return;
    const challengeRoomId = outgoingChallenge.roomId;
    const targetUser = outgoingChallenge.targetUser;

    const unsub = subscribeRoom(challengeRoomId, async (rm) => {
      if (!rm) {
        if (outgoingHandledRef.current !== challengeRoomId) {
          setOutgoingChallenge(null);
        }
        return;
      }
      if (
        rm.status === 'waiting' &&
        rm.playerUids.includes(targetUser.uid) &&
        rm.playerUids.includes(profile.uid) &&
        outgoingHandledRef.current !== challengeRoomId
      ) {
        outgoingHandledRef.current = challengeRoomId;
        if (outgoingChallenge.keepRoomOnTimeout) {
          const cleanState = { ...(rm.gameState || {}) };
          delete cleanState._invite;
          cleanState._roomControl = { phase: 'active' };
          await updateGameRoom(rm, { gameState: cleanState }).catch(() => {});
          setOutgoingChallenge(null);
          lastRoomControlPhaseRef.current = 'active';
          setActiveRoom({ ...rm, gameState: cleanState });
          setPlayMode('online');
          setActiveGame(rm.gameType);
          setShowSocialDrawer(false);
          setShowLobbyModal(false);
          outgoingHandledRef.current = null;
          return;
        }
        const cleanState = { ...(rm.gameState || {}) };
        delete cleanState._invite;
        cleanState._roomControl = { phase: 'active' };
        try {
          await startGameRoom(rm.id, cleanState);
          await sendChatMessage({
            sender: profile,
            recipientUid: targetUser.uid,
            text: `✅ ${targetUser.displayName} ले खेल स्वीकार गर्नुभयो — खेल सुरु भयो!`,
            inviteRoomId: rm.id,
            inviteGameType: 'PLAYED',
          }).catch(() => {});
          setOutgoingChallenge(null);
          lastRoomControlPhaseRef.current = 'active';
          setShowSocialDrawer(false);
          setShowLobbyModal(false);
          setActiveRoom({ ...rm, status: 'playing', gameState: cleanState });
          setPlayMode('online');
          setActiveGame(rm.gameType);
        } catch {
          outgoingHandledRef.current = null;
        }
      } else if (rm.status === 'playing') {
        setOutgoingChallenge(null);
        lastRoomControlPhaseRef.current = getRoomControl(rm)?.phase ?? 'active';
        setShowSocialDrawer(false);
        setShowLobbyModal(false);
        setActiveRoom(rm);
        setPlayMode('online');
        setActiveGame(rm.gameType);
      }
    });
    return () => unsub();
  }, [outgoingChallenge, profile]);

  // Outgoing Challenge 45s timeout -> "b ले answer दिएन" + log in chat
  useEffect(() => {
    if (!outgoingChallenge || !profile) return;
    if (nowTick < outgoingChallenge.expiresAtMs) return;
    if (outgoingHandledRef.current === outgoingChallenge.roomId) return;

    outgoingHandledRef.current = outgoingChallenge.roomId;
    const { roomId, targetUser } = outgoingChallenge;
    setOutgoingChallenge(null);
    void (async () => {
      if (outgoingChallenge.keepRoomOnTimeout) {
        const room = await getRoomById(roomId);
        const invite = getRoomInvite(room);
        if (room && invite) await updateGameRoom(room, { gameState: { ...room.gameState, _invite: { ...invite, cancelled: true, response: 'timeout' } } }).catch(() => {});
      } else {
        deleteWaitingRoom(roomId);
      }
      sendChatMessage({
        sender: profile,
        recipientUid: targetUser.uid,
        text: `⌛ ${targetUser.displayName} ले ४५ सेकेन्डमा जवाफ दिनुभएन।`,
        inviteRoomId: roomId,
        inviteGameType: 'TIMEOUT',
      }).catch(() => {});
      showToast(`${targetUser.displayName} ले ४५ सेकेन्डमा जवाफ दिनुभएन।`, 'warn');
    })();
  }, [nowTick, outgoingChallenge, profile, showToast]);

  // Incoming Challenge 45s auto-expire + auto-dismiss if host cancels or room disappears
  useEffect(() => {
    if (!incomingChallenge) return;
    if (nowTick >= incomingChallenge.expiresAtMs) {
      const expiredRoomId = incomingChallenge.room.id;
      setIncomingChallenge(null);
      // Player B only dismisses the local popup. Player A owns expiry and
      // deletes the shared waiting room, preventing B from deleting A's room.
      return;
    }
    const unsub = subscribeRoom(incomingChallenge.room.id, (rm) => {
      if (!rm || rm.status !== 'waiting') {
        setIncomingChallenge(null);
      }
    });
    return () => unsub();
  }, [nowTick, incomingChallenge]);

  // Active Multiplayer Room listener + Pause / Dismiss / Reject-Exit sync
  useEffect(() => {
    if (!activeRoom?.id || !authUser) return;
    const roomChatKey = 'khelghar.groupchat.' + activeRoom.id;
    try {
      const cached = JSON.parse(localStorage.getItem(roomChatKey) || '[]');
      setGroupRoomMessages(Array.isArray(cached) ? cached.slice(-100) : []);
    } catch { setGroupRoomMessages([]); }
    const unsub = subscribeRoom(activeRoom.id, (updated) => {
      if (!updated) {
        setShowExitChoiceModal(false);
        setActiveRoom(null);
        setActiveGame(null);
        clearActiveSession();
        return;
      }
      const ctrl = getRoomControl(updated);
      const ctrlPhase = ctrl?.phase ?? 'active';

      if (ctrlPhase === 'paused' && lastRoomControlPhaseRef.current !== 'paused') {
        lastRoomControlPhaseRef.current = 'paused';
        setShowExitChoiceModal(false);
        setActiveRoom(null);
        setActiveGame(null);
        setShowLobbyModal(false);
        clearActiveSession();
        showToast('⏸️ खेल Pause गरियो — पछि Replay बाट फेरि खोल्न सक्नुहुन्छ।', 'info');
        return;
      }

      if (updated.status === 'finished' && ctrlPhase === 'dismissed') {
        lastRoomControlPhaseRef.current = 'dismissed';
        setShowExitChoiceModal(false);
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== updated.id));
        setActiveRoom(null);
        setActiveGame(null);
        setShowLobbyModal(false);
        clearActiveSession();
        showToast('🗑️ खेल स्थायी रूपमा खारेज (Dismiss) गरियो।', 'warn');
        return;
      }

      if (lastRoomControlPhaseRef.current === 'exit_pending' && ctrlPhase === 'active') {
        showToast('▶️ बाहिरिने अनुरोध अस्वीकार गरियो — खेल जारी छ!', 'info');
      }

      lastRoomControlPhaseRef.current = ctrlPhase;
      setActiveRoom(updated);
      if (updated.status === 'playing' || (updated.status === 'finished' && updated.winnerUid)) {
        setShowLobbyModal(false);
        setShowSocialDrawer(false);
        setPlayMode('online');
        setActiveGame(updated.gameType);
      }
    }, (message) => {
      if (message.senderUid === profile?.uid) return;
      setGroupRoomMessages((previous) => {
        if (previous.some((item) => item.id === message.id)) return previous;
        const next = [...previous, message].slice(-100);
        try { localStorage.setItem(roomChatKey, JSON.stringify(next)); } catch {}
        return next;
      });
      triggerBubble(message.senderUid, message.text);
    });
    return () => unsub();
  }, [activeRoom?.id, authUser, showToast, profile?.uid, triggerBubble]);

  // Auto-execute requested Exit action (Pause or Dismiss) after 45s with no reaction
  useEffect(() => {
    if (!activeExitPendingRoom || !profile) return;
    const ctrl = getRoomControl(activeExitPendingRoom);
    if (!ctrl || ctrl.phase !== 'exit_pending') return;

    const key = `${activeExitPendingRoom.id}_${ctrl.exitExpiresAtMs ?? activeExitPendingRoom.moveCount}`;
    const localDeadline = exitLocalDeadlinesRef.current[key] ?? (Date.now() + 45_000);
    const isRequester = ctrl.exitRequestedByUid === profile.uid;
    const triggerAt = isRequester ? localDeadline : localDeadline + 2500;
    if (nowTick < triggerAt) return;

    if (autoPausedExitKeyRef.current === key) return;
    autoPausedExitKeyRef.current = key;

    (async () => {
      try {
        const fresh = (await getRoomById(activeExitPendingRoom.id)) ?? activeExitPendingRoom;
        const freshCtrl = getRoomControl(fresh);
        if (fresh.status !== 'playing' || freshCtrl?.phase !== 'exit_pending') {
          if (activeRoomRef.current?.id === fresh.id) {
            lastRoomControlPhaseRef.current = freshCtrl?.phase ?? 'paused';
            setActiveRoom(null);
            setActiveGame(null);
            clearActiveSession();
          }
          setShowExitChoiceModal(false);
          setShowLobbyModal(false);
          return;
        }

        const requestedAction = freshCtrl.exitAction ?? 'pause';
        if (requestedAction === 'dismiss') {
          // A timeout-Dismiss must remove the Cloudflare room record, not only
          // mark it finished (finished rooms can reappear in stale clients).
          await deleteGameRoom(fresh.id);
          setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
          fresh.players
            .filter((p) => p.uid !== profile.uid)
            .forEach((o) => {
              sendChatMessage({
                sender: profile,
                recipientUid: o.uid,
                text: `🗑️ ४५ सेकेन्डमा जवाफ नआएकाले खेल स्वतः खारेज (Dismiss) भयो (Room: ${fresh.roomCode})।`,
                inviteRoomId: fresh.id,
                inviteGameType: 'DISMISS',
              }).catch(() => {});
            });
          lastRoomControlPhaseRef.current = 'dismissed';
          if (activeRoomRef.current?.id === fresh.id) {
            setActiveRoom(null);
            setActiveGame(null);
            clearActiveSession();
          }
          setShowExitChoiceModal(false);
          setShowLobbyModal(false);
          showToast('🗑️ ४५ सेकेन्डमा जवाफ नआएकाले खेल स्वतः खारेज (Dismiss) गरियो।', 'warn');
        } else {
          await updateRoomControl({
            room: fresh,
            control: {
              phase: 'paused',
              pausedByUid: freshCtrl.exitRequestedByUid || profile.uid,
              pausedAtMs: getServerNowMs(),
            },
            statusOverride: 'playing',
          });
          fresh.players
            .filter((p) => p.uid !== profile.uid)
            .forEach((o) => {
              sendChatMessage({
                sender: profile,
                recipientUid: o.uid,
                text: `⏸️ ४५ सेकेन्डमा जवाफ नआएकाले खेल स्वतः Pause भयो (Room: ${fresh.roomCode})।`,
                inviteRoomId: fresh.id,
                inviteGameType: 'PAUSE',
              }).catch(() => {});
            });
          lastRoomControlPhaseRef.current = 'paused';
          if (activeRoomRef.current?.id === fresh.id) {
            setActiveRoom(null);
            setActiveGame(null);
            clearActiveSession();
          }
          setShowExitChoiceModal(false);
          setShowLobbyModal(false);
          showToast('⏸️ ४५ सेकेन्डमा जवाफ नआएकाले खेल स्वतः Pause गरियो।', 'info');
        }
      } catch {
        if (activeRoomRef.current?.id === activeExitPendingRoom.id) {
          setActiveRoom(null);
          setActiveGame(null);
          clearActiveSession();
        }
        setShowExitChoiceModal(false);
        setShowLobbyModal(false);
      }
    })();
  }, [activeExitPendingRoom, profile, nowTick, showToast]);

  // Subscribe to Outgoing Replay Request Room: open for A when B accepts, or close on reject
  useEffect(() => {
    if (!reopenWaitingRoom || !profile) return;
    const waitRoomId = reopenWaitingRoom.room.id;
    const targetName = reopenWaitingRoom.targetName;
    const minMoveCount = reopenWaitingRoom.minMoveCount;

    const unsub = subscribeRoom(waitRoomId, (rm) => {
      if (!rm) {
        setReopenWaitingRoom(null);
        return;
      }
      const ctrl = getRoomControl(rm);
      const phase = ctrl?.phase ?? 'active';

      if (rm.status === 'finished' || phase === 'dismissed') {
        reopenHandledRef.current = waitRoomId;
        setReopenWaitingRoom(null);
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== waitRoomId));
        showToast('खेल खारेज भइसकेको छ।', 'warn');
        return;
      }

      if (rm.moveCount >= minMoveCount && phase === 'active' && reopenHandledRef.current !== waitRoomId) {
        reopenHandledRef.current = waitRoomId;
        setReopenWaitingRoom(null);
        lastRoomControlPhaseRef.current = 'active';
        setShowSocialDrawer(false);
        setShowLobbyModal(false);
        setActiveRoom(rm);
        setPlayMode('online');
        setActiveGame(rm.gameType);
        showToast('✅ खेल फेरि सुरु भयो!', 'success');
        return;
      }

      if (rm.moveCount >= minMoveCount && phase === 'paused' && reopenHandledRef.current !== waitRoomId) {
        reopenHandledRef.current = waitRoomId;
        setReopenWaitingRoom(null);
        setMyActiveRooms((prev) => prev.map((r) => r.id === rm.id ? rm : r));
        showToast(`${targetName} ले Replay अनुरोध अस्वीकार गर्नुभयो। खेल Paused सूचीमा सुरक्षित छ।`, 'warn');
      }
    });
    return () => unsub();
  }, [reopenWaitingRoom, profile, showToast]);

  // Outgoing Replay Request 45s timeout -> revert to paused + log in chat
  useEffect(() => {
    if (!reopenWaitingRoom || !profile) return;
    if (nowTick < reopenWaitingRoom.expiresAtMs) return;
    if (reopenHandledRef.current === reopenWaitingRoom.room.id) return;

    reopenHandledRef.current = reopenWaitingRoom.room.id;
    const { room, targetName } = reopenWaitingRoom;
    setReopenWaitingRoom(null);

    (async () => {
      try {
        const fresh = (await getRoomById(room.id)) ?? room;
        const ctrl = getRoomControl(fresh);
        if (fresh.status === 'playing' && ctrl?.phase === 'reopen_pending') {
          const pausedCtrl: RoomControlMeta = {
            phase: 'paused',
            pausedByUid: ctrl.pausedByUid || profile.uid,
            pausedAtMs: ctrl.pausedAtMs || getServerNowMs(),
          };
          await updateRoomControl({
            room: fresh,
            control: pausedCtrl,
            statusOverride: 'playing',
          });
          const pausedRoom: GameRoom = {
            ...fresh,
            moveCount: fresh.moveCount + 1,
            gameState: { ...(fresh.gameState || {}), _roomControl: pausedCtrl },
          };
          setMyActiveRooms((prev) => [pausedRoom, ...prev.filter((r) => r.id !== pausedRoom.id)]);
          fresh.players
            .filter((p) => p.uid !== profile.uid)
            .forEach((o) => {
              sendChatMessage({
                sender: profile,
                recipientUid: o.uid,
                text: `⌛ Replay अनुरोधमा ४५ सेकेन्डसम्म जवाफ नआएकाले अनुरोध समाप्त भयो। खेल Paused सूचीमा सुरक्षित छ।`,
                inviteRoomId: fresh.id,
                inviteGameType: 'REOPEN_TIMEOUT',
              }).catch(() => {});
            });
        }
      } catch {
        // Ignore
      }
      showToast(`${targetName} ले ४५ सेकेन्डमा जवाफ दिनुभएन।`, 'warn');
    })();
  }, [nowTick, reopenWaitingRoom, profile, showToast]);

  // Incoming Replay Request 47.5s safety fallback (if requester disconnected before reverting)
  useEffect(() => {
    if (!incomingReopenRoom || !profile) return;
    const ctrl = getRoomControl(incomingReopenRoom);
    if (ctrl?.phase !== 'reopen_pending') return;
    const key = `${incomingReopenRoom.id}_${ctrl.reopenExpiresAtMs ?? incomingReopenRoom.moveCount}`;
    const localDeadline = reopenLocalDeadlinesRef.current[key] ?? (Date.now() + 45_000);
    if (nowTick < localDeadline + 2500) return;
    if (autoExpiredReopenKeyRef.current === key) return;
    autoExpiredReopenKeyRef.current = key;

    (async () => {
      try {
        const fresh = (await getRoomById(incomingReopenRoom.id)) ?? incomingReopenRoom;
        const freshCtrl = getRoomControl(fresh);
        if (fresh.status === 'playing' && freshCtrl?.phase === 'reopen_pending') {
          const pausedCtrl: RoomControlMeta = {
            phase: 'paused',
            pausedByUid: freshCtrl.pausedByUid || profile.uid,
            pausedAtMs: freshCtrl.pausedAtMs || getServerNowMs(),
          };
          await updateRoomControl({
            room: fresh,
            control: pausedCtrl,
            statusOverride: 'playing',
          });
          const pausedRoom: GameRoom = {
            ...fresh,
            moveCount: fresh.moveCount + 1,
            gameState: { ...(fresh.gameState || {}), _roomControl: pausedCtrl },
          };
          setMyActiveRooms((prev) => [pausedRoom, ...prev.filter((r) => r.id !== pausedRoom.id)]);
          fresh.players
            .filter((p) => p.uid !== profile.uid)
            .forEach((o) => {
              sendChatMessage({
                sender: profile,
                recipientUid: o.uid,
                text: `⌛ Replay अनुरोधमा जवाफ नआएकाले अनुरोध समाप्त भयो। खेल Paused सूचीमा सुरक्षित छ।`,
                inviteRoomId: fresh.id,
                inviteGameType: 'REOPEN_TIMEOUT',
              }).catch(() => {});
            });
        }
      } catch {
        // Ignore
      }
    })();
  }, [incomingReopenRoom, profile, nowTick]);

  const unresolvedOnlineRooms = useMemo(
    () =>
      myActiveRooms.filter((r) => {
        if (r.status === 'waiting') {
          return r.id !== outgoingChallenge?.roomId;
        }
        if (r.status === 'playing') {
          return getRoomControl(r)?.phase !== 'dismissed';
        }
        return false;
      }),
    [myActiveRooms, outgoingChallenge?.roomId]
  );

  const hasUnresolvedRoom = unresolvedOnlineRooms.length > 0;

  const pendingFriendCount = useMemo(
    () =>
      friendRequests.filter(
        (r) => profile && r.toUid === profile.uid && r.status === 'pending'
      ).length,
    [friendRequests, profile]
  );

  const handleToggleMute = () => {
    setMuted(soundFX.toggleMute());
  };

  const handleStartAiGame = (gameType: GameType) => {
    if (hasUnresolvedRoom) {
      showToast('पहिले चालु वा रोकिएको खेल पूरा वा खारेज (Dismiss) गर्नुहोस्!', 'warn');
      return;
    }
    setActiveRoom(null);
    setPlayMode('ai');
    setActiveGame(gameType);
  };

  const handleEnterRoom = async (room: GameRoom) => {
    try {
      const fresh = (await getRoomById(room.id)) ?? room;
      const ctrl = getRoomControl(fresh);
      if (fresh.status === 'finished' || ctrl?.phase === 'dismissed') {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
        showToast('यो खेल पहिले नै समाप्त वा खारेज भइसकेको छ।', 'warn');
        return;
      }
      if (fresh.status === 'playing' && ctrl?.phase === 'paused') {
        await handleRequestReplayPausedRoom(fresh);
        return;
      }
      lastRoomControlPhaseRef.current = ctrl?.phase ?? 'active';
      setActiveRoom(fresh);
      if (fresh.status === 'playing') {
        setPlayMode('online');
        setActiveGame(fresh.gameType);
        setShowLobbyModal(false);
        setShowSocialDrawer(false);
      } else {
        // Group host waits on the selected game's actual board, not in a separate lobby.
        setPlayMode('online');
        setActiveGame(fresh.gameType);
        setShowLobbyModal(false);
        setShowSocialDrawer(false);
      }
    } catch {
      lastRoomControlPhaseRef.current = getRoomControl(room)?.phase ?? 'active';
      setActiveRoom(room);
      if (room.status === 'playing') {
        setPlayMode('online');
        setActiveGame(room.gameType);
        setShowLobbyModal(false);
      } else {
        setPlayMode('online');
        setActiveGame(room.gameType);
        setShowLobbyModal(false);
      }
    }
  };

  const handleStartGroupWaitingGame = async () => {
    if (!activeRoom || !profile || activeRoom.status !== 'waiting') return;
    if (activeRoom.hostUid !== profile.uid || activeRoom.players.length < activeRoom.maxPlayers) return;
    try {
      await startGameRoom(activeRoom.id, buildRoomInitialState(activeRoom.gameType, activeRoom.maxPlayers));
      const fresh = await getRoomById(activeRoom.id);
      if (fresh) setActiveRoom(fresh);
      showToast('🎮 Group Game सुरु भयो!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'गेम सुरु गर्न सकिएन।', 'warn');
    }
  };

  const handleRequestOnlineExit = useCallback(
    async (exitAction: 'pause' | 'dismiss') => {
      setShowExitChoiceModal(false);
      if (!activeRoom || !profile) return;
      if (activeRoom.status === 'finished') {
        setActiveGame(null);
        setActiveRoom(null);
        clearActiveSession();
        return;
      }

      try {
        const fresh = (await getRoomById(activeRoom.id)) ?? activeRoom;
        const curCtrl = getRoomControl(fresh);
        if (fresh.status === 'finished' || curCtrl?.phase === 'dismissed' || curCtrl?.phase === 'paused') {
          setActiveGame(null);
          setActiveRoom(null);
          clearActiveSession();
          return;
        }
        if (curCtrl?.phase === 'exit_pending') {
          lastRoomControlPhaseRef.current = 'exit_pending';
          setActiveRoom(fresh);
          return;
        }

        const exitExpiresAtMs = getServerNowMs() + 45_000;
        const control: RoomControlMeta = {
          phase: 'exit_pending',
          exitAction,
          exitRequestedByUid: profile.uid,
          exitRequestedByName: profile.displayName,
          exitExpiresAtMs,
        };
        await updateRoomControl({
          room: fresh,
          control,
          statusOverride: 'playing',
        });

        const updatedLocal: GameRoom = {
          ...fresh,
          moveCount: fresh.moveCount + 1,
          gameState: { ...(fresh.gameState || {}), _roomControl: control },
        };
        exitLocalDeadlinesRef.current[`${updatedLocal.id}_${exitExpiresAtMs}`] = Date.now() + 45_000;
        lastRoomControlPhaseRef.current = 'exit_pending';
        setActiveRoom(updatedLocal);

        const others = fresh.players.filter((p) => p.uid !== profile.uid);
        others.forEach((o) => {
          sendChatMessage({
            sender: profile,
            recipientUid: o.uid,
            text:
              exitAction === 'dismiss'
                ? `🗑️ ${profile.displayName} ले खेल खारेज (Dismiss) गर्न अनुरोध पठाउनुभयो (Room: ${fresh.roomCode})।`
                : `⏸️ ${profile.displayName} ले खेल रोक्न (Pause) अनुरोध पठाउनुभयो (Room: ${fresh.roomCode})।`,
            inviteRoomId: fresh.id,
            inviteGameType: 'EXIT_REQ',
          }).catch(() => {});
        });
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'बाहिरिने अनुरोध पठाउन समस्या भयो।',
          'warn'
        );
      }
    },
    [activeRoom, profile, showToast]
  );

  const handleRespondOnlineExit = async (targetRoom: GameRoom, acceptRequest: boolean) => {
    if (!profile || exitDecisionBusy) return;
    setExitDecisionBusy(true);
    try {
      const fresh = (await getRoomById(targetRoom.id)) ?? targetRoom;
      const ctrl = getRoomControl(fresh);
      if (fresh.status === 'finished' || ctrl?.phase === 'dismissed') {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
        if (activeRoomRef.current?.id === fresh.id) {
          lastRoomControlPhaseRef.current = 'dismissed';
          setActiveRoom(null);
          setActiveGame(null);
          clearActiveSession();
        }
        setShowLobbyModal(false);
        return;
      }
      if (ctrl?.phase === 'paused') {
        if (activeRoomRef.current?.id === fresh.id) {
          lastRoomControlPhaseRef.current = 'paused';
          setActiveRoom(null);
          setActiveGame(null);
          clearActiveSession();
        }
        setShowLobbyModal(false);
        return;
      }
      if (ctrl?.phase !== 'exit_pending') return;

      const others = fresh.players.filter((p) => p.uid !== profile.uid);

      if (acceptRequest) {
        const requestedAction = ctrl.exitAction ?? 'pause';
        if (requestedAction === 'dismiss') {
          lastRoomControlPhaseRef.current = 'dismissed';
          // Accepting Dismiss permanently deletes the shared room.
          await deleteGameRoom(fresh.id);
          setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
          others.forEach((o) => {
            sendChatMessage({
              sender: profile,
              recipientUid: o.uid,
              text: `🗑️ ${profile.displayName} ले Dismiss अनुरोध स्वीकार गर्नुभयो — खेल खारेज गरियो।`,
              inviteRoomId: fresh.id,
              inviteGameType: 'DISMISS',
            }).catch(() => {});
          });
          if (activeRoomRef.current?.id === fresh.id) {
            setActiveRoom(null);
            setActiveGame(null);
            clearActiveSession();
          }
          setShowExitChoiceModal(false);
          setShowLobbyModal(false);
          showToast('🗑️ खेल स्थायी रूपमा खारेज (Dismiss) गरियो।', 'warn');
        } else {
          lastRoomControlPhaseRef.current = 'paused';
          const pausedControl: RoomControlMeta = {
            phase: 'paused',
            pausedByUid: ctrl.exitRequestedByUid || profile.uid,
            pausedAtMs: getServerNowMs(),
          };
          await updateRoomControl({
            room: fresh,
            control: pausedControl,
            statusOverride: 'playing',
          });
          setMyActiveRooms((prev) =>
            prev.map((r) =>
              r.id === fresh.id
                ? { ...fresh, moveCount: fresh.moveCount + 1, gameState: { ...(fresh.gameState || {}), _roomControl: pausedControl } }
                : r
            )
          );
          others.forEach((o) => {
            sendChatMessage({
              sender: profile,
              recipientUid: o.uid,
              text: `⏸️ ${profile.displayName} ले Pause स्वीकार गर्नुभयो — खेल रोकियो।`,
              inviteRoomId: fresh.id,
              inviteGameType: 'PAUSE',
            }).catch(() => {});
          });
          if (activeRoomRef.current?.id === fresh.id) {
            setActiveRoom(null);
            setActiveGame(null);
            clearActiveSession();
          }
          setShowExitChoiceModal(false);
          setShowLobbyModal(false);
          showToast('⏸️ खेल Pause गरियो — पछि Replay बाट फेरि खोल्न सक्नुहुन्छ।', 'info');
        }
      } else {
        // Cancel exit request -> resume the match!
        lastRoomControlPhaseRef.current = 'active';
        const resumeControl: RoomControlMeta = { phase: 'active' };
        await updateRoomControl({
          room: fresh,
          control: resumeControl,
          statusOverride: 'playing',
        });
        others.forEach((o) => {
          sendChatMessage({
            sender: profile,
            recipientUid: o.uid,
            text: `▶️ ${profile.displayName} ले बाहिरिने अनुरोध अस्वीकार गर्नुभयो — खेल जारी छ!`,
            inviteRoomId: fresh.id,
            inviteGameType: 'CANCEL_EXIT',
          }).catch(() => {});
        });
        const resumedRoom: GameRoom = {
          ...fresh,
          moveCount: fresh.moveCount + 1,
          gameState: { ...(fresh.gameState || {}), _roomControl: resumeControl },
        };
        setMyActiveRooms((prev) => prev.map((r) => (r.id === fresh.id ? resumedRoom : r)));
        setShowSocialDrawer(false);
        setShowLobbyModal(false);
        setActiveRoom(resumedRoom);
        setPlayMode('online');
        setActiveGame(fresh.gameType);
        showToast('▶️ बाहिरिने अनुरोध अस्वीकार गरियो — खेल जारी छ!', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'जवाफ पठाउन सकिएन।', 'warn');
    } finally {
      setExitDecisionBusy(false);
    }
  };

  const handleRequestReplayPausedRoom = async (room: GameRoom) => {
    if (!profile) return;
    try {
      const fresh = (await getRoomById(room.id)) ?? room;
      const ctrl = getRoomControl(fresh);
      if (fresh.status === 'finished' || ctrl?.phase === 'dismissed') {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
        showToast('यो खेल पहिले नै समाप्त वा खारेज भइसकेको छ।', 'warn');
        return;
      }
      if (ctrl?.phase === 'reopen_pending') {
        if (ctrl.reopenRequestedByUid !== profile.uid) {
          setMyActiveRooms((prev) => [fresh, ...prev.filter((r) => r.id !== fresh.id)]);
          return;
        }
        const othersNames = fresh.players
          .filter((p) => p.uid !== profile.uid)
          .map((p) => p.displayName)
          .join(', ');
        reopenHandledRef.current = null;
        setReopenWaitingRoom({
          room: fresh,
          targetName: othersNames || fresh.roomCode,
          expiresAtMs: Date.now() + 45_000,
          minMoveCount: fresh.moveCount + 1,
        });
        setShowLobbyModal(false);
        return;
      }
      if (ctrl?.phase === 'active') {
        lastRoomControlPhaseRef.current = 'active';
        setActiveRoom(fresh);
        setPlayMode('online');
        setActiveGame(fresh.gameType);
        setShowLobbyModal(false);
        return;
      }

      const others = fresh.players.filter((p) => p.uid !== profile.uid);
      if (others.length > 0) {
        const oppProfiles = await Promise.all(others.map((o) => getUserProfile(o.uid)));
        const offlineNames = others
          .filter((_, idx) => !isUserOnline(oppProfiles[idx]))
          .map((o) => o.displayName);
        const blockedOffline =
          others.length === 1 ? !isUserOnline(oppProfiles[0]) : !oppProfiles.some((p) => isUserOnline(p));
        if (blockedOffline) {
          showToast(
            `${offlineNames.join(', ') || 'अर्को खेलाडी'} अहिले अफलाइन हुनुहुन्छ (Offline) — अनलाइन भएपछि मात्र Replay अनुरोध पठाउन मिल्छ।`,
            'warn'
          );
          return;
        }
      }

      const reopenExpiresAtMs = getServerNowMs() + 45_000;
      const nextControl: RoomControlMeta = {
        phase: 'reopen_pending',
        pausedByUid: ctrl?.pausedByUid,
        pausedAtMs: ctrl?.pausedAtMs,
        reopenRequestedByUid: profile.uid,
        reopenRequestedByName: profile.displayName,
        reopenExpiresAtMs,
      };
      await updateRoomControl({
        room: fresh,
        control: nextControl,
        statusOverride: 'playing',
      });

      others.forEach((o) => {
        sendChatMessage({
          sender: profile,
          recipientUid: o.uid,
          text: `🔄 ${profile.displayName} ले रोकिएको खेल फेरि खेल्न अनुरोध पठाउनुभयो (Room: ${fresh.roomCode})।`,
          inviteRoomId: fresh.id,
          inviteGameType: 'REOPEN_REQ',
        }).catch(() => {});
      });

      reopenHandledRef.current = null;
      setShowLobbyModal(false);
      setShowSocialDrawer(false);
      setReopenWaitingRoom({
        room: fresh,
        targetName: others.map((o) => o.displayName).join(', ') || fresh.roomCode,
        expiresAtMs: Date.now() + 45_000,
        minMoveCount: fresh.moveCount + 2,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Replay अनुरोध पठाउन सकिएन।', 'warn');
    }
  };

  const handleRespondIncomingReopen = async (targetRoom: GameRoom, accept: boolean) => {
    if (!profile || reopenDecisionBusy) return;
    setReopenDecisionBusy(true);
    try {
      const fresh = (await getRoomById(targetRoom.id)) ?? targetRoom;
      const ctrl = getRoomControl(fresh);
      if (fresh.status === 'finished' || ctrl?.phase === 'dismissed') {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
        showToast('यो खेल खारेज भइसकेको छ।', 'warn');
        return;
      }
      if (ctrl?.phase !== 'reopen_pending') return;

      const others = fresh.players.filter((p) => p.uid !== profile.uid);

      if (accept) {
        const activeCtrl: RoomControlMeta = {
          phase: 'active',
          reopenRequestedByUid: ctrl.reopenRequestedByUid,
          reopenRequestedByName: ctrl.reopenRequestedByName,
        };
        await updateRoomControl({
          room: fresh,
          control: activeCtrl,
          statusOverride: 'playing',
        });
        others.forEach((o) => {
          sendChatMessage({
            sender: profile,
            recipientUid: o.uid,
            text: `▶️ ${profile.displayName} ले Replay स्वीकार गर्नुभयो — खेल फेरि सुरु भयो (Room: ${fresh.roomCode})!`,
            inviteRoomId: fresh.id,
            inviteGameType: 'REOPEN',
          }).catch(() => {});
        });
        const activeAgain: GameRoom = {
          ...fresh,
          moveCount: fresh.moveCount + 1,
          gameState: { ...(fresh.gameState || {}), _roomControl: activeCtrl },
        };
        setMyActiveRooms((prev) => prev.map((r) => (r.id === fresh.id ? activeAgain : r)));
        lastRoomControlPhaseRef.current = 'active';
        setShowSocialDrawer(false);
        setShowLobbyModal(false);
        setActiveRoom(activeAgain);
        setPlayMode('online');
        setActiveGame(fresh.gameType);
        showToast('✅ खेल फेरि सुरु भयो!', 'success');
      } else {
        const pausedCtrl: RoomControlMeta = {
          phase: 'paused',
          pausedByUid: ctrl.pausedByUid || profile.uid,
          pausedAtMs: ctrl.pausedAtMs || getServerNowMs(),
        };
        await updateRoomControl({
          room: fresh,
          control: pausedCtrl,
          statusOverride: 'playing',
        });
        others.forEach((o) => {
          sendChatMessage({
            sender: profile,
            recipientUid: o.uid,
            text: `⛔ ${profile.displayName} ले Replay अनुरोध अस्वीकार गर्नुभयो।`,
            inviteRoomId: fresh.id,
            inviteGameType: 'REOPEN_REJECT',
          }).catch(() => {});
        });
        const backPaused: GameRoom = {
          ...fresh,
          moveCount: fresh.moveCount + 1,
          gameState: { ...(fresh.gameState || {}), _roomControl: pausedCtrl },
        };
        setMyActiveRooms((prev) => prev.map((r) => (r.id === fresh.id ? backPaused : r)));
        showToast('Replay अनुरोध अस्वीकार गरियो।', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'जवाफ पठाउन सकिएन।', 'warn');
    } finally {
      setReopenDecisionBusy(false);
    }
  };

  const handleCancelReopenWaiting = async () => {
    if (!reopenWaitingRoom || !profile) return;
    const { room } = reopenWaitingRoom;
    reopenHandledRef.current = room.id;
    setReopenWaitingRoom(null);
    try {
      const fresh = (await getRoomById(room.id)) ?? room;
      const ctrl = getRoomControl(fresh);
      if (fresh.status === 'playing' && ctrl?.phase === 'reopen_pending') {
        await updateRoomControl({
          room: fresh,
          control: {
            phase: 'paused',
            pausedByUid: ctrl.pausedByUid || profile.uid,
            pausedAtMs: ctrl.pausedAtMs || getServerNowMs(),
          },
          statusOverride: 'playing',
        });
      }
    } catch {
      // Ignore
    }
  };

  const handleDismissOrCancelRoom = async (room: GameRoom) => {
    if (!profile) return;
    try {
      // Dashboard Dismiss means permanently delete the room document, not
      // merely hide it locally or mark it finished. This survives refresh.
      await deleteGameRoom(room.id);
      setMyActiveRooms((prev) => prev.filter((r) => r.id !== room.id));
      if (activeRoomRef.current?.id === room.id) {
        lastRoomControlPhaseRef.current = 'dismissed';
        setActiveRoom(null);
        setActiveGame(null);
        clearActiveSession();
      }
      if (reopenWaitingRoom?.room.id === room.id) setReopenWaitingRoom(null);
      showToast('🗑️ खेल स्थायी रूपमा खारेज गरियो।', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'खेल स्थायी रूपमा खारेज गर्न सकिएन।', 'warn');
    }
  };

  const handleExitGame = () => {
    if (playMode === 'online' && activeRoom && activeRoom.status === 'playing') {
      if (activeControl?.phase === 'exit_pending') return;
      setShowExitChoiceModal(true);
      return;
    }
    setShowExitChoiceModal(false);
    setActiveGame(null);
    setShowSocialDrawer(true);
    if (activeRoom?.status === 'finished' || activeRoom?.status === 'waiting') {
      setActiveRoom(null);
    }
    clearActiveSession();
  };

  const handleAcceptIncomingChallenge = async () => {
    if (!incomingChallenge || !profile) return;
    if (hasUnresolvedRoom) {
      showToast('तपाईंको अर्को खेल अझै चालु/रोकिएको छ — पहिले त्यसलाई समाप्त वा खारेज गर्नुहोस्!', 'warn');
      return;
    }
    const { room } = incomingChallenge;
    setIncomingChallenge(null);
    setShowSocialDrawer(false);
    try {
      const joined = await joinGameRoomByCode(room.id, profile);
      lastRoomControlPhaseRef.current = 'active';
      setActiveRoom(joined);
      setPlayMode('online');
      setActiveGame(joined.gameType);
      setShowLobbyModal(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'खेलमा जोडिन सकिएन।', 'warn');
    }
  };

  const handleRejectIncomingChallenge = async () => {
    if (!incomingChallenge || !profile) return;
    const { room, fromUid } = incomingChallenge;
    setIncomingChallenge(null);
    // Reject is terminal: remove the shared waiting room so neither player
    // can see it in Pending Games or receive the same challenge again.
    await sendChatMessage({
      sender: profile,
      recipientUid: fromUid,
      text: `⛔ ${profile.displayName} ले खेल अनुरोध अस्वीकार गर्नुभयो।`,
      inviteRoomId: room.id,
      inviteGameType: 'REJECT',
    }).catch(() => {});
    const inviteMeta = getRoomInvite(room);
    if ((inviteMeta as any)?.preserveRoom) {
      await updateGameRoom(room, { gameState: { ...room.gameState, _invite: { ...inviteMeta, cancelled: true, response: 'rejected' } } }).catch(() => {});
    } else {
      await deleteWaitingRoom(room.id).catch(() => {});
      setMyActiveRooms((prev) => prev.filter((r) => r.id !== room.id));
    }
  };

  const handleSendInGameChat = useCallback(
    (text: string) => {
      const myKey = profile?.uid || 'local';
      triggerBubble(myKey, text);
      if (playMode === 'online' && activeRoom && profile) {
        if (activeRoom.maxPlayers > 2) {
          const message = { id: crypto.randomUUID(), senderUid: profile.uid, senderName: profile.displayName, text: text.slice(0,240), createdAt: Date.now() };
          setGroupRoomMessages((previous) => {
            const next = [...previous, message].slice(-100);
            try { localStorage.setItem('khelghar.groupchat.' + activeRoom.id, JSON.stringify(next)); } catch {}
            return next;
          });
          void sendGroupRoomChat(activeRoom.id, text).catch(() => showToast('सन्देश पठाउन सकिएन।', 'warn'));
        } else {
          sendInGameChatBurst({ sender: profile, room: activeRoom, text }).catch(() => {});
        }
      }
    },
    [playMode, activeRoom, profile, triggerBubble, showToast]
  );

  const outgoingSecondsLeft = outgoingChallenge
    ? Math.max(0, Math.ceil((outgoingChallenge.expiresAtMs - nowTick) / 1000))
    : 0;
  const incomingSecondsLeft = incomingChallenge
    ? Math.max(0, Math.ceil((incomingChallenge.expiresAtMs - nowTick) / 1000))
    : 0;
  const exitSecondsLeft = useMemo(() => {
    if (!activeExitPendingRoom) return 0;
    const ctrl = getRoomControl(activeExitPendingRoom);
    if (ctrl?.phase !== 'exit_pending') return 0;
    const key = `${activeExitPendingRoom.id}_${ctrl.exitExpiresAtMs ?? activeExitPendingRoom.moveCount}`;
    const deadline = exitLocalDeadlinesRef.current[key] ?? (nowTick + 45_000);
    return Math.max(0, Math.ceil((deadline - nowTick) / 1000));
  }, [activeExitPendingRoom, nowTick]);
  const reopenWaitingSecondsLeft = reopenWaitingRoom
    ? Math.max(0, Math.ceil((reopenWaitingRoom.expiresAtMs - nowTick) / 1000))
    : 0;
  const incomingReopenSecondsLeft = useMemo(() => {
    if (!incomingReopenRoom) return 0;
    const ctrl = getRoomControl(incomingReopenRoom);
    if (ctrl?.phase !== 'reopen_pending') return 0;
    const key = `${incomingReopenRoom.id}_${ctrl.reopenExpiresAtMs ?? incomingReopenRoom.moveCount}`;
    const deadline = reopenLocalDeadlinesRef.current[key] ?? (nowTick + 45_000);
    return Math.max(0, Math.ceil((deadline - nowTick) / 1000));
  }, [incomingReopenRoom, nowTick]);

  return (
    <div
      className={`w-full bg-[#100E13] text-[#F5EFE6] flex flex-col ${
        activeGame ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Compact Game HUD Header */}
      <header className="sticky top-0 h-[68px] min-h-[68px] px-3 sm:px-6 border-b border-white/[0.07] bg-[#18151D]/95 backdrop-blur-xl flex items-center justify-between gap-3 shrink-0 z-50 shadow-[0_8px_30px_rgba(0,0,0,0.22)]">
        <button
          type="button"
          onClick={handleExitGame}
          className="flex items-center gap-2.5 text-left cursor-pointer whitespace-nowrap shrink-0"
        >
          <svg viewBox="0 0 36 36" className="w-8 h-8 shrink-0" aria-hidden="true">
            <rect x="2" y="2" width="32" height="32" rx="8" fill="#2A1E15" stroke="#D97706" strokeWidth="2" />
            <path d="M18 7 L28 18 L18 29 L8 18 Z" fill="none" stroke="#F59E0B" strokeWidth="1.8" />
            <circle cx="18" cy="18" r="4" fill="#E11D48" />
          </svg>
          <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-amber-100">
            G CHAUTARI
          </span>
        </button>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={handleToggleMute}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-[#D6C7B2] cursor-pointer"
            title={muted ? 'आवाज खोल्नुहोस्' : 'आवाज बन्द गर्नुहोस्'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => { setSelectedGameForSocial(null); setShowSocialDrawer(true); }}
            className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-[#F5EFE6] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-4 h-4 text-amber-400" />
            <span className="hidden sm:inline">साथी र च्याट</span>
            {pendingFriendCount > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-rose-500 text-white text-[10px] font-bold">
                {pendingFriendCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowAuthModal(true)}
            className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <User className="w-4 h-4" />
            <span>
              {profile ? profile.displayName : 'साइन-इन'}
            </span>
          </button>
        </div>
      </header>

      {/* Non-blocking Status Banner */}
      {toastBanner && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[80] px-4 py-2.5 rounded-xl border shadow-2xl flex items-center gap-3 max-w-[92vw] bg-[#1E1712] border-amber-400/50 text-xs sm:text-sm text-[#FAF5EB]">
          <span>{toastBanner.text}</span>
          <button
            type="button"
            onClick={() => setToastBanner(null)}
            className="p-0.5 rounded hover:bg-white/10 text-[#A89682] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Viewport: Either Active Game Board OR Chautari Hub */}
      {activeGame ? (
        <main className="flex-1 min-h-0 flex items-center justify-center bg-[#120E0B] overflow-hidden relative">
          {activeGame === 'pasa_ludo' && (
            <PasaLudoGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
              chatBubbles={chatBubbles}
              onSendInGameChat={handleSendInGameChat}
            />
          )}
          {activeGame === 'kaudi_ludo' && (
            <KaudiLudoGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
              chatBubbles={chatBubbles}
              onSendInGameChat={handleSendInGameChat}
            />
          )}
          {activeGame === 'bagh_chal' && (
            <BaghChalGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
              chatBubbles={chatBubbles}
              onSendInGameChat={handleSendInGameChat}
            />
          )}
          {activeGame === 'carrom' && (
            <CarromGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
              chatBubbles={chatBubbles}
              onSendInGameChat={handleSendInGameChat}
            />
          )}
          {activeGame === 'yatra' && <JourneyGame onExit={handleExitGame} />}
          {activeGame === 'tayal_chal' && (
            <TayalChalGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
              chatBubbles={chatBubbles}
              onSendInGameChat={handleSendInGameChat}
            />
          )}
          {playMode === 'online' && activeRoom?.status === 'waiting' && (
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-[#1E1712]/95 px-3 py-2 shadow-xl backdrop-blur-sm">
              <span className="text-[11px] font-semibold text-amber-100 whitespace-nowrap">
                ⏳ Waiting {activeRoom.players.length}/{activeRoom.maxPlayers}
              </span>
              {activeRoom.hostUid === profile?.uid && activeRoom.players.length === activeRoom.maxPlayers && (
                <button type="button" onClick={() => void handleStartGroupWaitingGame()}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white animate-pulse">
                  ▶ खेल सुरु
                </button>
              )}
            </div>
          )}
        </main>
      ) : (
        <main className="flex-1 overflow-y-auto">
          {/* Atmospheric Hero Title Stage */}
          <section className="relative w-full min-h-[390px] sm:min-h-[430px] lg:min-h-[470px] flex items-center overflow-hidden border-b border-white/[0.07] bg-[#100E13]">
            <img
              src="/src/assets/images/hero_chautari_lounge_1795956146967.jpg"
              alt="नेपाली चौतारी खेल बैठक"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#100E13] via-[#100E13]/85 to-[#100E13]/35" />

            <div className="relative z-10 max-w-6xl mx-auto w-full px-5 sm:px-8 py-12">
              <div className="max-w-xl space-y-5">
                <div className="flex items-center gap-3 text-amber-300/90 text-xs font-medium tracking-wide">
                  <span>नेपाली मल्टिप्लेयर खेल चौतारी</span>
                  <span aria-hidden="true">·</span>
                  <span>६ मौलिक खेल</span>
                </div>

                <h1 className="font-display text-[2rem] sm:text-5xl font-extrabold tracking-tight text-[#FAF5EB] leading-[1.15] text-balance drop-shadow-lg">
                  साथीभाइसँग खेल्ने मौलिक नेपाली खेल घर
                </h1>

                <p className="text-sm sm:text-base text-[#D6C7B2] leading-relaxed">
                  पासा लुडो, कौडी चाँगा-पो, बाघचाल, क्याराम बोर्ड र तायलचाल — साथीहरूलाई फ्रेन्ड रिक्वेस्ट पठाउनुहोस्, लाइभ च्याट गर्नुहोस् र आमनेसामने प्रतिस्पर्धा गर्नुहोस्।
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {!profile && (
                    <button
                      type="button"
                      onClick={() => setShowAuthModal(true)}
                      className="px-5 py-3 rounded-xl bg-[#241B14]/90 hover:bg-[#32261D] border border-amber-500/35 text-amber-100 text-sm font-medium cursor-pointer whitespace-nowrap"
                    >
                      प्रोफाइल बनाउनुहोस्
                    </button>
                  )}
                </div>

                <p className="text-xs text-[#A89682] pt-1">
                  क्लिक वा टचबाट खेल छान्नुहोस् · AI विरुद्ध वा साथीसँग अनलाइन मल्टिप्लेयर
                </p>
              </div>
            </div>
          </section>

          {/* 5-Game Gallery */}
          <section className="max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-7">
            {/* Ongoing / Paused / Waiting Games Strip (must resolve before starting a new game) */}
            {profile && unresolvedOnlineRooms.length > 0 && (
              <div className="bg-[#1E1610] border border-amber-500/45 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-semibold text-amber-200 flex items-center gap-2">
                    <PauseCircle className="w-4 h-4 text-amber-400" />
                    <span>चालु तथा रोकिएका खेलहरू ({unresolvedOnlineRooms.length})</span>
                  </h3>
                  <span className="text-[11px] text-amber-300/90">
                    नयाँ खेल खेल्नुअघि यो खेल Replay वा खारेज (Dismiss) गर्नुहोस्
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {unresolvedOnlineRooms.map((rm) => {
                    const meta = GAMES_CATALOG.find((g) => g.id === rm.gameType);
                    const ctrl = getRoomControl(rm);
                    const isPaused = rm.status === 'playing' && ctrl?.phase === 'paused';
                    const isReopenPending = rm.status === 'playing' && ctrl?.phase === 'reopen_pending';
                    const others = rm.players
                      .filter((p) => p.uid !== profile.uid)
                      .map((p) => p.displayName)
                      .join(', ');
                    return (
                      <div
                        key={rm.id}
                        className="p-3 rounded-xl bg-black/30 border border-white/10 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F5EFE6] truncate">
                            {meta?.titleNe} · {others || rm.roomCode}
                          </div>
                          <div className="text-xs font-mono text-[#A89682]">
                            Room: {rm.roomCode} ·{' '}
                            {rm.status === 'waiting'
                              ? 'प्रतीक्षारत (Waiting)'
                              : isPaused
                              ? 'रोकिएको (Paused)'
                              : isReopenPending
                              ? 'Replay अनुरोध...'
                              : 'चालु (Active)'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isReopenPending && (
                            <button
                              type="button"
                              onClick={() => (isPaused ? handleRequestReplayPausedRoom(rm) : handleEnterRoom(rm))}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>{isPaused ? 'फेरि खेल्नुहोस्' : 'खोल्नुहोस्'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDismissOrCancelRoom(rm)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/40 text-rose-200 text-xs font-medium cursor-pointer flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>खारेज</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-2xl font-semibold text-amber-100">
                  खेल छान्नुहोस्
                </h2>
                <p className="text-xs text-[#A89682] mt-1">
                  नेपाली लुडो, बाघचाल, क्याराम बोर्ड, तायलचाल र यात्रा
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {GAMES_CATALOG.map((game) => (
                <article
                  key={game.id}
                  onClick={() => setGameChoice(game.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setGameChoice(game.id); } }}
                  className="min-w-0 cursor-pointer bg-gradient-to-b from-[#211D27] to-[#19161F] border border-white/[0.08] rounded-2xl sm:rounded-[24px] overflow-hidden flex flex-col shadow-[0_12px_30px_rgba(0,0,0,0.22)] hover:border-amber-400/45 hover:-translate-y-0.5 active:scale-[0.99] transition-all duration-200"
                >
                  <div className="relative aspect-[16/11] sm:aspect-[16/10] w-full bg-[#17131E] overflow-hidden">
                    <img
                      src={game.image}
                      alt={game.titleNe}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#1C1510] via-transparent to-transparent" />
                  </div>

                  <div className="p-3 sm:p-5 flex-1 flex flex-col justify-between gap-2.5 sm:gap-4">
                    <div className="space-y-1 sm:space-y-1.5">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2 text-[9px] sm:text-xs text-[#A89682]">
                        <span>{game.titleEn}</span>
                        <span>{game.playersLabel}</span>
                      </div>
                      <h3 className="font-display text-xs sm:text-xl font-semibold text-[#FAF5EB] leading-tight">
                        {game.titleNe}
                      </h3>
                      <p className="hidden sm:block text-sm text-[#CBBBA6] leading-snug">{game.subtitle}</p>
                    </div>

                    {/* Game action will be selected from the Chat Room tabs. */}
                  </div>
                </article>
              ))}
            </div>

          </section>
        </main>
      )}

      {gameChoice && (
        <div className="fixed inset-0 z-[66] bg-black/85 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-2xl border border-amber-500/35 bg-[#1E1712] shadow-2xl overflow-hidden">
            <div className="shrink-0 flex items-center justify-between gap-3 p-4 border-b border-white/10">
              <h3 className="text-base font-semibold text-amber-100">{GAMES_CATALOG.find((g) => g.id === gameChoice)?.titleNe}</h3>
              <button type="button" onClick={() => setGameChoice(null)} className="p-2 rounded-lg text-[#CBBBA6] hover:bg-white/10" aria-label="बन्द"><X className="w-5 h-5" /></button>
            </div>
            <div className="shrink-0 p-4">
              <button
                type="button"
                onClick={() => {
                  if (gameChoice === 'yatra') {
                    setGameChoice(null);
                    handleStartAiGame('yatra');
                    return;
                  }
                  setSelectedGameForSocial(gameChoice);
                  setGameChoice(null);
                  setShowSocialDrawer(true);
                }}
                className="w-full min-h-14 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-lg font-semibold flex items-center justify-center gap-2"
                aria-label="यो खेल खेल्नुहोस्"
                title="खेल"
              >
                {gameChoice === 'yatra' ? '🗺️ यात्रा सुरु गर्नुहोस्' : '🎮'}
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-5">
              <h4 className="text-sm font-semibold text-amber-200 mb-3">खेलका नियम तथा जानकारी</h4>
              <div className="text-sm leading-7 text-[#E6D9C7] space-y-3">
                {gameChoice === 'pasa_ludo' && <p>आफ्नो सबै गोटी सुरक्षित रूपमा घरसम्म पुर्‍याउने लक्ष्य हुन्छ। पासा फ्याँकेर आएको अंकअनुसार गोटी चलाइन्छ। विपक्षीको गोटी काट्न सकिने स्थानमा पुगेमा काटिन्छ। सबै गोटी पहिले घर पुर्‍याउने खेलाडी विजेता हुन्छ।</p>}
                {gameChoice === 'kaudi_ludo' && <p>कौडी फ्याँकेर प्राप्त चालअनुसार आफ्ना गोटी अगाडि बढाइन्छ। सुरक्षित स्थान, काट्ने चाल र घर पुग्ने नियम खेलको बोर्डअनुसार लागू हुन्छन्। आफ्नो सबै गोटी पहिले लक्ष्यमा पुर्‍याउने खेलाडी विजेता हुन्छ।</p>}
                {gameChoice === 'bagh_chal' && <p>यो बाघ र बाख्राबीचको रणनीतिक खेल हो। बाघले बाख्रा उफ्रेर काट्ने प्रयास गर्छ; बाख्राले बाघलाई चाल चल्न नसक्ने गरी घेर्ने प्रयास गर्छ। बाख्राको पक्षले बाघलाई रोक्न सके जित्छ, बाघले आवश्यक बाख्रा काटे जित्छ।</p>}
                {gameChoice === 'carrom' && <p>आफ्नो पक्षका गोटी स्ट्राइकरले पकेटमा हाल्ने लक्ष्य हुन्छ। पालोअनुसार स्ट्राइकर चलाइन्छ। क्वीन पकेट गरेपछि नियमअनुसार कभर गर्नुपर्छ। खेलको स्कोर र बाँकी गोटीअनुसार विजेता निर्धारण हुन्छ।</p>}
                {gameChoice === 'yatra' && <p>आफ्नो जिल्ला नेपाली वा English मा खोज्नुहोस्। OpenStreetMap सडक मार्गबाट काठमाडौंसम्म यात्रा गर्दै १०० भन्दा बढी चौतारीमा Candy मिलाउनुहोस्, वास्तविक पुल, बजार, होटल तथा पर्यटकीय स्थान चिन्नुहोस्। सजिलो बाटोबाट सुरु भएर चरणसँगै कठिनाइ बढ्छ। स्टार कमाएर हथौडा, बम र रकेट किन्न सकिन्छ।</p>}
                {gameChoice === 'tayal_chal' && <p>तायलचालमा पालोअनुसार आफ्नो गोटी बोर्डका मान्य बिन्दु र रेखामा चलाइन्छ। विपक्षीको चाल रोक्ने, रणनीतिक स्थान नियन्त्रण गर्ने र खेलको निर्धारित लक्ष्य पूरा गर्ने प्रयास गरिन्छ।</p>}
                <p className="text-xs text-[#A89682] pt-2 border-t border-white/10">विस्तृत नियम, खेल्ने तरिका, रणनीति र अन्य जानकारी पछि यही पेजमा थपिनेछ।</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Player A: Choose Exit Type (Pause vs Dismiss) Modal */}
      {showExitChoiceModal && playMode === 'online' && activeRoom && (
        <div className="fixed inset-0 z-[85] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border border-amber-400/50 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <PauseCircle className="w-8 h-8 text-amber-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-amber-100">
                खेलबाट कसरी बाहिरिने?
              </h3>
              <p className="text-xs text-[#CBBBA6]">
                तपाईंको अनुरोध अर्को खेलाडीको स्क्रिनमा जानेछ (४५ सेकेन्ड समय)।
              </p>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => handleRequestOnlineExit('pause')}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <PauseCircle className="w-4 h-4" />
                <span>खेल रोक्नुहोस् (Pause अनुरोध — पछि Replay गर्न मिल्ने)</span>
              </button>
              <button
                type="button"
                onClick={() => handleRequestOnlineExit('dismiss')}
                className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>खेल खारेज गर्नुहोस् (Dismiss अनुरोध — सधैँका लागि बन्द)</span>
              </button>
              <button
                type="button"
                onClick={() => setShowExitChoiceModal(false)}
                className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-[#E6D9C7] text-xs font-medium cursor-pointer"
              >
                खेलमै फर्कनुहोस् (रद्द)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Player A: Waiting 45s on Sent Exit (Pause or Dismiss) Request */}
      {playMode === 'online' &&
        activeRoom &&
        activeControl?.phase === 'exit_pending' &&
        activeControl.exitRequestedByUid === profile?.uid && (
          <div className="fixed inset-0 z-[85] bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#1E1712] border border-amber-400/50 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
              <Clock className="w-8 h-8 text-amber-300 mx-auto" />
              <h3 className="font-display text-lg font-bold text-amber-100">
                {activeControl.exitAction === 'dismiss'
                  ? 'खेल खारेज (Dismiss) अनुरोध पठाइयो'
                  : 'खेल रोक्ने (Pause) अनुरोध पठाइयो'}
              </h3>
              <p className="text-xs text-[#CBBBA6]">
                अर्को खेलाडीले स्वीकार गरे{' '}
                {activeControl.exitAction === 'dismiss' ? 'खेल सधैँका लागि Dismiss हुन्छ' : 'खेल Pause हुन्छ'},
                अस्वीकार गरे खेल जारी रहन्छ। जवाफ नआए{' '}
                <span className="font-mono-tabular font-bold text-amber-300">{exitSecondsLeft}s</span>{' '}
                पछि स्वतः{' '}
                {activeControl.exitAction === 'dismiss' ? 'Dismiss' : 'Pause'} भएर बाहिरिन्छ।
              </p>
            </div>
          </div>
        )}

      {/* Player B: Incoming Call-Style Exit Request Popup Anywhere in App */}
      {incomingExitRoom && (
        <div className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border-2 border-amber-400/80 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Clock className="w-9 h-9 text-amber-300 mx-auto animate-pulse" />
            {(() => {
              const ctrl = getRoomControl(incomingExitRoom);
              const meta = GAMES_CATALOG.find((g) => g.id === incomingExitRoom.gameType);
              const isDismissReq = ctrl?.exitAction === 'dismiss';
              return (
                <>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-bold text-[#FAF5EB]">
                      {ctrl?.exitRequestedByName || 'खेलाडी'} ले{' '}
                      {isDismissReq ? 'खेल खारेज (Dismiss)' : 'खेल रोक्न (Pause)'} अनुरोध पठाउनुभयो!
                    </h3>
                    <p className="text-xs text-amber-200">
                      {meta?.titleNe} · Room {incomingExitRoom.roomCode} ·{' '}
                      <span className="font-mono-tabular font-bold">{exitSecondsLeft}s</span>
                    </p>
                  </div>
                  <p className="text-xs text-[#CBBBA6]">
                    {isDismissReq
                      ? 'स्वीकार गरे खेल सधैँका लागि खारेज हुन्छ। अस्वीकार गरे खेल जारी रहन्छ।'
                      : 'स्वीकार गरे खेल Pause हुन्छ (पछि Replay गर्न मिल्छ)। अस्वीकार गरे खेल जारी रहन्छ।'}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={exitDecisionBusy}
                      onClick={() => handleRespondOnlineExit(incomingExitRoom, true)}
                      className={`py-2.5 px-3 rounded-xl disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                        isDismissReq ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                      <span>{isDismissReq ? 'स्वीकार (Dismiss)' : 'स्वीकार (Pause)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exitDecisionBusy}
                      onClick={() => handleRespondOnlineExit(incomingExitRoom, false)}
                      className="py-2.5 px-3 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-50 text-[#FAF5EB] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>अस्वीकार (खेल जारी)</span>
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Outgoing 45s Challenge Waiting Modal */}
      {outgoingChallenge && (
        <div className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border border-amber-400/50 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Gamepad2 className="w-8 h-8 text-amber-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-amber-100">
                {outgoingChallenge.targetUser.displayName} लाई खेल अनुरोध पठाइयो
              </h3>
              <p className="text-xs text-[#CBBBA6]">
                {GAMES_CATALOG.find((g) => g.id === outgoingChallenge.gameType)?.titleNe} · जवाफको प्रतीक्षा
              </p>
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-amber-300">
              {outgoingSecondsLeft}s
            </div>
            <button
              type="button"
              onClick={() => {
                outgoingHandledRef.current = outgoingChallenge.roomId;
                deleteWaitingRoom(outgoingChallenge.roomId);
                setOutgoingChallenge(null);
              }}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-[#E6D9C7] cursor-pointer"
            >
              अनुरोध रद्द गर्नुहोस्
            </button>
          </div>
        </div>
      )}

      {/* Incoming Direct-Screen 45s Challenge Modal */}
      {incomingChallenge && (
        <div className="fixed inset-0 z-[75] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border-2 border-emerald-400/70 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Gamepad2 className="w-9 h-9 text-emerald-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-[#FAF5EB]">
                {incomingChallenge.fromName} ले खेल चुनौती पठाउनुभयो!
              </h3>
              <p className="text-xs text-amber-200">
                {GAMES_CATALOG.find((g) => g.id === incomingChallenge.room.gameType)?.titleNe} ·{' '}
                <span className="font-mono-tabular font-bold">{incomingSecondsLeft}s</span>
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleAcceptIncomingChallenge}
                className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>स्वीकार (खेल्नुहोस्)</span>
              </button>
              <button
                type="button"
                onClick={handleRejectIncomingChallenge}
                className="py-2.5 px-3 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>व्यस्त छु (Reject)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Player A: Waiting 45s on Sent Replay Request */}
      {reopenWaitingRoom && (
        <div className="fixed inset-0 z-[85] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border border-emerald-400/55 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Play className="w-8 h-8 text-emerald-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-amber-100">
                {reopenWaitingRoom.targetName} लाई Replay अनुरोध पठाइयो
              </h3>
              <p className="text-xs text-[#CBBBA6]">
                {GAMES_CATALOG.find((g) => g.id === reopenWaitingRoom.room.gameType)?.titleNe} · जवाफको प्रतीक्षा
              </p>
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-emerald-300">
              {reopenWaitingSecondsLeft}s
            </div>
            <button
              type="button"
              onClick={handleCancelReopenWaiting}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-[#E6D9C7] cursor-pointer"
            >
              अनुरोध रद्द गर्नुहोस्
            </button>
          </div>
        </div>
      )}

      {/* Player B: Incoming Call-Style 45s Replay Request Popup Anywhere */}
      {incomingReopenRoom && (
        <div className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border-2 border-emerald-400/80 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Play className="w-9 h-9 text-emerald-300 mx-auto animate-pulse" />
            {(() => {
              const ctrl = getRoomControl(incomingReopenRoom);
              const meta = GAMES_CATALOG.find((g) => g.id === incomingReopenRoom.gameType);
              return (
                <>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-bold text-[#FAF5EB]">
                      {ctrl?.reopenRequestedByName || 'खेलाडी'} ले रोकिएको खेल फेरि खेल्न अनुरोध पठाउनुभयो!
                    </h3>
                    <p className="text-xs text-amber-200">
                      {meta?.titleNe} · Room {incomingReopenRoom.roomCode} ·{' '}
                      <span className="font-mono-tabular font-bold">{incomingReopenSecondsLeft}s</span>
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={reopenDecisionBusy}
                      onClick={() => handleRespondIncomingReopen(incomingReopenRoom, true)}
                      className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>स्वीकार (खेल्नुहोस्)</span>
                    </button>
                    <button
                      type="button"
                      disabled={reopenDecisionBusy}
                      onClick={() => handleRespondIncomingReopen(incomingReopenRoom, false)}
                      className="py-2.5 px-3 rounded-xl bg-rose-600/80 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>अस्वीकार</span>
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Modals & Drawers */}
      <AuthProfileModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        authUser={authUser}
        profile={profile}
        onProfileCreated={(created) => setProfile(created)}
        onAuthRefreshed={() => setAuthRefreshTick((t) => t + 1)}
      />

      <SocialDrawer
        isOpen={showSocialDrawer}
        onClose={() => setShowSocialDrawer(false)}
        onOpenProfile={() => setShowAuthModal(true)}
        currentUser={profile}
        friendRequests={friendRequests}
        chatThreads={chatThreads}
        hasUnresolvedRoom={hasUnresolvedRoom}
        onRequireLogin={() => {
          setShowSocialDrawer(false);
          setShowAuthModal(true);
        }}
        onEnterRoom={handleEnterRoom}
        onOpenMultiplayer={() => setShowLobbyModal(true)}
        selectedGame={selectedGameForSocial}
        activeRoom={activeRoom}
        onStartAiGame={(gameType) => {
          handleStartAiGame(gameType);
          setShowSocialDrawer(false);
          setSelectedGameForSocial(null);
        }}
        onStartOutgoingChallenge={(room, targetUser, keepRoom = false) => {
          outgoingHandledRef.current = null;
          setOutgoingChallenge({
            roomId: room.id,
            gameType: room.gameType,
            targetUser,
            expiresAtMs: getRoomInvite(room)?.expiresAtMs || Date.now() + 45_000,
            keepRoomOnTimeout: keepRoom,
          });
        }}
      />

      {playMode === 'online' && activeRoom && activeRoom.maxPlayers > 2 && (
        <button type="button" onClick={() => setShowSocialDrawer(true)}
          className="fixed right-3 top-20 z-[75] flex items-center gap-2 rounded-full border border-emerald-400/40 bg-[#1E1712]/95 px-3 py-2 text-xs font-bold text-emerald-100 shadow-xl backdrop-blur-sm">
          👥 Friends <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px]">{activeRoom.players.length}/{activeRoom.maxPlayers}</span>
        </button>
      )}
      {playMode === 'online' && activeRoom && activeRoom.maxPlayers > 2 && (
        <div className="fixed bottom-4 left-3 z-[65] flex flex-col items-start gap-2">
          {showGroupRoomChat && (
            <section className="w-[min(88vw,340px)] overflow-hidden rounded-2xl border border-amber-400/30 bg-[#1E1712]/95 shadow-2xl backdrop-blur-md">
              <header className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                <strong className="text-xs text-amber-100">👥 Group Room Chat · {activeRoom.players.length}/{activeRoom.maxPlayers}</strong>
                <button type="button" onClick={() => setShowGroupRoomChat(false)} className="rounded-md p-1 text-[#CBBBA6] hover:bg-white/10" aria-label="च्याट बन्द"><X className="h-4 w-4" /></button>
              </header>
              <div className="max-h-52 min-h-24 space-y-2 overflow-y-auto p-3">
                {groupRoomMessages.length === 0 ? <p className="py-5 text-center text-[11px] text-[#A89682]">अहिलेसम्म सन्देश छैन।</p> : groupRoomMessages.map((message) => (
                  <div key={message.id} className={`flex ${message.senderUid === profile?.uid ? 'justify-end' : 'justify-start'}`}>
                    <div
                      onContextMenu={(event) => {
                        event.preventDefault();
                        if (!window.confirm('यो सन्देश आफ्नो मोबाइलको Chat History बाट हटाउने?')) return;
                        setGroupRoomMessages((previous) => {
                          const next = previous.filter((item) => item.id !== message.id);
                          try { localStorage.setItem('khelghar.groupchat.' + activeRoom.id, JSON.stringify(next)); } catch {}
                          return next;
                        });
                      }}
                      onTouchStart={() => {
                        groupChatLongPressRef.current = setTimeout(() => {
                          if (!window.confirm('यो सन्देश आफ्नो मोबाइलको Chat History बाट हटाउने?')) return;
                          setGroupRoomMessages((previous) => {
                            const next = previous.filter((item) => item.id !== message.id);
                            try { localStorage.setItem('khelghar.groupchat.' + activeRoom.id, JSON.stringify(next)); } catch {}
                            return next;
                          });
                        }, 650);
                      }}
                      onTouchEnd={() => { if (groupChatLongPressRef.current) clearTimeout(groupChatLongPressRef.current); }}
                      onTouchMove={() => { if (groupChatLongPressRef.current) clearTimeout(groupChatLongPressRef.current); }}
                      className={`max-w-[85%] rounded-xl px-2.5 py-1.5 ${message.senderUid === profile?.uid ? 'bg-amber-600/30 text-amber-50' : 'bg-white/10 text-[#F5EFE6]'}`}
                    >
                      <div className="mb-0.5 text-[9px] opacity-70">{message.senderUid === profile?.uid ? 'तपाईं' : message.senderName}</div>
                      <p className="break-words text-xs">{message.text}</p>
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={(event) => {
                event.preventDefault();
                const value = groupRoomChatDraft.trim();
                if (!value || !activeRoom) return;
                const message = { id: crypto.randomUUID(), senderUid: profile?.uid || '', senderName: profile?.displayName || 'तपाईं', text: value.slice(0,240), createdAt: Date.now() };
                setGroupRoomMessages((previous) => {
                  const next = [...previous, message].slice(-100);
                  try { localStorage.setItem('khelghar.groupchat.' + activeRoom.id, JSON.stringify(next)); } catch {}
                  return next;
                });
                void sendGroupRoomChat(activeRoom.id, value).catch(() => showToast('सन्देश पठाउन सकिएन।', 'warn'));
                setGroupRoomChatDraft('');
              }} className="flex gap-1.5 border-t border-white/10 p-2">
                <input value={groupRoomChatDraft} onChange={(event) => setGroupRoomChatDraft(event.target.value)} maxLength={240} placeholder="सन्देश लेख्नुहोस्…" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-xs text-white outline-none focus:border-amber-400" />
                <button type="submit" disabled={!groupRoomChatDraft.trim()} className="rounded-lg bg-amber-600 px-3 text-xs font-bold text-white disabled:opacity-40">पठाऊ</button>
              </form>
            </section>
          )}
          <button type="button" onClick={() => setShowGroupRoomChat((value) => !value)} className="flex items-center gap-2 rounded-full border border-amber-400/40 bg-[#1E1712]/95 px-3 py-2 text-xs font-bold text-amber-100 shadow-xl">
            💬 Group Chat {groupRoomMessages.length > 0 && <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] text-black">{groupRoomMessages.length}</span>}
          </button>
        </div>
      )}

      <GameLobbyModal
        initialGameType={selectedGameForSocial}
        isOpen={showLobbyModal}
        onClose={() => { setShowLobbyModal(false); setSelectedGameForSocial(null); }}
        currentUser={profile}
        friendRequests={friendRequests}
        onStartOutgoingChallenge={(room, targetUser) => {
          outgoingHandledRef.current = null;
          setOutgoingChallenge({
            roomId: room.id,
            gameType: room.gameType,
            targetUser,
            expiresAtMs: getRoomInvite(room)?.expiresAtMs || Date.now() + 45_000,
            keepRoomOnTimeout: true,
          });
        }}
        hasPendingInvite={Boolean(outgoingChallenge && outgoingChallenge.roomId === activeRoom?.id)}
        activeRoom={activeRoom}
        publicRooms={publicRooms}
        pausedRooms={unresolvedOnlineRooms}
        hasUnresolvedRoom={hasUnresolvedRoom}
        onRequireLogin={() => {
          setShowLobbyModal(false);
          setShowAuthModal(true);
        }}
        onRoomJoined={(room) => {
          if (room) {
            setShowLobbyModal(false);
            setSelectedGameForSocial(null);
            void handleEnterRoom(room);
          } else {
            setActiveRoom(null);
          }
        }}
        onReopenRoom={handleRequestReplayPausedRoom}
        onDismissRoom={handleDismissOrCancelRoom}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GameShell />
    </ErrorBoundary>
  );
}
