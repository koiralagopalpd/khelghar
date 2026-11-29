import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  Bot,
  Check,
  Clock,
  Gamepad2,
  Globe,
  MessageSquare,
  PauseCircle,
  Play,
  Trophy,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  deleteWaitingRoom,
  fetchRecentThreadMessages,
  getPairId,
  getRoomById,
  getServerNowMs,
  joinGameRoomByCode,
  sendChatMessage,
  sendInGameChatBurst,
  startGameRoom,
  subscribeChatMessages,
  subscribeFriendRequests,
  subscribeLeaderboard,
  subscribeMyActiveRooms,
  subscribeMyChats,
  subscribePublicWaitingRooms,
  subscribeRoom,
  subscribeUserProfile,
  toMillis,
  touchUserPresence,
  updateRoomControl,
} from './lib/firestoreService';
import {
  clearActiveSession,
  loadActiveSession,
  saveActiveSession,
} from './lib/sessionStorage';
import { soundFX } from './lib/sound';
import {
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
import { GameLobbyModal } from './components/GameLobbyModal';
import { PasaLudoGame } from './components/games/PasaLudoGame';
import { KaudiLudoGame } from './components/games/KaudiLudoGame';
import { BaghChalGame } from './components/games/BaghChalGame';
import { CarromGame } from './components/games/CarromGame';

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
}

interface IncomingChallenge {
  room: GameRoom;
  fromUid: string;
  fromName: string;
  expiresAtMs: number;
}

function GameShell() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [leaderboard, setLeaderboard] = useState<UserProfile[]>([]);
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
  const [showSocialDrawer, setShowSocialDrawer] = useState(false);
  const [showLobbyModal, setShowLobbyModal] = useState(false);
  const [muted, setMuted] = useState(() => soundFX.isMuted());

  const [outgoingChallenge, setOutgoingChallenge] = useState<OutgoingChallenge | null>(null);
  const [incomingChallenge, setIncomingChallenge] = useState<IncomingChallenge | null>(null);
  const [reopenPrompt, setReopenPrompt] = useState<{ room: GameRoom; fromName: string } | null>(null);
  const [exitDecisionBusy, setExitDecisionBusy] = useState(false);
  const [toastBanner, setToastBanner] = useState<{ text: string; tone: 'info' | 'warn' | 'success' } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [chatBubbles, setChatBubbles] = useState<Record<string, string>>({});

  const seenChatMsgIdsRef = useRef<Set<string>>(new Set());
  const lastSeenThreadAtRef = useRef<Record<string, number>>({});
  const threadsInitializedRef = useRef(false);
  const bubbleTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const outgoingHandledRef = useRef<string | null>(null);
  const autoPausedExitKeyRef = useRef<string | null>(null);
  const lastRoomControlPhaseRef = useRef<string | null>(null);
  const exitLocalDeadlinesRef = useRef<Record<string, number>>({});

  const showToast = useCallback((text: string, tone: 'info' | 'warn' | 'success' = 'info') => {
    setToastBanner({ text, tone });
  }, []);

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

  // Anchor a clean local 45s deadline per exit_pending event (immune to phone clock skew)
  useEffect(() => {
    if (!activeRoom || activeControl?.phase !== 'exit_pending') return;
    const key = `${activeRoom.id}_${activeRoom.moveCount}`;
    if (!exitLocalDeadlinesRef.current[key]) {
      exitLocalDeadlinesRef.current[key] = Date.now() + 45_000;
    }
  }, [activeRoom, activeControl?.phase]);

  // 1-second ticker whenever a 45s timer is active
  const needsCountdownTick = Boolean(
    outgoingChallenge || incomingChallenge || activeControl?.phase === 'exit_pending'
  );
  useEffect(() => {
    if (!needsCountdownTick) return;
    setNowTick(Date.now());
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [needsCountdownTick]);

  // Persist active session across refresh & browser backgrounding
  useEffect(() => {
    const syncSession = () => {
      if (activeGame || activeRoom) {
        saveActiveSession({
          activeGame,
          playMode,
          activeRoomId: activeRoom?.id ?? null,
        });
      }
    };
    syncSession();
    window.addEventListener('pagehide', syncSession);
    document.addEventListener('visibilitychange', syncSession);
    return () => {
      window.removeEventListener('pagehide', syncSession);
      document.removeEventListener('visibilitychange', syncSession);
    };
  }, [activeGame, playMode, activeRoom]);

  // Presence heartbeat while logged in & visible
  useEffect(() => {
    if (!profile) return;
    touchUserPresence(profile);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        touchUserPresence(profile);
      }
    }, 25_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        touchUserPresence(profile);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [profile]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setFriendRequests([]);
        setLeaderboard([]);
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

  // Firestore listeners (only attached when authenticated & email verified)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (!firebaseUser.emailVerified) {
      setShowAuthModal(true);
      return;
    }

    let promptedOnce = false;
    const unsubProfile = subscribeUserProfile(firebaseUser.uid, (prof) => {
      setProfile(prof);
      if (!prof && !promptedOnce) {
        promptedOnce = true;
        setShowAuthModal(true);
      }
    });
    const unsubFriends = subscribeFriendRequests(firebaseUser.uid, setFriendRequests);
    const unsubBoard = subscribeLeaderboard(setLeaderboard);
    const unsubRooms = subscribePublicWaitingRooms(setPublicRooms);

    // Restore saved online room ONLY on page refresh if it is still actively playing
    if (pendingRoomId) {
      getRoomById(pendingRoomId)
        .then((rm) => {
          setPendingRoomId(null);
          if (rm && rm.status === 'playing' && rm.playerUids.includes(firebaseUser.uid)) {
            const ctrl = getRoomControl(rm);
            if (ctrl?.phase === 'paused' || ctrl?.phase === 'dismissed') {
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

    // Track user's playing/waiting rooms passively for Dashboard & Lobby,
    // surfacing ONLY an active incoming exit_pending request directed at this player.
    const unsubMyActive = subscribeMyActiveRooms(firebaseUser.uid, (myRooms) => {
      setMyActiveRooms(myRooms);
      const pendingExitRoom = myRooms.find((r) => {
        if (r.status !== 'playing') return false;
        const ctrl = getRoomControl(r);
        return (
          ctrl?.phase === 'exit_pending' &&
          ctrl.exitRequestedByUid &&
          ctrl.exitRequestedByUid !== firebaseUser.uid &&
          activeRoomRef.current?.id !== r.id
        );
      });
      if (pendingExitRoom) {
        lastRoomControlPhaseRef.current = 'exit_pending';
        setShowSocialDrawer(false);
        setShowLobbyModal(false);
        setActiveRoom(pendingExitRoom);
        setPlayMode('online');
        setActiveGame(pendingExitRoom.gameType);
      }
    });

    return () => {
      unsubProfile();
      unsubFriends();
      unsubBoard();
      unsubRooms();
      unsubMyActive();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, firebaseUser, authRefreshTick]);

  // Listen to my chat threads for instant incoming Challenges, Rejects, Reopens, Exit Requests & In-Game Bubbles
  const outgoingRef = useRef(outgoingChallenge);
  outgoingRef.current = outgoingChallenge;
  const activeRoomRef = useRef(activeRoom);
  activeRoomRef.current = activeRoom;

  useEffect(() => {
    if (!authReady || !firebaseUser?.emailVerified) return;
    const myUid = firebaseUser.uid;
    const unsub = subscribeMyChats(myUid, async (threads) => {
      const serverNow = getServerNowMs();
      const isInitialSnapshot = !threadsInitializedRef.current;
      threadsInitializedRef.current = true;

      for (const th of threads) {
        const lastAt = toMillis(th.lastMessageAt);
        const prevSeenAt = lastSeenThreadAtRef.current[th.id] || 0;
        lastSeenThreadAtRef.current[th.id] = Math.max(prevSeenAt, lastAt);

        if (th.lastSenderUid === myUid) continue;
        if (isInitialSnapshot) {
          if (!lastAt || serverNow - lastAt > 90_000) continue;
        } else if (lastAt && lastAt <= prevSeenAt) {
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
                deleteWaitingRoom(curOut.roomId);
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
            const serverRemaining = inv?.expiresAtMs ? inv.expiresAtMs - serverNow : 45_000;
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
            if (rm && rm.status === 'playing' && ctrl?.phase === 'exit_pending' && ctrl.exitRequestedByUid !== myUid) {
              lastRoomControlPhaseRef.current = 'exit_pending';
              setShowSocialDrawer(false);
              setShowLobbyModal(false);
              setActiveRoom(rm);
              setPlayMode('online');
              setActiveGame(rm.gameType);
            }
            continue;
          }

          if (m.inviteGameType === 'REOPEN' && m.inviteRoomId) {
            if (isInitialSnapshot && ageMs > 60_000) continue;
            if (activeRoomRef.current?.id === m.inviteRoomId) continue;
            const rm = await getRoomById(m.inviteRoomId);
            const ctrl = getRoomControl(rm);
            if (rm && rm.status === 'playing' && ctrl?.phase !== 'paused' && ctrl?.phase !== 'dismissed') {
              soundFX.playPlace();
              setReopenPrompt({ room: rm, fromName: m.senderName });
            }
          }
        }
      }
    });
    return () => unsub();
  }, [authReady, firebaseUser, showToast, triggerBubble]);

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
        rm.players.length >= 2 &&
        rm.hostUid === profile.uid &&
        outgoingHandledRef.current !== challengeRoomId
      ) {
        outgoingHandledRef.current = challengeRoomId;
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
    deleteWaitingRoom(roomId);
    sendChatMessage({
      sender: profile,
      recipientUid: targetUser.uid,
      text: `⌛ ${targetUser.displayName} ले ४५ सेकेन्डमा जवाफ दिनुभएन।`,
      inviteRoomId: roomId,
      inviteGameType: 'TIMEOUT',
    }).catch(() => {});
    showToast(`${targetUser.displayName} ले ४५ सेकेन्डमा जवाफ दिनुभएन।`, 'warn');
  }, [nowTick, outgoingChallenge, profile, showToast]);

  // Incoming Challenge 45s auto-expire + auto-dismiss if host cancels or room disappears
  useEffect(() => {
    if (!incomingChallenge) return;
    if (nowTick >= incomingChallenge.expiresAtMs) {
      setIncomingChallenge(null);
      return;
    }
    const unsub = subscribeRoom(incomingChallenge.room.id, (rm) => {
      if (!rm || rm.status !== 'waiting') {
        setIncomingChallenge(null);
      }
    });
    return () => unsub();
  }, [nowTick, incomingChallenge]);

  // Active Multiplayer Room listener + Pause / Dismiss sync
  useEffect(() => {
    if (!activeRoom?.id || !firebaseUser) return;
    const unsub = subscribeRoom(activeRoom.id, (updated) => {
      if (!updated) {
        setActiveRoom(null);
        setActiveGame(null);
        clearActiveSession();
        return;
      }
      const ctrl = getRoomControl(updated);
      const ctrlPhase = ctrl?.phase ?? 'active';

      if (ctrlPhase === 'paused' && lastRoomControlPhaseRef.current !== 'paused') {
        lastRoomControlPhaseRef.current = 'paused';
        setActiveRoom(null);
        setActiveGame(null);
        setShowLobbyModal(false);
        clearActiveSession();
        showToast('⏸️ खेल Pause गरियो — पछि फेरि खोल्न सक्नुहुन्छ।', 'info');
        return;
      }

      if (updated.status === 'finished' && ctrlPhase === 'dismissed') {
        lastRoomControlPhaseRef.current = 'dismissed';
        setActiveRoom(null);
        setActiveGame(null);
        setShowLobbyModal(false);
        clearActiveSession();
        showToast('❌ खेल खारेज (Dismiss) गरियो।', 'warn');
        return;
      }

      lastRoomControlPhaseRef.current = ctrlPhase;
      setActiveRoom(updated);
      if (updated.status === 'playing' || (updated.status === 'finished' && updated.winnerUid)) {
        setShowLobbyModal(false);
        setShowSocialDrawer(false);
        setPlayMode('online');
        setActiveGame(updated.gameType);
      }
    });
    return () => unsub();
  }, [activeRoom?.id, firebaseUser, showToast]);

  // Auto-pause after 45s if Exit Request gets no reaction (with 2.5s non-requester fallback so B never hangs at 0s)
  useEffect(() => {
    if (!activeRoom || !profile) return;
    const ctrl = getRoomControl(activeRoom);
    if (!ctrl || ctrl.phase !== 'exit_pending') return;

    const key = `${activeRoom.id}_${activeRoom.moveCount}`;
    const localDeadline = exitLocalDeadlinesRef.current[key] ?? (Date.now() + 45_000);
    const isRequester = ctrl.exitRequestedByUid === profile.uid;
    const triggerAt = isRequester ? localDeadline : localDeadline + 2500;
    if (nowTick < triggerAt) return;

    if (autoPausedExitKeyRef.current === key) return;
    autoPausedExitKeyRef.current = key;

    (async () => {
      try {
        const fresh = (await getRoomById(activeRoom.id)) ?? activeRoom;
        const freshCtrl = getRoomControl(fresh);
        if (fresh.status !== 'playing' || freshCtrl?.phase !== 'exit_pending') {
          lastRoomControlPhaseRef.current = freshCtrl?.phase ?? 'paused';
          setActiveRoom(null);
          setActiveGame(null);
          setShowLobbyModal(false);
          clearActiveSession();
          return;
        }

        await updateRoomControl({
          room: fresh,
          control: {
            phase: 'paused',
            pausedByUid: freshCtrl.exitRequestedByUid || profile.uid,
            pausedAtMs: Date.now(),
          },
          statusOverride: 'playing',
        });

        const others = fresh.players.filter((p) => p.uid !== profile.uid);
        others.forEach((o) => {
          sendChatMessage({
            sender: profile,
            recipientUid: o.uid,
            text: `⏸️ ४५ सेकेन्डमा जवाफ नआएकाले खेल स्वतः Pause भयो (Room: ${fresh.roomCode})।`,
            inviteRoomId: fresh.id,
            inviteGameType: 'PAUSE',
          }).catch(() => {});
        });
        lastRoomControlPhaseRef.current = 'paused';
        setActiveRoom(null);
        setActiveGame(null);
        setShowLobbyModal(false);
        clearActiveSession();
        showToast('⏸️ ४५ सेकेन्डमा जवाफ नआएकाले खेल स्वतः Pause गरियो।', 'info');
      } catch {
        // Fallback return cleanly to dashboard if room already changed
        setActiveRoom(null);
        setActiveGame(null);
        setShowLobbyModal(false);
        clearActiveSession();
      }
    })();
  }, [activeRoom, profile, nowTick, showToast]);

  const pausedRooms = useMemo(
    () =>
      myActiveRooms.filter(
        (r) => r.status === 'playing' && getRoomControl(r)?.phase === 'paused'
      ),
    [myActiveRooms]
  );

  const liveOrPausedRooms = useMemo(
    () =>
      myActiveRooms.filter((r) => {
        if (r.status !== 'playing') return false;
        const ctrl = getRoomControl(r);
        return ctrl?.phase !== 'dismissed';
      }),
    [myActiveRooms]
  );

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
    setActiveRoom(null);
    setPlayMode('ai');
    setActiveGame(gameType);
  };

  const handleOpenOnlineForGame = () => {
    if (!profile) {
      setShowAuthModal(true);
      return;
    }
    setShowLobbyModal(true);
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
      lastRoomControlPhaseRef.current = ctrl?.phase ?? 'active';
      setActiveRoom(fresh);
      if (fresh.status === 'playing') {
        setPlayMode('online');
        setActiveGame(fresh.gameType);
        setShowLobbyModal(false);
        setShowSocialDrawer(false);
      } else {
        setShowLobbyModal(true);
      }
    } catch {
      lastRoomControlPhaseRef.current = getRoomControl(room)?.phase ?? 'active';
      setActiveRoom(room);
      if (room.status === 'playing') {
        setPlayMode('online');
        setActiveGame(room.gameType);
        setShowLobbyModal(false);
      } else {
        setShowLobbyModal(true);
      }
    }
  };

  const handleRequestOnlineExit = useCallback(async () => {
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
      if (curCtrl?.phase === 'exit_pending') return;

      const control: RoomControlMeta = {
        phase: 'exit_pending',
        exitRequestedByUid: profile.uid,
        exitRequestedByName: profile.displayName,
        exitExpiresAtMs: Date.now() + 45_000,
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
      exitLocalDeadlinesRef.current[`${updatedLocal.id}_${updatedLocal.moveCount}`] = Date.now() + 45_000;
      lastRoomControlPhaseRef.current = 'exit_pending';
      setActiveRoom(updatedLocal);

      // Also notify opponent via chat thread in case they are outside the board screen
      const others = fresh.players.filter((p) => p.uid !== profile.uid);
      others.forEach((o) => {
        sendChatMessage({
          sender: profile,
          recipientUid: o.uid,
          text: `🚪 ${profile.displayName} खेलबाट बाहिरिन अनुरोध पठाउनुभयो (Room: ${fresh.roomCode})।`,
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
  }, [activeRoom, profile, showToast]);

  const handleRespondOnlineExit = async (acceptPause: boolean) => {
    if (!activeRoom || !profile || exitDecisionBusy) return;
    setExitDecisionBusy(true);
    try {
      const fresh = (await getRoomById(activeRoom.id)) ?? activeRoom;
      const ctrl = getRoomControl(fresh);
      if (fresh.status !== 'playing' || ctrl?.phase === 'paused' || ctrl?.phase === 'dismissed') {
        lastRoomControlPhaseRef.current = ctrl?.phase ?? 'paused';
        setActiveRoom(null);
        setActiveGame(null);
        setShowLobbyModal(false);
        clearActiveSession();
        return;
      }
      if (acceptPause) {
        lastRoomControlPhaseRef.current = 'paused';
        await updateRoomControl({
          room: fresh,
          control: {
            phase: 'paused',
            pausedByUid: ctrl?.exitRequestedByUid || profile.uid,
            pausedAtMs: Date.now(),
          },
          statusOverride: 'playing',
        });
        const others = fresh.players.filter((p) => p.uid !== profile.uid);
        others.forEach((o) => {
          sendChatMessage({
            sender: profile,
            recipientUid: o.uid,
            text: `⏸️ ${profile.displayName} ले Exit स्वीकार गर्नुभयो — खेल Pause भयो।`,
            inviteRoomId: fresh.id,
            inviteGameType: 'PAUSE',
          }).catch(() => {});
        });
        setActiveRoom(null);
        setActiveGame(null);
        clearActiveSession();
        showToast('⏸️ खेल Pause गरियो — पछि फेरि खोल्न सक्नुहुन्छ।', 'info');
      } else {
        lastRoomControlPhaseRef.current = 'dismissed';
        await updateRoomControl({
          room: fresh,
          control: {
            phase: 'dismissed',
          },
          statusOverride: 'finished',
        });
        const others = fresh.players.filter((p) => p.uid !== profile.uid);
        others.forEach((o) => {
          sendChatMessage({
            sender: profile,
            recipientUid: o.uid,
            text: `❌ ${profile.displayName} ले बाहिरिन अस्वीकार गरेकाले खेल Dismiss गरियो।`,
            inviteRoomId: fresh.id,
            inviteGameType: 'DISMISS',
          }).catch(() => {});
        });
        setActiveRoom(null);
        setActiveGame(null);
        clearActiveSession();
        showToast('❌ खेल खारेज (Dismiss) गरियो।', 'warn');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'जवाफ पठाउन सकिएन।', 'warn');
    } finally {
      setExitDecisionBusy(false);
    }
  };

  const handleReopenPausedRoom = async (room: GameRoom) => {
    if (!profile) return;
    try {
      const fresh = (await getRoomById(room.id)) ?? room;
      if (fresh.status === 'finished') {
        showToast('यो खेल पहिले नै समाप्त भइसकेको छ।', 'warn');
        return;
      }
      lastRoomControlPhaseRef.current = 'active';
      const nextControl: RoomControlMeta = {
        phase: 'active',
        reopenRequestedByUid: profile.uid,
        reopenRequestedByName: profile.displayName,
      };
      await updateRoomControl({
        room: fresh,
        control: nextControl,
        statusOverride: 'playing',
      });
      const others = fresh.players.filter((p) => p.uid !== profile.uid);
      others.forEach((o) => {
        sendChatMessage({
          sender: profile,
          recipientUid: o.uid,
          text: `▶️ ${profile.displayName} ले रोकिएको खेल फेरि खोल्नुभयो (Room: ${fresh.roomCode})!`,
          inviteRoomId: fresh.id,
          inviteGameType: 'REOPEN',
        }).catch(() => {});
      });
      const reopenedRoom: GameRoom = {
        ...fresh,
        moveCount: fresh.moveCount + 1,
        gameState: { ...(fresh.gameState || {}), _roomControl: nextControl },
      };
      setActiveRoom(reopenedRoom);
      setPlayMode('online');
      setActiveGame(fresh.gameType);
      setShowLobbyModal(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'खेल फेरि खोल्न सकिएन।', 'warn');
    }
  };

  const handleDismissPausedRoom = async (room: GameRoom) => {
    if (!profile) return;
    try {
      const fresh = (await getRoomById(room.id)) ?? room;
      if (fresh.status !== 'playing') {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
        return;
      }
      await updateRoomControl({
        room: fresh,
        control: { phase: 'dismissed' },
        statusOverride: 'finished',
      });
      setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
      const others = fresh.players.filter((p) => p.uid !== profile.uid);
      others.forEach((o) => {
        sendChatMessage({
          sender: profile,
          recipientUid: o.uid,
          text: `🗑️ ${profile.displayName} ले खेल खारेज (Dismiss) गर्नुभयो।`,
          inviteRoomId: fresh.id,
          inviteGameType: 'DISMISS',
        }).catch(() => {});
      });
      showToast('खेल खारेज (Dismiss) गरियो।', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'खेल खारेज गर्न सकिएन।', 'warn');
    }
  };

  const handleExitGame = () => {
    if (playMode === 'online' && activeRoom && activeRoom.status === 'playing') {
      handleRequestOnlineExit();
      return;
    }
    setActiveGame(null);
    if (activeRoom?.status === 'finished' || activeRoom?.status === 'waiting') {
      setActiveRoom(null);
    }
    clearActiveSession();
  };

  const handleAcceptIncomingChallenge = async () => {
    if (!incomingChallenge || !profile) return;
    const { room } = incomingChallenge;
    setIncomingChallenge(null);
    setShowSocialDrawer(false);
    try {
      const joined = await joinGameRoomByCode(room.id, profile);
      lastRoomControlPhaseRef.current = 'active';
      setActiveRoom(joined);
      setShowLobbyModal(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'खेलमा जोडिन सकिएन।', 'warn');
    }
  };

  const handleRejectIncomingChallenge = async () => {
    if (!incomingChallenge || !profile) return;
    const { room, fromUid } = incomingChallenge;
    setIncomingChallenge(null);
    await sendChatMessage({
      sender: profile,
      recipientUid: fromUid,
      text: `⛔ ${profile.displayName} अहिले व्यस्त हुनुहुन्छ (खेल अस्वीकार)।`,
      inviteRoomId: room.id,
      inviteGameType: 'REJECT',
    }).catch(() => {});
  };

  const handleSendInGameChat = useCallback(
    (text: string) => {
      const myKey = profile?.uid || 'local';
      triggerBubble(myKey, text);
      if (playMode === 'online' && activeRoom && profile) {
        sendInGameChatBurst({ sender: profile, room: activeRoom, text }).catch(() => {});
      }
    },
    [playMode, activeRoom, profile, triggerBubble]
  );

  const outgoingSecondsLeft = outgoingChallenge
    ? Math.max(0, Math.ceil((outgoingChallenge.expiresAtMs - nowTick) / 1000))
    : 0;
  const incomingSecondsLeft = incomingChallenge
    ? Math.max(0, Math.ceil((incomingChallenge.expiresAtMs - nowTick) / 1000))
    : 0;
  const exitSecondsLeft = useMemo(() => {
    if (!activeRoom || activeControl?.phase !== 'exit_pending') return 0;
    const key = `${activeRoom.id}_${activeRoom.moveCount}`;
    const deadline = exitLocalDeadlinesRef.current[key] ?? (nowTick + 45_000);
    return Math.max(0, Math.ceil((deadline - nowTick) / 1000));
  }, [activeRoom, activeControl?.phase, nowTick]);

  return (
    <div
      className={`w-full bg-[#120E0B] text-[#F5EFE6] flex flex-col ${
        activeGame ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Compact Game HUD Header */}
      <header className="h-16 px-4 sm:px-6 border-b border-amber-500/15 bg-[#17120E]/95 flex items-center justify-between gap-4 shrink-0 z-30">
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
            चौतारी खेल घर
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
            onClick={() => setShowSocialDrawer(true)}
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
            onClick={handleOpenOnlineForGame}
            className="px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-medium text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Globe className="w-4 h-4" />
            <span className="hidden sm:inline">मल्टिप्लेयर रुम</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAuthModal(true)}
            className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <User className="w-4 h-4" />
            <span>
              {profile ? `${profile.displayName} · ${profile.totalScore}` : 'साइन-इन'}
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
        </main>
      ) : (
        <main className="flex-1 overflow-y-auto">
          {/* Atmospheric Hero Title Stage */}
          <section className="relative w-full min-h-[340px] lg:min-h-[390px] flex items-center overflow-hidden border-b border-amber-500/15">
            <img
              src="/src/assets/images/hero_chautari_lounge_1795956146967.jpg"
              alt="नेपाली चौतारी खेल बैठक"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#120E0B] via-[#120E0B]/85 to-[#120E0B]/30" />

            <div className="relative z-10 max-w-6xl mx-auto w-full px-5 sm:px-8 py-10">
              <div className="max-w-xl space-y-4">
                <div className="flex items-center gap-3 text-amber-300/90 text-xs font-medium tracking-wide">
                  <span>नेपाली मल्टिप्लेयर खेल चौतारी</span>
                  <span aria-hidden="true">·</span>
                  <span>४ मौलिक खेल</span>
                </div>

                <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#FAF5EB] leading-tight text-balance">
                  साथीभाइसँग खेल्ने मौलिक नेपाली खेल घर
                </h1>

                <p className="text-sm sm:text-base text-[#D6C7B2] leading-relaxed">
                  पासा लुडो, कौडी चाँगा-पो, बाघचाल र क्याराम बोर्ड — साथीहरूलाई फ्रेन्ड रिक्वेस्ट पठाउनुहोस्, लाइभ च्याट गर्नुहोस् र आमनेसामने प्रतिस्पर्धा गर्नुहोस्।
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleOpenOnlineForGame}
                    className="px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold flex items-center gap-2 shadow-lg cursor-pointer whitespace-nowrap"
                  >
                    <Gamepad2 className="w-4 h-4" />
                    <span>मल्टिप्लेयर रुम खोल्नुहोस्</span>
                  </button>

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

          {/* 4-Game Gallery */}
          <section className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">
            {/* Ongoing / Paused Games Reopen or Dismiss Strip */}
            {profile && liveOrPausedRooms.length > 0 && (
              <div className="bg-[#1E1610] border border-amber-500/35 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-semibold text-amber-200 flex items-center gap-2">
                    <PauseCircle className="w-4 h-4 text-amber-400" />
                    <span>चालु तथा रोकिएका खेलहरू ({liveOrPausedRooms.length})</span>
                  </h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {liveOrPausedRooms.map((rm) => {
                    const meta = GAMES_CATALOG.find((g) => g.id === rm.gameType);
                    const ctrl = getRoomControl(rm);
                    const isPaused = ctrl?.phase === 'paused';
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
                            Room: {rm.roomCode} · {isPaused ? 'रोकिएको (Paused)' : 'चालु (Active)'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => (isPaused ? handleReopenPausedRoom(rm) : handleEnterRoom(rm))}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>{isPaused ? 'फेरि खोल्नुहोस्' : 'खोल्नुहोस्'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDismissPausedRoom(rm)}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/40 text-rose-200 text-xs font-medium cursor-pointer"
                          >
                            खारेज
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
                  दुबै खाले नेपाली लुडो (पासा र कौडी), बाघचाल र क्याराम बोर्ड
                </p>
              </div>
              {profile && (
                <div className="flex items-center gap-4 text-xs text-[#CBBBA6] font-mono-tabular">
                  <span>तपाईंको स्कोर: {profile.totalScore}</span>
                  <span aria-hidden="true">·</span>
                  <span>जीत: {profile.wins}</span>
                  <span aria-hidden="true">·</span>
                  <span>खेल: {profile.gamesPlayed}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {GAMES_CATALOG.map((game) => (
                <article
                  key={game.id}
                  className="bg-[#1C1510] border border-amber-500/20 rounded-2xl overflow-hidden flex flex-col shadow-lg hover:border-amber-400/45 transition-colors"
                >
                  <div className="relative aspect-[16/10] w-full bg-[#261C15] overflow-hidden">
                    <img
                      src={game.image}
                      alt={game.titleNe}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#1C1510] via-transparent to-transparent" />
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#A89682]">
                        <span>{game.titleEn}</span>
                        <span>{game.playersLabel}</span>
                      </div>
                      <h3 className="font-display text-xl font-semibold text-[#FAF5EB]">
                        {game.titleNe}
                      </h3>
                      <p className="text-sm text-[#CBBBA6] leading-snug">{game.subtitle}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => handleStartAiGame(game.id)}
                        className="py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Bot className="w-3.5 h-3.5 shrink-0" />
                        <span>AI सँग खेल्नुहोस्</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenOnlineForGame}
                        className="py-2.5 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Globe className="w-3.5 h-3.5 shrink-0" />
                        <span>अनलाइन मल्टिप्लेयर</span>
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {/* Compact Public Waiting Rooms & Leaderboard Strip */}
            {profile && (publicRooms.length > 0 || leaderboard.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
                <div className="bg-[#1C1510] border border-white/10 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-lg font-semibold text-amber-100">
                      खुला मल्टिप्लेयर रुमहरू
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowLobbyModal(true)}
                      className="text-xs text-amber-300 hover:underline cursor-pointer"
                    >
                      सबै हेर्नुहोस्
                    </button>
                  </div>
                  {publicRooms.length === 0 ? (
                    <p className="text-xs text-[#8C7A68]">
                      अहिले कुनै खुला रुम छैन — आफै रुम बनाएर साथी बोलाउनुहोस्!
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {publicRooms.slice(0, 4).map((rm) => {
                        const meta = GAMES_CATALOG.find((g) => g.id === rm.gameType);
                        return (
                          <div
                            key={rm.id}
                            className="p-3 rounded-xl bg-black/25 border border-white/10 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[#F5EFE6] truncate">
                                {meta?.titleNe} · {rm.hostName}
                              </div>
                              <div className="text-xs font-mono text-[#A89682]">
                                {rm.roomCode} · {rm.players.length}/{rm.maxPlayers} खेलाडी
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowLobbyModal(true)}
                              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              जोडिनुहोस्
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="bg-[#1C1510] border border-white/10 rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-lg font-semibold text-amber-100 flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-400" />
                      <span>शीर्ष खेलाडीहरू</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowSocialDrawer(true)}
                      className="text-xs text-amber-300 hover:underline cursor-pointer"
                    >
                      पूरा सूची
                    </button>
                  </div>
                  <div className="space-y-2">
                    {leaderboard.slice(0, 4).map((pl, idx) => (
                      <div
                        key={pl.uid}
                        className="p-2.5 rounded-xl bg-black/25 border border-white/10 flex items-center justify-between text-sm"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono-tabular text-xs text-amber-300 w-5">
                            #{idx + 1}
                          </span>
                          <span className="truncate text-[#F5EFE6]">{pl.displayName}</span>
                          <span className="text-xs font-mono text-[#8C7A68]">@{pl.username}</span>
                        </div>
                        <span className="font-mono-tabular font-semibold text-amber-300">
                          {pl.totalScore}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </main>
      )}

      {/* In-Game Exit Request / Pause / Dismiss Overlay */}
      {playMode === 'online' && activeRoom && activeControl?.phase === 'exit_pending' && (
        <div className="fixed inset-0 z-[75] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border border-amber-400/50 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Clock className="w-8 h-8 text-amber-300 mx-auto" />
            {activeControl.exitRequestedByUid === profile?.uid ? (
              <>
                <h3 className="font-display text-lg font-bold text-amber-100">
                  बाहिरिने अनुरोध पठाइयो
                </h3>
                <p className="text-xs text-[#CBBBA6]">
                  अर्को खेलाडीले स्वीकार गरे खेल Pause हुन्छ, अस्वीकार गरे Dismiss हुन्छ। जवाफ नआए{' '}
                  <span className="font-mono-tabular font-bold text-amber-300">{exitSecondsLeft}s</span>{' '}
                  पछि स्वतः Pause भएर बाहिरिन्छ।
                </p>
              </>
            ) : (
              <>
                <h3 className="font-display text-lg font-bold text-amber-100">
                  {activeControl.exitRequestedByName} बाहिरिन चाहनुहुन्छ
                </h3>
                <p className="text-xs text-[#CBBBA6]">
                  स्वीकार गरे खेल रोकिन्छ (पछि फेरि खोल्न मिल्छ)। अस्वीकार गरे खेल Dismiss हुन्छ ({exitSecondsLeft}s)।
                </p>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={exitDecisionBusy}
                    onClick={() => handleRespondOnlineExit(true)}
                    className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <PauseCircle className="w-4 h-4" />
                    <span>स्वीकार (Pause)</span>
                  </button>
                  <button
                    type="button"
                    disabled={exitDecisionBusy}
                    onClick={() => handleRespondOnlineExit(false)}
                    className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    <span>अस्वीकार (Dismiss)</span>
                  </button>
                </div>
              </>
            )}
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

      {/* Paused Game Reopened Notification Modal */}
      {reopenPrompt && (
        <div className="fixed inset-0 z-[72] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1E1712] border border-amber-400/60 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Play className="w-8 h-8 text-emerald-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-[#FAF5EB]">
                {reopenPrompt.fromName} ले रोकिएको खेल फेरि खोल्नुभयो!
              </h3>
              <p className="text-xs text-[#CBBBA6]">
                {GAMES_CATALOG.find((g) => g.id === reopenPrompt.room.gameType)?.titleNe} · Room {reopenPrompt.room.roomCode}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const rm = reopenPrompt.room;
                  setReopenPrompt(null);
                  handleEnterRoom(rm);
                }}
                className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                खेलमा जानुहोस्
              </button>
              <button
                type="button"
                onClick={() => setReopenPrompt(null)}
                className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-[#E6D9C7] text-xs font-medium cursor-pointer"
              >
                पछि
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals & Drawers */}
      <AuthProfileModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        firebaseUser={firebaseUser}
        profile={profile}
        onProfileCreated={(created) => setProfile(created)}
        onAuthRefreshed={() => setAuthRefreshTick((t) => t + 1)}
      />

      <SocialDrawer
        isOpen={showSocialDrawer}
        onClose={() => setShowSocialDrawer(false)}
        currentUser={profile}
        friendRequests={friendRequests}
        leaderboard={leaderboard}
        onRequireLogin={() => {
          setShowSocialDrawer(false);
          setShowAuthModal(true);
        }}
        onEnterRoom={handleEnterRoom}
        onStartOutgoingChallenge={(room, targetUser) => {
          outgoingHandledRef.current = null;
          setOutgoingChallenge({
            roomId: room.id,
            gameType: room.gameType,
            targetUser,
            expiresAtMs: Date.now() + 45_000,
          });
        }}
      />

      <GameLobbyModal
        isOpen={showLobbyModal}
        onClose={() => setShowLobbyModal(false)}
        currentUser={profile}
        activeRoom={activeRoom}
        publicRooms={publicRooms}
        pausedRooms={pausedRooms}
        onRequireLogin={() => {
          setShowLobbyModal(false);
          setShowAuthModal(true);
        }}
        onRoomJoined={(room) => {
          if (room) handleEnterRoom(room);
          else setActiveRoom(null);
        }}
        onReopenRoom={handleReopenPausedRoom}
        onDismissRoom={handleDismissPausedRoom}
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
