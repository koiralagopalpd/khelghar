import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  CloudflareUser,
  onCloudflareAuthStateChanged,
  sanitizeWallpaperCss,
  signOutCloudflare,
} from './lib/cloudflareAuth';
import {
  Check,
  Clock,
  Eye,
  Gamepad2,
  LogOut,
  MessageSquare,
  PauseCircle,
  Play,
  Shield,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { useNetworkOnlineStatus } from './lib/webrtcAudio';
import {
  connectUserPresence,
  deleteGameRoom,
  fetchAppConfig,
  getFriendsProfiles,
  getRoomById,
  getServerNowMs,
  getUserProfile,
  isUserOnline,
  leaveGameRoom,
  leaveGroupGame,
  listGroupRooms,
  reportPresenceState,
  respondLiveGameChallenge,
  sendGroupRoomChat,
  sendLiveRoomSignal,
  startGameRoom,
  subscribeFriendRequests,
  subscribeMyActiveRooms,
  subscribeMyChats,
  subscribePublicWaitingRooms,
  subscribeRoom,
  subscribeUserProfile,
  touchUserPresence,
  updateRoomControl,
  updateGameRoom,
  updateSelectedWallpaper,
} from './lib/cloudflareService';
import {
  clearActiveSession,
  loadActiveSession,
  saveActiveSession,
} from './lib/sessionStorage';
import { buildRoomInitialState } from './lib/gameInitialStates';
import { soundFX } from './lib/sound';
import {
  AppConfigResponse,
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
import { AppUpdateChecker } from './components/AppUpdateChecker';
import { ChautariLogo } from './components/ChautariLogo';
import { SocialDrawer } from './components/SocialDrawer';

const AuthProfileModal = lazy(() =>
  import('./components/AuthProfileModal').then((m) => ({ default: m.AuthProfileModal }))
);
const AdminDashboardModal = lazy(() =>
  import('./components/AdminDashboardModal').then((m) => ({ default: m.AdminDashboardModal }))
);
const GameLobbyModal = lazy(() =>
  import('./components/GameLobbyModal').then((m) => ({ default: m.GameLobbyModal }))
);
const SnakeLadderGame = lazy(() =>
  import('./components/games/SnakeLadderGame').then((m) => ({ default: m.SnakeLadderGame }))
);
const PasaLudoGame = lazy(() =>
  import('./components/games/PasaLudoGame').then((m) => ({ default: m.PasaLudoGame }))
);
const BaghChalGame = lazy(() =>
  import('./components/games/BaghChalGame').then((m) => ({ default: m.BaghChalGame }))
);
const CarromGame = lazy(() =>
  import('./components/games/CarromGame').then((m) => ({ default: m.CarromGame }))
);
const TayalChalGame = lazy(() =>
  import('./components/games/TayalChalGame').then((m) => ({ default: m.TayalChalGame }))
);
const CallBreakGame = lazy(() =>
  import('./components/games/CallBreakGame').then((m) => ({ default: m.CallBreakGame }))
);
const QuizGame = lazy(() =>
  import('./components/games/QuizGame').then((m) => ({ default: m.QuizGame }))
);
const JourneyGame = lazy(() =>
  import('./components/games/JourneyGame').then((m) => ({ default: m.JourneyGame }))
);
const ChangaChetGame = lazy(() =>
  import('./components/games/ChangaChetGame').then((m) => ({ default: m.ChangaChetGame }))
);
const DandiBiyoGame = lazy(() =>
  import('./components/games/DandiBiyoGame').then((m) => ({ default: m.DandiBiyoGame }))
);
const GattiGame = lazy(() =>
  import('./components/games/GattiGame').then((m) => ({ default: m.GattiGame }))
);
const TwentyNineGame = lazy(() =>
  import('./components/games/TwentyNineGame').then((m) => ({ default: m.TwentyNineGame }))
);
const BaghChalPuzzleGame = lazy(() =>
  import('./components/games/BaghChalPuzzleGame').then((m) => ({ default: m.BaghChalPuzzleGame }))
);
const CheckersGame = lazy(() =>
  import('./components/games/CheckersGame').then((m) => ({ default: m.CheckersGame }))
);
const AksharKhelGame = lazy(() =>
  import('./components/games/AksharKhelGame').then((m) => ({ default: m.AksharKhelGame }))
);
const HisabDaudGame = lazy(() =>
  import('./components/games/HisabDaudGame').then((m) => ({ default: m.HisabDaudGame }))
);
const NepalKhojGame = lazy(() =>
  import('./components/games/NepalKhojGame').then((m) => ({ default: m.NepalKhojGame }))
);
const RangAakarGame = lazy(() =>
  import('./components/games/RangAakarGame').then((m) => ({ default: m.RangAakarGame }))
);
const GroupRoomsHub = lazy(() =>
  import('./components/GroupRoomsHub').then((m) => ({ default: m.GroupRoomsHub }))
);
const GroupRoomView = lazy(() =>
  import('./components/GroupRoomView').then((m) => ({ default: m.GroupRoomView }))
);
const TableVoiceControls = lazy(() =>
  import('./components/TableVoiceControls').then((m) => ({ default: m.TableVoiceControls }))
);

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
  const [selectedGameForSocial, setSelectedGameForSocial] = useState<GameType | null>(null);
  const [muted, setMuted] = useState(() => soundFX.isMuted());
  const [appConfig, setAppConfig] = useState<AppConfigResponse | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [qrOpenSignal, setQrOpenSignal] = useState(0);
  const [pendingAddUsername, setPendingAddUsername] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('addFriend')?.trim().replace(/^@/, '') || null;
    } catch {
      return null;
    }
  });

  const [outgoingChallenge, setOutgoingChallenge] = useState<OutgoingChallenge | null>(() => {
    try {
      const raw = localStorage.getItem('khelghar.outgoingChallenge');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as OutgoingChallenge;
      if (!parsed?.roomId || (parsed.expiresAtMs && parsed.expiresAtMs <= Date.now())) {
        localStorage.removeItem('khelghar.outgoingChallenge');
        return null;
      }
      return parsed;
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
  const [showGroupHub, setShowGroupHub] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [groupFriends, setGroupFriends] = useState<UserProfile[]>([]);
  const [groupInviteCount, setGroupInviteCount] = useState(0);
  const [groupExitBusy, setGroupExitBusy] = useState(false);
  const { online: netOnline, reconnectingBanner: netReconnecting } = useNetworkOnlineStatus();
  const pendingAuthContinueRef = useRef(false);
  const groupChatLongPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRoomGroupIdRef = useRef<string | null>(null);

  const activeRoomGroupId = String((activeRoom?.gameState as { _groupId?: string } | undefined)?._groupId || '');
  if (activeRoomGroupId) {
    lastRoomGroupIdRef.current = activeRoomGroupId;
  }

  const activeForfeitedUids = Array.isArray(
    (activeRoom?.gameState as { _forfeitedUids?: string[] } | undefined)?._forfeitedUids
  )
    ? ((activeRoom?.gameState as { _forfeitedUids?: string[] })._forfeitedUids as string[])
    : [];

  const isSpectator = Boolean(
    playMode === 'online' &&
      activeRoom &&
      profile &&
      (!activeRoom.playerUids.includes(profile.uid) || activeForfeitedUids.includes(profile.uid))
  );

  const bubbleTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const outgoingHandledRef = useRef<string | null>(null);
  const reopenHandledRef = useRef<string | null>(null);
  const previousActiveGameRef = useRef<GameType | null>(activeGame);
  const autoPausedExitKeyRef = useRef<string | null>(null);
  const autoExpiredReopenKeyRef = useRef<string | null>(null);
  const lastRoomControlPhaseRef = useRef<string | null>(null);
  const exitLocalDeadlinesRef = useRef<Record<string, number>>({});
  const reopenLocalDeadlinesRef = useRef<Record<string, number>>({});
  const socialPresenceRef = useRef<{ view: 'none' | 'chat'; targetId: string }>({ view: 'none', targetId: '' });
  const callPresenceRef = useRef<{ active: boolean; peerUid: string; expanded: boolean; mode: 'audio' | 'video' }>({
    active: false,
    peerUid: '',
    expanded: false,
    mode: 'audio',
  });

  // Whenever a game ends, returns to paused state, or is dismissed, land back on its Group Room or Messenger.
  useEffect(() => {
    const previous = previousActiveGameRef.current;
    previousActiveGameRef.current = activeGame;
    if (previous && !activeGame && profile) {
      if (lastRoomGroupIdRef.current) {
        const gid = lastRoomGroupIdRef.current;
        lastRoomGroupIdRef.current = null;
        setShowSocialDrawer(false);
        setActiveGroupId(gid);
      } else {
        setShowSocialDrawer(true);
      }
    }
  }, [activeGame, profile?.uid]);

  const [confirmGroupChatDeleteId, setConfirmGroupChatDeleteId] = useState<string | null>(null);
  const showToast = useCallback((text: string, tone: 'info' | 'warn' | 'success' = 'info') => {
    setToastBanner({ text, tone });
  }, []);

  const isMasterAdmin = Boolean(
    authUser?.isAdmin && authUser.email?.trim().toLowerCase() === 'koiralagopalpd@gmail.com'
  );

  const loadAppConfig = useCallback(async () => {
    try {
      const cfg = await fetchAppConfig();
      setAppConfig(cfg);
      const wp = cfg.selectedWallpaper;
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--chautari-accent', wp?.accentColor || '#10B981');
      rootStyle.setProperty('--chautari-bubble-me', wp?.bubbleMe || '#0B5D4E');
      rootStyle.setProperty('--chautari-bubble-peer', wp?.bubblePeer || '#172536');
      rootStyle.setProperty(
        '--chautari-wp-bg',
        wp?.bgCss
          ? sanitizeWallpaperCss(wp.bgCss)
          : 'radial-gradient(circle at 88% 8%, rgba(16, 185, 129, 0.20) 0%, transparent 44%), radial-gradient(circle at 12% 88%, rgba(34, 211, 238, 0.14) 0%, transparent 46%), radial-gradient(circle at 52% 42%, rgba(249, 180, 53, 0.05) 0%, transparent 38%), linear-gradient(180deg, #0A1420 0%, #07101A 100%)'
      );
    } catch {
      // Keep previous config gracefully on offline glitch
    }
  }, []);

  const handleSelectWallpaper = useCallback(
    async (wallpaperId: string, roomKey?: string) => {
      const res = await updateSelectedWallpaper(wallpaperId, roomKey);
      if (!roomKey && profile) {
        setProfile({ ...profile, selectedWallpaperId: wallpaperId });
      }
      setAppConfig((prev) =>
        prev
          ? {
              ...prev,
              roomWallpapers: res.roomWallpapers ?? prev.roomWallpapers,
              wallpaperQuota: res.wallpaperQuota ?? prev.wallpaperQuota,
            }
          : prev
      );
      await loadAppConfig();
    },
    [profile, loadAppConfig]
  );

  useEffect(() => {
    void loadAppConfig();
    const onVis = () => {
      if (document.visibilityState === 'visible') void loadAppConfig();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [loadAppConfig, authUser?.uid, authRefreshTick]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('auth') === 'continue') {
      // Google OAuth returned: wait for auth/profile hydration before deciding
      // whether setup is incomplete so returning users do not see Settings every login.
      pendingAuthContinueRef.current = true;
      url.searchParams.delete('auth');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    if (url.searchParams.has('addFriend')) {
      const uname = url.searchParams.get('addFriend')?.trim().replace(/^@/, '') || '';
      if (uname) {
        setPendingAddUsername(uname);
        setShowSocialDrawer(true);
      }
      url.searchParams.delete('addFriend');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
    if (url.searchParams.has("incomingCall") || url.searchParams.has("openChat")) setShowSocialDrawer(true);
    const onOpenChat = () => setShowSocialDrawer(true);
    const onDeepLink = (event: Event) => {
      const detail = (event as CustomEvent<{ addFriend?: string }>).detail;
      const uname = detail?.addFriend?.trim().replace(/^@/, '');
      if (uname) {
        setPendingAddUsername(uname);
        setShowSocialDrawer(true);
      }
    };
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; detail?: any } | undefined;
      if (data?.type === 'khelghar:open-chat') {
        setShowSocialDrawer(true);
        window.dispatchEvent(new CustomEvent('khelghar:open-chat', { detail: data.detail }));
      } else if (data?.type === 'khelghar:native-call-action' && data.detail) {
        if (data.detail.action === 'accept_call' || data.detail.action === 'open_call') {
          setShowSocialDrawer(true);
          if (data.detail.action === 'accept_call') {
            (window as any).__gchautariPendingCallAction = data.detail;
          }
        }
        window.dispatchEvent(new CustomEvent('khelghar:native-call-action', { detail: data.detail }));
      }
    };
    window.addEventListener("khelghar:open-chat", onOpenChat);
    window.addEventListener("khelghar:deep-link", onDeepLink);
    navigator.serviceWorker?.addEventListener('message', onSwMessage);
    return () => {
      window.removeEventListener("khelghar:open-chat", onOpenChat);
      window.removeEventListener("khelghar:deep-link", onDeepLink);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, []);

  useEffect(() => {
    if (!profile?.uid) return;
    try {
      const bridge = (window as unknown as { GChautariAndroid?: { consumePendingRoute?: () => string } }).GChautariAndroid;
      const raw = bridge?.consumePendingRoute?.();
      if (!raw) return;
      const parsed = JSON.parse(raw) as { chatId?: string; peerUid?: string; callId?: string; callerName?: string; mode?: string; action?: string; at?: number };
      if (!parsed || (parsed.at && Date.now() - Number(parsed.at) > 60000)) return;
      (window as unknown as { __gchautariPendingRoute?: unknown }).__gchautariPendingRoute = parsed;
      setShowSocialDrawer(true);
      window.dispatchEvent(new CustomEvent("khelghar:open-chat", { detail: parsed }));
    } catch {}
  }, [profile?.uid]);

  useEffect(() => {
    try {
      if (showSocialDrawer) localStorage.setItem('khelghar.social.open', '1');
      else localStorage.removeItem('khelghar.social.open');
    } catch {}
  }, [showSocialDrawer]);

  // Android/browser Back closes open chat/modals first instead of leaving abruptly.
  useEffect(() => {
    if (!showSocialDrawer) return;
    window.history.pushState({ ...(window.history.state || {}), khelgharSocialDrawer: true }, '');
    const handleBack = () => {
      if (callPresenceRef.current.active && callPresenceRef.current.expanded) {
        window.dispatchEvent(new CustomEvent('khelghar:minimize-call'));
        window.history.pushState({ ...(window.history.state || {}), khelgharSocialDrawer: true }, '');
        return;
      }
      let currentTab = 'friends';
      try { currentTab = localStorage.getItem('khelghar.social.tab') || 'friends'; } catch {}
      if (currentTab === 'chat') {
        // First Back from a conversation returns to the friends list.
        window.dispatchEvent(new Event('khelghar-social-back'));
        window.history.pushState({ ...(window.history.state || {}), khelgharSocialDrawer: true }, '');
        return;
      }
      // A second Back from the friends list closes the Messenger drawer.
      setShowSocialDrawer(false);
    };
    window.addEventListener('popstate', handleBack);
    return () => {
      window.removeEventListener('popstate', handleBack);
      if (window.history.state?.khelgharSocialDrawer) window.history.back();
    };
  }, [showSocialDrawer]);

  const nativeBackStateRef = useRef({
    showAuthModal: false,
    showLobbyModal: false,
    showExitChoiceModal: false,
    showGroupHub: false,
    activeGroupId: null as string | null,
    activeGame: null as GameType | null,
    showSocialDrawer: false,
    hasProfile: false,
    exitGame: () => {},
  });
  nativeBackStateRef.current = {
    showAuthModal,
    showLobbyModal,
    showExitChoiceModal,
    showGroupHub,
    activeGroupId,
    activeGame,
    showSocialDrawer,
    hasProfile: Boolean(profile),
    exitGame: () => {
      if (isSpectator) {
        const gid = String((activeRoom?.gameState as { _groupId?: string } | undefined)?._groupId || lastRoomGroupIdRef.current || '');
        setShowExitChoiceModal(false);
        setActiveGame(null);
        setActiveRoom(null);
        clearActiveSession();
        if (gid) {
          lastRoomGroupIdRef.current = null;
          setShowSocialDrawer(false);
          setActiveGroupId(gid);
        } else {
          setShowSocialDrawer(true);
        }
        return;
      }
      if (playMode === 'online' && activeRoom && activeRoom.status === 'playing') {
        if (activeControl?.phase !== 'exit_pending') setShowExitChoiceModal(true);
        return;
      }
      const gid = String((activeRoom?.gameState as { _groupId?: string } | undefined)?._groupId || lastRoomGroupIdRef.current || '');
      setShowExitChoiceModal(false);
      setActiveGame(null);
      if (activeRoom?.status === 'finished' || activeRoom?.status === 'waiting') setActiveRoom(null);
      clearActiveSession();
      if (gid) {
        lastRoomGroupIdRef.current = null;
        setShowSocialDrawer(false);
        setActiveGroupId(gid);
      } else {
        setShowSocialDrawer(true);
      }
    },
  };
  const lastBackTapRef = useRef(0);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listenerPromise = CapApp.addListener('backButton', () => {
      if (callPresenceRef.current.active && callPresenceRef.current.expanded) {
        window.dispatchEvent(new CustomEvent('khelghar:minimize-call'));
        return;
      }
      const state = nativeBackStateRef.current;
      if (state.showAuthModal && state.hasProfile) {
        setShowAuthModal(false);
        return;
      }
      if (state.activeGroupId) {
        setActiveGroupId(null);
        return;
      }
      if (state.showGroupHub) {
        setShowGroupHub(false);
        return;
      }
      if (state.showLobbyModal) {
        setShowLobbyModal(false);
        return;
      }
      if (state.showExitChoiceModal) {
        setShowExitChoiceModal(false);
        return;
      }
      if (state.activeGame) {
        state.exitGame();
        return;
      }
      if (state.showSocialDrawer || !state.activeGame) {
        let currentTab = 'friends';
        try { currentTab = localStorage.getItem('khelghar.social.tab') || 'friends'; } catch {}
        if (currentTab === 'chat') {
          window.dispatchEvent(new Event('khelghar-social-back'));
          return;
        }
      }
      if (callPresenceRef.current.active) {
        const bridge = (window as unknown as {
          GChautariAndroid?: { enterVideoPiP?: () => void; moveToBackground?: () => void };
        }).GChautariAndroid;
        if (callPresenceRef.current.mode === 'video' && bridge?.enterVideoPiP) {
          bridge.enterVideoPiP();
        } else if (bridge?.moveToBackground) {
          bridge.moveToBackground();
        } else {
          showToast('कल चलिरहेकाले एप पृष्ठभूमिमा राखियो।', 'info');
        }
        return;
      }
      const now = Date.now();
      if (now - lastBackTapRef.current < 2000) {
        void CapApp.exitApp();
      } else {
        lastBackTapRef.current = now;
        showToast('बाहिर निस्कन फेरि Back थिच्नुहोस्', 'info');
      }
    });
    return () => {
      void listenerPromise.then((handle) => handle.remove()).catch(() => {});
    };
  }, [showToast]);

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
      if (!stopped && navigator.onLine && document.visibilityState === 'visible') {
        void touchUserPresence(profile);
      }
    };
    let interval: number | undefined;
    const schedule = () => {
      if (interval) window.clearInterval(interval);
      interval = undefined;
      if (document.visibilityState === 'visible') {
        interval = window.setInterval(beat, 30_000);
      }
    };
    const onOnline = () => beat();
    const onVisible = () => {
      if (document.visibilityState === 'visible') beat();
      schedule();
    };
    beat();
    schedule();
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      if (interval) window.clearInterval(interval);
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
      }
    });
    return () => unsub();
  }, []);

  // Sync friends & incoming group room invite badge
  useEffect(() => {
    if (!profile?.uid) {
      setGroupFriends([]);
      setGroupInviteCount(0);
      return;
    }
    void getFriendsProfiles(friendRequests, profile.uid).then(setGroupFriends).catch(() => {});
  }, [profile?.uid, friendRequests]);

  useEffect(() => {
    if (!profile?.uid) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const pollInvites = () => {
      if (document.visibilityState === 'hidden') return;
      void listGroupRooms()
        .then((res) => {
          const now = Date.now();
          setGroupInviteCount((res.incomingInvites || []).filter((i) => i.expiresAt > now).length);
        })
        .catch(() => {});
    };
    const schedule = () => {
      if (timer) clearInterval(timer);
      timer = null;
      if (document.visibilityState === 'visible') {
        timer = setInterval(pollInvites, 30_000);
      }
    };
    const onVisible = () => {
      schedule();
      if (document.visibilityState === 'visible') pollInvites();
    };
    pollInvites();
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('khelghar:notifications-refresh', pollInvites);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('khelghar:notifications-refresh', pollInvites);
    };
  }, [profile?.uid]);

  // Cloudflare data listeners (only attached when authenticated & email verified)
  useEffect(() => {
    if (!authReady) return;
    if (!authUser) {
      if (pendingAuthContinueRef.current) {
        pendingAuthContinueRef.current = false;
        setShowAuthModal(true);
      }
      return;
    }
    if (!authUser.emailVerified) {
      pendingAuthContinueRef.current = false;
      setShowAuthModal(true);
      return;
    }
    // Existing and newly-created Google accounts must complete the same
    // DOB + Terms + Privacy step before entering the authenticated app.
    if (!authUser.dateOfBirth || authUser.termsVersion !== '2026-12-05' || !authUser.termsAcceptedAt) {
      pendingAuthContinueRef.current = false;
      setShowAuthModal(true);
      return;
    }

    let promptedOnce = false;
    const unsubProfile = subscribeUserProfile(authUser.uid, (prof) => {
      setProfile(prof);
      if (!prof && !promptedOnce) {
        promptedOnce = true;
        pendingAuthContinueRef.current = false;
        setShowAuthModal(true);
      } else if (prof) {
        pendingAuthContinueRef.current = false;
      }
    });
    const unsubFriends = subscribeFriendRequests(authUser.uid, setFriendRequests);
    const unsubRooms = subscribePublicWaitingRooms(setPublicRooms);

    // Restore saved online room ONLY on page refresh if it is still actively playing
    if (pendingRoomId) {
      getRoomById(pendingRoomId)
        .then((rm) => {
          setPendingRoomId(null);
          const spectators = Array.isArray((rm?.gameState as Record<string, unknown> | undefined)?._spectatorUids)
            ? ((rm?.gameState as Record<string, unknown>)._spectatorUids as string[])
            : [];
          if (rm && rm.status === 'playing' && (rm.playerUids.includes(authUser.uid) || spectators.includes(authUser.uid))) {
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

  // Listen to live Presence WebSocket + Chat Threads (Inbox) cleanly separated from signaling
  const outgoingRef = useRef(outgoingChallenge);
  outgoingRef.current = outgoingChallenge;
  const incomingRef = useRef(incomingChallenge);
  incomingRef.current = incomingChallenge;
  const reopenWaitingRef = useRef(reopenWaitingRoom);
  reopenWaitingRef.current = reopenWaitingRoom;
  const activeRoomRef = useRef(activeRoom);
  activeRoomRef.current = activeRoom;
  const myActiveRoomsRef = useRef(myActiveRooms);
  myActiveRoomsRef.current = myActiveRooms;

  const syncCombinedPresence = useCallback(() => {
    const view: 'none' | 'chat' | 'group' | 'game' =
      activeGame && activeRoom?.id
        ? 'game'
        : activeGroupId
          ? 'group'
          : socialPresenceRef.current.view;
    const targetId =
      view === 'game'
        ? (activeRoom?.id || '')
        : view === 'group'
          ? (activeGroupId || '')
          : view === 'chat'
            ? socialPresenceRef.current.targetId
            : '';
    reportPresenceState({
      view,
      targetId,
      inCall: callPresenceRef.current.active,
      callPeerUid: callPresenceRef.current.peerUid,
      inGame: Boolean(activeRoom || activeGame || outgoingChallenge || incomingChallenge),
    });
  }, [activeGame, activeRoom, activeGroupId, outgoingChallenge, incomingChallenge]);

  useEffect(() => {
    syncCombinedPresence();
  }, [syncCombinedPresence]);

  useEffect(() => {
    if (!netOnline) return;
    if (playMode === 'online' && activeRoom?.id) {
      window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
      syncCombinedPresence();
    }
  }, [netOnline, playMode, activeRoom?.id, syncCombinedPresence]);

  useEffect(() => {
    const onSocialPres = (event: Event) => {
      const detail = (event as CustomEvent<{ view?: 'none' | 'chat'; targetId?: string }>).detail;
      socialPresenceRef.current = {
        view: detail?.view === 'chat' ? 'chat' : 'none',
        targetId: String(detail?.targetId || ''),
      };
      syncCombinedPresence();
    };
    const onCallState = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean; peerUid?: string; expanded?: boolean; mode?: string }>).detail;
      callPresenceRef.current = {
        active: Boolean(detail?.active),
        peerUid: detail?.active ? String(detail?.peerUid || '') : '',
        expanded: Boolean(detail?.active && detail?.expanded !== false),
        mode: detail?.mode === 'video' ? 'video' : 'audio',
      };
      syncCombinedPresence();
    };
    const onOutgoingChallenge = (event: Event) => {
      const detail = (event as CustomEvent<{ room?: GameRoom; targetUser?: UserProfile; keepRoomOnTimeout?: boolean }>).detail;
      if (!detail?.room || !detail?.targetUser) return;
      outgoingHandledRef.current = null;
      setOutgoingChallenge({
        roomId: detail.room.id,
        gameType: detail.room.gameType,
        targetUser: detail.targetUser,
        expiresAtMs: getRoomInvite(detail.room)?.expiresAtMs || Date.now() + 45_000,
        keepRoomOnTimeout: Boolean(detail.keepRoomOnTimeout),
      });
    };
    window.addEventListener('khelghar:social-presence', onSocialPres);
    window.addEventListener('khelghar:call-state', onCallState);
    window.addEventListener('khelghar:outgoing-challenge', onOutgoingChallenge);
    return () => {
      window.removeEventListener('khelghar:social-presence', onSocialPres);
      window.removeEventListener('khelghar:call-state', onCallState);
      window.removeEventListener('khelghar:outgoing-challenge', onOutgoingChallenge);
    };
  }, [syncCombinedPresence]);

  useEffect(() => {
    if (activeGame && playMode === 'online' && activeRoom?.status === 'playing') {
      window.dispatchEvent(new CustomEvent('khelghar:minimize-call'));
    }
  }, [activeGame, playMode, activeRoom?.id, activeRoom?.status]);

  useEffect(() => {
    if (!authReady || !authUser?.emailVerified) return;
    const unsub = subscribeMyChats(authUser.uid, (threads) => {
      setChatThreads(threads);
    });
    return () => unsub();
  }, [authReady, authUser?.emailVerified, authUser?.uid]);

  useEffect(() => {
    if (!authReady || !authUser?.emailVerified) return;
    const myUid = authUser.uid;
    const unsub = connectUserPresence(myUid, {
      onEvent: (pkt) => {
        if (!pkt || typeof pkt !== 'object') return;
        const serverNow = getServerNowMs();

        if (pkt.type === 'game:challenge' && pkt.room?.id) {
          const rm = pkt.room as GameRoom;
          const unresolvedNow = myActiveRoomsRef.current.some((r) => {
            if (r.status === 'waiting') return r.id !== outgoingRef.current?.roomId;
            if (r.status === 'playing') return getRoomControl(r)?.phase !== 'dismissed';
            return false;
          });
          if (unresolvedNow || rm.status !== 'waiting' || rm.playerUids.includes(myUid)) return;
          const inv = getRoomInvite(rm);
          if (!inv || (inv as { cancelled?: boolean }).cancelled || inv.toUid !== myUid) return;
          const serverRemaining = inv.expiresAtMs ? inv.expiresAtMs - serverNow : 45_000;
          const localRemaining =
            serverRemaining > 0 && serverRemaining <= 50_000 ? serverRemaining : 45_000;
          soundFX.playPlace();
          setIncomingChallenge({
            room: rm,
            fromUid: String(pkt.fromUid || inv.fromUid || rm.hostUid),
            fromName: String(pkt.fromName || inv.fromName || rm.hostName || 'साथी'),
            expiresAtMs: Date.now() + localRemaining,
          });
          return;
        }

        if (pkt.type === 'game:challenge-update' && pkt.roomId) {
          const roomId = String(pkt.roomId);
          const action = String(pkt.action || '');
          if (action === 'rejected') {
            const curOut = outgoingRef.current;
            if (curOut && curOut.roomId === roomId) {
              outgoingHandledRef.current = roomId;
              setOutgoingChallenge(null);
              showToast(`${curOut.targetUser.displayName} अहिले व्यस्त हुनुहुन्छ (Busy)!`, 'warn');
            }
          } else if (action === 'cancelled' || action === 'timeout') {
            if (incomingRef.current?.room.id === roomId) {
              setIncomingChallenge(null);
            }
          } else if (action === 'accepted' && pkt.room) {
            const acceptedRoom = pkt.room as GameRoom;
            const curOut = outgoingRef.current;
            if (curOut && curOut.roomId === roomId) {
              outgoingHandledRef.current = roomId;
              setOutgoingChallenge(null);
              lastRoomControlPhaseRef.current = getRoomControl(acceptedRoom)?.phase ?? 'active';
              setShowSocialDrawer(false);
              setShowLobbyModal(false);
              setActiveRoom(acceptedRoom);
              setPlayMode('online');
              setActiveGame(acceptedRoom.gameType);
            }
          }
          return;
        }

        if (pkt.type === 'game:room-signal' && pkt.roomId) {
          const roomId = String(pkt.roomId);
          const signalType = String(pkt.signalType || '');
          void getRoomById(roomId)
            .then((rm) => {
              if (!rm || getRoomControl(rm)?.phase === 'dismissed') {
                setMyActiveRooms((prev) => prev.filter((r) => r.id !== roomId));
                if (activeRoomRef.current?.id === roomId) {
                  lastRoomControlPhaseRef.current = 'dismissed';
                  setShowExitChoiceModal(false);
                  setActiveRoom(null);
                  setActiveGame(null);
                  clearActiveSession();
                  showToast('🗑️ खेल स्थायी रूपमा खारेज (Dismiss) गरियो।', 'warn');
                }
                if (reopenWaitingRef.current?.room.id === roomId) {
                  reopenHandledRef.current = roomId;
                  setReopenWaitingRoom(null);
                }
                return;
              }
              const ctrl = getRoomControl(rm);
              if (signalType === 'exit_req' && rm.status === 'playing' && ctrl?.phase === 'exit_pending' && ctrl.exitRequestedByUid !== myUid) {
                soundFX.playPlace();
                setMyActiveRooms((prev) => [rm, ...prev.filter((r) => r.id !== rm.id)]);
                return;
              }
              if (signalType === 'reopen_req' && rm.status === 'playing' && ctrl?.phase === 'reopen_pending' && ctrl.reopenRequestedByUid !== myUid) {
                soundFX.playPlace();
                setMyActiveRooms((prev) => [rm, ...prev.filter((r) => r.id !== rm.id)]);
                return;
              }
              setMyActiveRooms((prev) => [rm, ...prev.filter((r) => r.id !== rm.id)]);
              if (signalType === 'pause' && ctrl?.phase === 'paused' && activeRoomRef.current?.id === rm.id) {
                lastRoomControlPhaseRef.current = 'paused';
                setShowExitChoiceModal(false);
                setActiveRoom(null);
                setActiveGame(null);
                setShowLobbyModal(false);
                clearActiveSession();
                showToast('⏸️ खेल Pause गरियो — पछि Replay बाट फेरि खोल्न सक्नुहुन्छ।', 'info');
              } else if (signalType === 'cancel_exit' && ctrl?.phase === 'active' && activeRoomRef.current?.id === rm.id) {
                lastRoomControlPhaseRef.current = 'active';
                setActiveRoom(rm);
                showToast('▶️ बाहिरिने अनुरोध अस्वीकार गरियो — खेल जारी छ!', 'info');
              } else if (signalType === 'reopen_accept' && ctrl?.phase === 'active' && reopenWaitingRef.current?.room.id === rm.id) {
                reopenHandledRef.current = rm.id;
                setReopenWaitingRoom(null);
                lastRoomControlPhaseRef.current = 'active';
                setShowSocialDrawer(false);
                setShowLobbyModal(false);
                setActiveRoom(rm);
                setPlayMode('online');
                setActiveGame(rm.gameType);
                showToast('✅ खेल फेरि सुरु भयो!', 'success');
              } else if ((signalType === 'reopen_reject' || signalType === 'reopen_timeout') && ctrl?.phase === 'paused' && reopenWaitingRef.current?.room.id === rm.id) {
                reopenHandledRef.current = rm.id;
                setReopenWaitingRoom(null);
                if (signalType === 'reopen_reject') {
                  showToast(`${pkt.fromName || 'खेलाडी'} ले Replay अनुरोध अस्वीकार गर्नुभयो। खेल Paused सूचीमा सुरक्षित छ।`, 'warn');
                }
              }
            })
            .catch(() => {});
        }
      },
    });
    return () => unsub();
  }, [authReady, authUser?.emailVerified, authUser?.uid, showToast]);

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

  // Outgoing Challenge 45s timeout -> notify via presence/room API cleanly (never write chat_messages)
  useEffect(() => {
    if (!outgoingChallenge || !profile) return;
    if (nowTick < outgoingChallenge.expiresAtMs) return;
    if (outgoingHandledRef.current === outgoingChallenge.roomId) return;

    outgoingHandledRef.current = outgoingChallenge.roomId;
    const { roomId, targetUser } = outgoingChallenge;
    setOutgoingChallenge(null);
    void (async () => {
      await respondLiveGameChallenge({ roomId, action: 'timeout' }).catch(() => {});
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
        const hadGroupId = String(lastRoomGroupIdRef.current || '');
        setShowExitChoiceModal(false);
        setActiveRoom(null);
        setActiveGame(null);
        clearActiveSession();
        if (hadGroupId) {
          lastRoomGroupIdRef.current = null;
          setShowSocialDrawer(false);
          setActiveGroupId(hadGroupId);
          showToast('🛑 खेल बन्द गरियो।', 'info');
        }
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
      const roomNow = activeRoomRef.current;
      const forfeitedList = Array.isArray((roomNow?.gameState as { _forfeitedUids?: string[] } | undefined)?._forfeitedUids)
        ? ((roomNow?.gameState as { _forfeitedUids?: string[] })._forfeitedUids as string[])
        : [];
      const myUidNow = profile?.uid || '';
      const amActivePlayer = Boolean(
        roomNow && myUidNow && roomNow.playerUids.includes(myUidNow) && !forfeitedList.includes(myUidNow)
      );
      const senderIsActivePlayer = Boolean(
        roomNow && roomNow.playerUids.includes(message.senderUid) && !forfeitedList.includes(message.senderUid)
      );
      if (!amActivePlayer || !senderIsActivePlayer) return;
      if (message.senderUid === myUidNow) return;
      setGroupRoomMessages((previous) => {
        if (previous.some((item) => item.id === message.id)) return previous;
        const next = [...previous, message].slice(-100);
        try { localStorage.setItem(roomChatKey, JSON.stringify(next)); } catch {}
        return next;
      });
      triggerBubble(message.senderUid, message.text);
      soundFX.playPlace();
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
          await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'dismiss' }).catch(() => {});
          // A timeout-Dismiss must remove the Cloudflare room record, not only
          // mark it finished (finished rooms can reappear in stale clients).
          await deleteGameRoom(fresh.id);
          setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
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
          await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'pause' }).catch(() => {});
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
          void sendLiveRoomSignal({ roomId: fresh.id, signalType: 'reopen_timeout' }).catch(() => {});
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
          void sendLiveRoomSignal({ roomId: fresh.id, signalType: 'reopen_timeout' }).catch(() => {});
        }
      } catch {
        // Ignore
      }
    })();
  }, [incomingReopenRoom, profile, nowTick]);

  // Keep paused rooms visible in the lobby so they can be resumed or dismissed,
  // but do not let an intentionally paused match lock every other game entry point.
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

  const hasUnresolvedRoom = useMemo(
    () =>
      unresolvedOnlineRooms.some((r) => {
        if (r.status === 'waiting') return true;
        if (r.status !== 'playing') return false;
        const phase = getRoomControl(r)?.phase;
        return phase !== 'paused' && phase !== 'dismissed';
      }),
    [unresolvedOnlineRooms]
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
    if (appConfig?.features?.gamesEnabled === false && !isMasterAdmin) {
      showToast('खेल सुविधा अहिले Admin द्वारा अस्थायी रूपमा बन्द गरिएको छ।', 'warn');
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
      const roomGid = String((fresh.gameState as { _groupId?: string } | undefined)?._groupId || '');
      if (roomGid) lastRoomGroupIdRef.current = roomGid;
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
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom.id));
        setActiveGame(null);
        setActiveRoom(null);
        clearActiveSession();
        return;
      }

      try {
        const fresh = await getRoomById(activeRoom.id);
        if (!fresh) {
          setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom.id));
          lastRoomControlPhaseRef.current = 'dismissed';
          setActiveGame(null);
          setActiveRoom(null);
          clearActiveSession();
          return;
        }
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
        void sendLiveRoomSignal({ roomId: fresh.id, signalType: 'exit_req', data: { exitAction } }).catch(() => {});
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/not found|सकिएको|छोडिसक्नु|खारेज|अवैध|छैन|403|404/i.test(msg)) {
          setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom.id));
          lastRoomControlPhaseRef.current = 'dismissed';
          setActiveGame(null);
          setActiveRoom(null);
          clearActiveSession();
          showToast('खेल समाप्त वा खारेज भइसकेकोले बाहिर निकालियो।', 'info');
          return;
        }
        showToast(msg || 'बाहिरिने अनुरोध पठाउन समस्या भयो।', 'warn');
      }
    },
    [activeRoom, profile, showToast]
  );

  const handleRespondOnlineExit = async (targetRoom: GameRoom, acceptRequest: boolean) => {
    if (!profile || exitDecisionBusy) return;
    setExitDecisionBusy(true);
    try {
      const fresh = await getRoomById(targetRoom.id);
      if (!fresh) {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== targetRoom.id));
        if (activeRoomRef.current?.id === targetRoom.id) {
          lastRoomControlPhaseRef.current = 'dismissed';
          setActiveRoom(null);
          setActiveGame(null);
          clearActiveSession();
        }
        setShowExitChoiceModal(false);
        setShowLobbyModal(false);
        return;
      }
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

      if (acceptRequest) {
        const requestedAction = ctrl.exitAction ?? 'pause';
        if (requestedAction === 'dismiss') {
          lastRoomControlPhaseRef.current = 'dismissed';
          await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'dismiss' }).catch(() => {});
          // Accepting Dismiss permanently deletes the shared room.
          await deleteGameRoom(fresh.id);
          setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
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
          await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'pause' }).catch(() => {});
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
        void sendLiveRoomSignal({ roomId: fresh.id, signalType: 'cancel_exit' }).catch(() => {});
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

      void sendLiveRoomSignal({ roomId: fresh.id, signalType: 'reopen_req' }).catch(() => {});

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
        await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'reopen_accept' }).catch(() => {});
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
        await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'reopen_reject' }).catch(() => {});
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

  const closeGameAndReturn = useCallback((targetRoom?: GameRoom | null) => {
    const roomObj = targetRoom ?? activeRoomRef.current;
    const gid = String((roomObj?.gameState as { _groupId?: string } | undefined)?._groupId || lastRoomGroupIdRef.current || '');
    setShowExitChoiceModal(false);
    setActiveGame(null);
    setActiveRoom(null);
    clearActiveSession();
    if (gid) {
      lastRoomGroupIdRef.current = null;
      setShowSocialDrawer(false);
      setActiveGroupId(gid);
    } else {
      setShowSocialDrawer(true);
    }
  }, []);

  const handleCancelOnlineExit = async () => {
    if (!activeRoom || !profile || exitDecisionBusy) return;
    setExitDecisionBusy(true);
    try {
      const fresh = await getRoomById(activeRoom.id);
      if (!fresh) {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom.id));
        closeGameAndReturn(activeRoom);
        return;
      }
      const ctrl = getRoomControl(fresh);
      if (fresh.status === 'finished' || ctrl?.phase === 'dismissed' || ctrl?.phase === 'paused') {
        closeGameAndReturn(fresh);
        return;
      }
      const resumeCtrl: RoomControlMeta = { phase: 'active' };
      await updateRoomControl({
        room: fresh,
        control: resumeCtrl,
        statusOverride: 'playing',
      });
      void sendLiveRoomSignal({ roomId: fresh.id, signalType: 'cancel_exit' }).catch(() => {});
      const resumed: GameRoom = {
        ...fresh,
        moveCount: fresh.moveCount + 1,
        gameState: { ...(fresh.gameState || {}), _roomControl: resumeCtrl },
      };
      lastRoomControlPhaseRef.current = 'active';
      setMyActiveRooms((prev) => prev.map((r) => (r.id === fresh.id ? resumed : r)));
      setActiveRoom(resumed);
      showToast('▶️ बाहिरिने अनुरोध रद्द गरी खेलमा फर्कनुभयो।', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/not found|सकिएको|छोडिसक्नु|खारेज|अवैध|छैन|403|404/i.test(msg)) {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom.id));
        closeGameAndReturn(activeRoom);
        return;
      }
      showToast(msg || 'अनुरोध रद्द गर्न सकिएन।', 'warn');
    } finally {
      setExitDecisionBusy(false);
    }
  };

  const handleForceOnlineExitNow = async () => {
    if (!activeRoom || !profile || exitDecisionBusy) return;
    setExitDecisionBusy(true);
    try {
      const fresh = await getRoomById(activeRoom.id);
      if (!fresh) {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom.id));
        closeGameAndReturn(activeRoom);
        return;
      }
      const ctrl = getRoomControl(fresh);
      const action = ctrl?.exitAction ?? 'pause';
      if (action === 'dismiss') {
        await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'dismiss' }).catch(() => {});
        await deleteGameRoom(fresh.id).catch(() => {});
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== fresh.id));
        lastRoomControlPhaseRef.current = 'dismissed';
        closeGameAndReturn(fresh);
        showToast('🗑️ खेल खारेज गरी बाहिर निस्कनुभयो।', 'info');
      } else {
        const pausedCtrl: RoomControlMeta = {
          phase: 'paused',
          pausedByUid: profile.uid,
          pausedAtMs: getServerNowMs(),
        };
        await updateRoomControl({
          room: fresh,
          control: pausedCtrl,
          statusOverride: 'playing',
        }).catch(() => {});
        await sendLiveRoomSignal({ roomId: fresh.id, signalType: 'pause' }).catch(() => {});
        setMyActiveRooms((prev) =>
          prev.map((r) =>
            r.id === fresh.id
              ? { ...fresh, moveCount: fresh.moveCount + 1, gameState: { ...(fresh.gameState || {}), _roomControl: pausedCtrl } }
              : r
          )
        );
        lastRoomControlPhaseRef.current = 'paused';
        closeGameAndReturn(fresh);
        showToast('⏸️ खेल Pause गरी बाहिर निस्कनुभयो।', 'info');
      }
    } catch {
      closeGameAndReturn(activeRoom);
    } finally {
      setExitDecisionBusy(false);
    }
  };

  const handleGroupGameExitAction = async (mode: 'forfeit' | 'dismiss') => {
    const gid = String((activeRoom?.gameState as { _groupId?: string } | undefined)?._groupId || lastRoomGroupIdRef.current || '');
    if (!gid || groupExitBusy) return;
    setGroupExitBusy(true);
    try {
      await leaveGroupGame(gid, mode);
      setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom?.id));
      closeGameAndReturn(activeRoom);
      showToast(
        mode === 'dismiss' ? '🛑 खेल बन्द गरी Group मा फर्काइयो।' : '🏳️ खेल छोडेर Group मा फर्किनुभयो।',
        'info'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/not found|सकिएको|छोडिसक्नु|खारेज|अवैध|छैन|403|404/i.test(msg)) {
        setMyActiveRooms((prev) => prev.filter((r) => r.id !== activeRoom?.id));
        closeGameAndReturn(activeRoom);
        showToast('Group मा फर्काइयो।', 'info');
        return;
      }
      showToast(msg || 'कारबाही सफल भएन।', 'warn');
    } finally {
      setGroupExitBusy(false);
    }
  };

  const handleExitGame = () => {
    if (isSpectator) {
      closeGameAndReturn(activeRoom);
      return;
    }
    if (playMode === 'online' && activeRoom && activeRoom.status === 'playing') {
      if (activeControl?.phase === 'exit_pending') {
        if (activeControl.exitRequestedByUid === profile?.uid) return;
        setShowExitChoiceModal(true);
        return;
      }
      setShowExitChoiceModal(true);
      return;
    }
    const gid = String((activeRoom?.gameState as { _groupId?: string } | undefined)?._groupId || lastRoomGroupIdRef.current || '');
    setShowExitChoiceModal(false);
    setActiveGame(null);
    if (activeRoom?.status === 'finished' || activeRoom?.status === 'waiting') {
      setActiveRoom(null);
    }
    clearActiveSession();
    if (gid) {
      lastRoomGroupIdRef.current = null;
      setShowSocialDrawer(false);
      setActiveGroupId(gid);
    } else {
      setShowSocialDrawer(true);
    }
  };

  useEffect(() => {
    const stopChildGame = () => {
      if (!activeGame) return;
      setShowExitChoiceModal(false);
      setActiveGame(null);
      setActiveRoom(null);
      setShowSocialDrawer(true);
      clearActiveSession();
    };
    window.addEventListener('gchautari:child-time-ended', stopChildGame);
    const stopLockedChildGame = () => {
      if (!activeGame) return;
      setShowExitChoiceModal(false);
      setActiveGame(null);
      setActiveRoom(null);
      setShowSocialDrawer(true);
      clearActiveSession();
      showToast('आजको गेम समय सकियो। G सँग सिक्न र कुरा गर्न भने पाइन्छ।', 'warn');
    };
    window.addEventListener('gchautari:child-games-locked', stopLockedChildGame);
    return () => { window.removeEventListener('gchautari:child-time-ended', stopChildGame); window.removeEventListener('gchautari:child-games-locked', stopLockedChildGame); };
  }, [activeGame]);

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
      const res = await respondLiveGameChallenge({ roomId: room.id, action: 'accept' });
      const joined = res.room || (await getRoomById(room.id));
      if (!joined) throw new Error('खेल कोठा उपलब्ध छैन।');
      lastRoomControlPhaseRef.current = getRoomControl(joined)?.phase ?? 'active';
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
    const { room } = incomingChallenge;
    setIncomingChallenge(null);
    await respondLiveGameChallenge({ roomId: room.id, action: 'reject' }).catch(() => {});
    setMyActiveRooms((prev) => prev.filter((r) => r.id !== room.id));
  };

  const handleSendInGameChat = useCallback(
    (text: string) => {
      const myKey = profile?.uid || 'local';
      triggerBubble(myKey, text);
      if (playMode === 'online' && activeRoom && profile) {
        if (activeRoom.maxPlayers > 2 || Boolean((activeRoom.gameState as { _groupId?: string } | undefined)?._groupId)) {
          const message = { id: crypto.randomUUID(), senderUid: profile.uid, senderName: profile.displayName, text: text.slice(0,240), createdAt: Date.now() };
          setGroupRoomMessages((previous) => {
            const next = [...previous, message].slice(-100);
            try { localStorage.setItem('khelghar.groupchat.' + activeRoom.id, JSON.stringify(next)); } catch {}
            return next;
          });
        }
        void sendGroupRoomChat(activeRoom.id, text).catch(() => {});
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

  if (authUser?.isBanned && !isMasterAdmin) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#0E141B] p-6 text-center text-slate-100">
        <div className="w-full max-w-sm space-y-4 rounded-2xl border border-rose-500/35 bg-[#141E2B] p-6 shadow-2xl">
          <Shield className="mx-auto h-10 w-10 text-rose-400" />
          <h2 className="text-lg font-bold text-white">तपाईंको खाता निलम्बन (Banned) गरिएको छ</h2>
          <p className="text-xs leading-relaxed text-slate-300">
            नियम उल्लङ्घन वा सुरक्षा कारणले Admin द्वारा तपाईंको पहुँच रोकिएको छ। थप जानकारीका लागि प्रशासकसँग सम्पर्क गर्नुहोस्।
          </p>
          <button
            type="button"
            onClick={() => void signOutCloudflare()}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500"
          >
            <LogOut className="h-4 w-4" />
            <span>लगआउट गर्नुहोस्</span>
          </button>
        </div>
      </div>
    );
  }

  if (appConfig?.features?.maintenanceMode && !isMasterAdmin) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#0E141B] p-6 text-center text-slate-100">
        <div className="w-full max-w-sm space-y-4 rounded-2xl border border-amber-400/35 bg-[#141E2B] p-6 shadow-2xl">
          <Wrench className="mx-auto h-10 w-10 text-amber-300" />
          <h2 className="text-lg font-bold text-white">एप मर्मत कार्य (Maintenance)</h2>
          <p className="text-xs leading-relaxed text-slate-300">
            {appConfig.features.maintenanceMessage || 'एप मर्मत कार्य भइरहेको छ। कृपया केही समयपछि पुन: प्रयास गर्नुहोस्।'}
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void loadAppConfig()}
              className="w-full cursor-pointer rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
            >
              पुनः जाँच गर्नुहोस्
            </button>
            {authUser && (
              <button
                type="button"
                onClick={() => void signOutCloudflare()}
                className="w-full cursor-pointer rounded-xl bg-white/10 py-2 text-xs text-slate-300 hover:bg-white/15"
              >
                लगआउट गर्नुहोस्
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="gchautari-app-shell chautari-canopy-bg h-full w-full overflow-hidden bg-[#0A1420] text-slate-100 flex flex-col"
    >
      {(!netOnline || netReconnecting) && (
        <div
          className={`z-[15460] flex shrink-0 items-center justify-center gap-2 border-b px-3 py-1.5 text-[11px] font-semibold ${
            !netOnline
              ? 'border-rose-400/35 bg-rose-500/20 text-rose-100'
              : 'border-amber-400/35 bg-amber-500/15 text-amber-100'
          }`}
        >
          {!netOnline ? <WifiOff className="h-3.5 w-3.5 shrink-0" /> : <Wifi className="h-3.5 w-3.5 shrink-0 animate-pulse" />}
          <span>
            {!netOnline
              ? 'इन्टरनेट जडान टुट्यो — नेटवर्क आएपछि स्वतः जोडिनेछ'
              : 'नेटवर्क फर्कियो — खेल र च्याट पुनः सिन्क हुँदैछ…'}
          </span>
        </div>
      )}
      {activeGame && (
        <>
      {/* Compact Game HUD Header */}
      <header className={`chautari-topbar sticky top-0 h-[68px] min-h-[68px] px-3 sm:px-6 items-center justify-between gap-3 shrink-0 z-50 ${activeGame === 'snake_ladder' ? 'hidden md:flex' : 'flex'}`}>
        <button
          type="button"
          onClick={handleExitGame}
          className="flex items-center gap-2.5 text-left cursor-pointer whitespace-nowrap shrink-0 rounded-xl px-1.5 py-1 hover:bg-white/[0.04]"
        >
          <ChautariLogo size="sm" />
          <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-emerald-100">
            G CHAUTARI
          </span>
        </button>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={handleToggleMute}
            className="chautari-btn-icon h-10 w-10 rounded-xl text-slate-200 flex items-center justify-center cursor-pointer"
            title={muted ? 'आवाज खोल्नुहोस्' : 'आवाज बन्द गर्नुहोस्'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => { setSelectedGameForSocial(null); setShowSocialDrawer(true); }}
            className="chautari-btn-glass h-10 px-3.5 rounded-xl text-xs font-semibold text-slate-100 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquare className="w-4 h-4 text-emerald-300" />
            <span className="hidden sm:inline">साथी र च्याट</span>
            {pendingFriendCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                {pendingFriendCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowAuthModal(true)}
            className="chautari-btn-primary h-10 px-3.5 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <User className="w-4 h-4" />
            <span>
              {profile ? profile.displayName : 'साइन-इन'}
            </span>
          </button>
        </div>
      </header>

        </>
      )}

      {/* Non-blocking Status Banner */}
      {toastBanner && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-[15450] px-4 py-2.5 rounded-xl border shadow-2xl flex items-center gap-3 max-w-[92vw] bg-[#141E2B] border-emerald-400/40 text-xs sm:text-sm text-slate-100">
          <span>{toastBanner.text}</span>
          <button
            type="button"
            onClick={() => setToastBanner(null)}
            className="p-0.5 rounded hover:bg-white/10 text-slate-400 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Viewport: Either Active Game Board OR Chautari Hub */}
      {activeGame ? (
        <main className="flex-1 min-h-0 flex items-center justify-center bg-[#0A1420] overflow-hidden relative">
          {isSpectator && (
            <div className="pointer-events-auto absolute left-1/2 top-2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-cyan-400/40 bg-[#101C2A]/95 px-3 py-1.5 shadow-xl backdrop-blur-sm">
              <Eye className="h-3.5 w-3.5 text-cyan-300" />
              <span className="whitespace-nowrap text-[11px] font-bold text-cyan-100">दर्शक मोड · हेर्दै (आवाज/च्याट बन्द)</span>
              <button
                type="button"
                onClick={handleExitGame}
                className="rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-white/20"
              >
                बाहिर निस्कनुहोस्
              </button>
            </div>
          )}
          <Suspense
            fallback={
              <div className="flex items-center justify-center p-8 text-xs font-medium text-emerald-200">
                खेल लोड हुँदैछ...
              </div>
            }
          >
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
            {activeGame === 'snake_ladder' && (
              <SnakeLadderGame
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
            {activeGame === 'call_break' && (
              <CallBreakGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'quiz' && (
              <QuizGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'changa_chet' && (
              <ChangaChetGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'dandi_biyo' && (
              <DandiBiyoGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'gatti' && (
              <GattiGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'twenty_nine' && (
              <TwentyNineGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'baghchal_puzzle' && (
              <BaghChalPuzzleGame
                currentUser={profile}
                onExit={handleExitGame}
              />
            )}
            {activeGame === 'checkers' && (
              <CheckersGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'akshar_khel' && (
              <AksharKhelGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'hisab_daud' && (
              <HisabDaudGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'nepal_khoj' && (
              <NepalKhojGame
                mode={playMode}
                room={activeRoom}
                currentUser={profile}
                onExit={handleExitGame}
                onSendInGameChat={handleSendInGameChat}
              />
            )}
            {activeGame === 'rang_aakar' && (
              <RangAakarGame
                currentUser={profile}
                onExit={handleExitGame}
              />
            )}
          </Suspense>
          {playMode === 'online' && activeRoom?.status === 'waiting' && !(activeRoom.gameState as { _groupId?: string } | undefined)?._groupId && (
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-[#141E2B]/95 px-3 py-2 shadow-xl backdrop-blur-sm">
              <span className="text-[11px] font-semibold text-emerald-100 whitespace-nowrap">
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
      ) : null}

      {/* Player A: Choose Exit Type (Group Forfeit/Close vs 1v1 45s Pause/Dismiss) Modal */}
      {showExitChoiceModal && playMode === 'online' && activeRoom && (() => {
        const exitGroupId = String((activeRoom.gameState as { _groupId?: string } | undefined)?._groupId || '');
        if (exitGroupId) {
          return (
            <div className="fixed inset-0 z-[15300] bg-black/80 flex items-center justify-center p-4">
              <div className="w-full max-w-sm bg-[#141E2B] border border-emerald-400/40 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
                <LogOut className="w-8 h-8 text-amber-300 mx-auto" />
                <div className="space-y-1">
                  <h3 className="font-display text-lg font-bold text-emerald-100">
                    खेल बीचमै छोडेर Group मा फर्कने?
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    तपाईं छोड्नुभएमा २ खेलाडी खेलमा अर्को साथी विजयी हुनुहुन्छ; ३–४ खेलाडी लुडोमा बाँकीको खेल जारी रहन्छ।
                  </p>
                </div>
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={groupExitBusy}
                    onClick={() => void handleGroupGameExitAction('forfeit')}
                    className="w-full py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>खेल छोडेर Group मा फर्कनुहोस्</span>
                  </button>
                  {activeRoom.hostUid === profile?.uid && (
                    <button
                      type="button"
                      disabled={groupExitBusy}
                      onClick={() => void handleGroupGameExitAction('dismiss')}
                      className="w-full py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>सबैका लागि खेल बन्द गर्नुहोस्</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={groupExitBusy}
                    onClick={() => setShowExitChoiceModal(false)}
                    className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    खेलमै फर्कनुहोस् (रद्द)
                  </button>
                </div>
              </div>
            </div>
          );
        }
        return (
          <div className="fixed inset-0 z-[15300] bg-black/80 flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#141E2B] border border-emerald-400/40 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
              <PauseCircle className="w-8 h-8 text-emerald-300 mx-auto" />
              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold text-emerald-100">
                  खेलबाट कसरी बाहिरिने?
                </h3>
                <p className="text-xs text-slate-300">
                  तपाईंको अनुरोध अर्को खेलाडीको स्क्रिनमा जानेछ (४५ सेकेन्ड समय)।
                </p>
              </div>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleRequestOnlineExit('pause')}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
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
                  className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-xs font-medium cursor-pointer"
                >
                  खेलमै फर्कनुहोस् (रद्द)
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Player A: Waiting 45s on Sent Exit (Pause or Dismiss) Request */}
      {playMode === 'online' &&
        activeRoom &&
        activeControl?.phase === 'exit_pending' &&
        activeControl.exitRequestedByUid === profile?.uid && (
          <div className="fixed inset-0 z-[15300] bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#141E2B] border border-emerald-400/40 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
              <Clock className="w-8 h-8 text-emerald-300 mx-auto" />
              <h3 className="font-display text-lg font-bold text-emerald-100">
                {activeControl.exitAction === 'dismiss'
                  ? 'खेल खारेज (Dismiss) अनुरोध पठाइयो'
                  : 'खेल रोक्ने (Pause) अनुरोध पठाइयो'}
              </h3>
              <p className="text-xs text-slate-300">
                अर्को खेलाडीले स्वीकार गरे{' '}
                {activeControl.exitAction === 'dismiss' ? 'खेल सधैँका लागि Dismiss हुन्छ' : 'खेल Pause हुन्छ'},
                अस्वीकार गरे खेल जारी रहन्छ। जवाफ नआए{' '}
                <span className="font-mono-tabular font-bold text-cyan-300">{exitSecondsLeft}s</span>{' '}
                पछि स्वतः{' '}
                {activeControl.exitAction === 'dismiss' ? 'Dismiss' : 'Pause'} भएर बाहिरिन्छ।
              </p>
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={exitDecisionBusy}
                  onClick={() => void handleCancelOnlineExit()}
                  className="w-full py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-50 text-slate-100 text-xs font-semibold cursor-pointer"
                >
                  रद्द गरी खेलमै फर्कनुहोस्
                </button>
                <button
                  type="button"
                  disabled={exitDecisionBusy}
                  onClick={() => void handleForceOnlineExitNow()}
                  className="w-full py-2 px-3 rounded-xl bg-rose-600/85 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  अहिले नै बाहिर निस्कनुहोस्
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Player B: Incoming Call-Style Exit Request Popup Anywhere in App */}
      {incomingExitRoom && (
        <div className="fixed inset-0 z-[15350] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#141E2B] border-2 border-cyan-400/70 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Clock className="w-9 h-9 text-cyan-300 mx-auto animate-pulse" />
            {(() => {
              const ctrl = getRoomControl(incomingExitRoom);
              const meta = GAMES_CATALOG.find((g) => g.id === incomingExitRoom.gameType);
              const isDismissReq = ctrl?.exitAction === 'dismiss';
              return (
                <>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-bold text-slate-100">
                      {ctrl?.exitRequestedByName || 'खेलाडी'} ले{' '}
                      {isDismissReq ? 'खेल खारेज (Dismiss)' : 'खेल रोक्न (Pause)'} अनुरोध पठाउनुभयो!
                    </h3>
                    <p className="text-xs text-cyan-200">
                      {meta?.titleNe} · Room {incomingExitRoom.roomCode} ·{' '}
                      <span className="font-mono-tabular font-bold">{exitSecondsLeft}s</span>
                    </p>
                  </div>
                  <p className="text-xs text-slate-300">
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
                      className="py-2.5 px-3 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-50 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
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
        <div className="fixed inset-0 z-[15300] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#141E2B] border border-emerald-400/40 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Gamepad2 className="w-8 h-8 text-emerald-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-emerald-100">
                {outgoingChallenge.targetUser.displayName} लाई खेल अनुरोध पठाइयो
              </h3>
              <p className="text-xs text-slate-300">
                {GAMES_CATALOG.find((g) => g.id === outgoingChallenge.gameType)?.titleNe} · जवाफको प्रतीक्षा
              </p>
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-emerald-300">
              {outgoingSecondsLeft}s
            </div>
            <button
              type="button"
              onClick={() => {
                outgoingHandledRef.current = outgoingChallenge.roomId;
                void respondLiveGameChallenge({ roomId: outgoingChallenge.roomId, action: 'cancel' }).catch(() => {});
                setOutgoingChallenge(null);
              }}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-slate-200 cursor-pointer"
            >
              अनुरोध रद्द गर्नुहोस्
            </button>
          </div>
        </div>
      )}

      {/* Incoming Direct-Screen 45s Challenge Modal */}
      {incomingChallenge && (
        <div className="fixed inset-0 z-[15350] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#141E2B] border-2 border-emerald-400/70 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Gamepad2 className="w-9 h-9 text-emerald-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-slate-100">
                {incomingChallenge.fromName} ले खेल चुनौती पठाउनुभयो!
              </h3>
              <p className="text-xs text-emerald-200">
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
        <div className="fixed inset-0 z-[15300] bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#141E2B] border border-emerald-400/55 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Play className="w-8 h-8 text-emerald-300 mx-auto" />
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-emerald-100">
                {reopenWaitingRoom.targetName} लाई Replay अनुरोध पठाइयो
              </h3>
              <p className="text-xs text-slate-300">
                {GAMES_CATALOG.find((g) => g.id === reopenWaitingRoom.room.gameType)?.titleNe} · जवाफको प्रतीक्षा
              </p>
            </div>
            <div className="font-mono-tabular text-2xl font-bold text-emerald-300">
              {reopenWaitingSecondsLeft}s
            </div>
            <button
              type="button"
              onClick={handleCancelReopenWaiting}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-slate-200 cursor-pointer"
            >
              अनुरोध रद्द गर्नुहोस्
            </button>
          </div>
        </div>
      )}

      {/* Player B: Incoming Call-Style 45s Replay Request Popup Anywhere */}
      {incomingReopenRoom && (
        <div className="fixed inset-0 z-[15350] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#141E2B] border-2 border-emerald-400/80 rounded-2xl p-5 text-center space-y-4 shadow-2xl">
            <Play className="w-9 h-9 text-emerald-300 mx-auto animate-pulse" />
            {(() => {
              const ctrl = getRoomControl(incomingReopenRoom);
              const meta = GAMES_CATALOG.find((g) => g.id === incomingReopenRoom.gameType);
              return (
                <>
                  <div className="space-y-1">
                    <h3 className="font-display text-lg font-bold text-slate-100">
                      {ctrl?.reopenRequestedByName || 'खेलाडी'} ले रोकिएको खेल फेरि खेल्न अनुरोध पठाउनुभयो!
                    </h3>
                    <p className="text-xs text-emerald-200">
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
      <Suspense fallback={null}>
        {showAuthModal && (
          <AuthProfileModal
            isOpen={showAuthModal}
            onClose={() => setShowAuthModal(false)}
            authUser={authUser}
            profile={profile}
            onProfileCreated={(created) => setProfile(created)}
            onAuthRefreshed={() => setAuthRefreshTick((t) => t + 1)}
            wallpapers={appConfig?.wallpapers || []}
            selectedWallpaperId={
              appConfig?.selectedWallpaper?.id ||
              profile?.selectedWallpaperId ||
              authUser?.selectedWallpaperId ||
              'default-emerald'
            }
            wallpaperQuota={appConfig?.wallpaperQuota || null}
            onSelectWallpaper={(wallpaperId) => handleSelectWallpaper(wallpaperId)}
            isAdmin={isMasterAdmin}
            onOpenAdmin={() => setAdminModalOpen(true)}
            onOpenQr={() => {
              setShowSocialDrawer(true);
              setQrOpenSignal((s) => s + 1);
            }}
          />
        )}

        {adminModalOpen && isMasterAdmin && (
          <AdminDashboardModal
            open={adminModalOpen && isMasterAdmin}
            onClose={() => setAdminModalOpen(false)}
            currentUserEmail={authUser?.email || null}
            onConfigUpdated={() => void loadAppConfig()}
          />
        )}
      </Suspense>

      <AppUpdateChecker />

      <SocialDrawer
        isOpen={showSocialDrawer || !activeGame}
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
        onOpenGroupRooms={() => setShowGroupHub(true)}
        groupInviteCount={groupInviteCount}
        selectedGame={selectedGameForSocial ?? activeGame}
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
        appFeatures={appConfig?.features || null}
        selectedWallpaper={appConfig?.selectedWallpaper || null}
        wallpapers={appConfig?.wallpapers || []}
        roomWallpapers={appConfig?.roomWallpapers || {}}
        wallpaperQuota={appConfig?.wallpaperQuota || null}
        onSelectRoomWallpaper={(wallpaperId, roomKey) => handleSelectWallpaper(wallpaperId, roomKey)}
        pendingAddUsername={pendingAddUsername}
        onClearPendingAddUsername={() => setPendingAddUsername(null)}
        qrOpenSignal={qrOpenSignal}
      />

      {playMode === 'online' && activeRoom && activeRoom.maxPlayers > 2 && !(activeRoom.gameState as { _groupId?: string } | undefined)?._groupId && (
        <button type="button" onClick={() => setShowSocialDrawer(true)}
          className="fixed right-3 top-20 z-[75] flex items-center gap-2 rounded-full border border-emerald-400/40 bg-[#141E2B]/95 px-3 py-2 text-xs font-bold text-emerald-100 shadow-xl backdrop-blur-sm">
          👥 Friends <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px]">{activeRoom.players.length}/{activeRoom.maxPlayers}</span>
        </button>
      )}
      {playMode === 'online' &&
        activeRoom &&
        !isSpectator &&
        (activeRoom.maxPlayers > 2 || Boolean((activeRoom.gameState as { _groupId?: string } | undefined)?._groupId)) && (
        <div className="fixed bottom-4 left-3 z-[65] flex flex-col items-start gap-2">
          {showGroupRoomChat && (
            <section className="w-[min(88vw,340px)] overflow-hidden rounded-2xl border border-emerald-400/30 bg-[#141E2B]/95 shadow-2xl backdrop-blur-md">
              <header className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                <strong className="text-xs text-emerald-100">🎮 खेलाडी च्याट · {activeRoom.players.length}/{activeRoom.maxPlayers}</strong>
                <button type="button" onClick={() => setShowGroupRoomChat(false)} className="rounded-md p-1 text-slate-400 hover:bg-white/10" aria-label="च्याट बन्द"><X className="h-4 w-4" /></button>
              </header>
              <div className="max-h-52 min-h-24 space-y-2 overflow-y-auto p-3">
                {confirmGroupChatDeleteId && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/35 bg-rose-950/50 px-2.5 py-1.5 text-[11px] text-rose-100">
                    <span>यो सन्देश आफ्नो मोबाइलबाट हटाउने?</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setGroupRoomMessages((previous) => {
                            const next = previous.filter((item) => item.id !== confirmGroupChatDeleteId);
                            try { localStorage.setItem('khelghar.groupchat.' + activeRoom.id, JSON.stringify(next)); } catch {}
                            return next;
                          });
                          setConfirmGroupChatDeleteId(null);
                        }}
                        className="rounded-lg bg-rose-600 px-2 py-0.5 font-bold text-white"
                      >
                        हटाउनुहोस्
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmGroupChatDeleteId(null)}
                        className="rounded-lg bg-white/10 px-2 py-0.5 text-slate-200"
                      >
                        रद्द
                      </button>
                    </div>
                  </div>
                )}
                {groupRoomMessages.length === 0 ? <p className="py-5 text-center text-[11px] text-slate-400">खेलाडीहरू बीच मात्र सन्देश चल्छ।</p> : groupRoomMessages.map((message) => (
                  <div key={message.id} className={`flex ${message.senderUid === profile?.uid ? 'justify-end' : 'justify-start'}`}>
                    <div
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setConfirmGroupChatDeleteId(message.id);
                      }}
                      onTouchStart={() => {
                        groupChatLongPressRef.current = setTimeout(() => {
                          setConfirmGroupChatDeleteId(message.id);
                        }, 650);
                      }}
                      onTouchEnd={() => { if (groupChatLongPressRef.current) clearTimeout(groupChatLongPressRef.current); }}
                      onTouchMove={() => { if (groupChatLongPressRef.current) clearTimeout(groupChatLongPressRef.current); }}
                      className={`max-w-[85%] rounded-xl px-2.5 py-1.5 ${message.senderUid === profile?.uid ? 'bg-emerald-600/30 text-emerald-50' : 'bg-white/10 text-slate-100'}`}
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
                <input value={groupRoomChatDraft} onChange={(event) => setGroupRoomChatDraft(event.target.value)} maxLength={240} placeholder="खेलाडीलाई लेख्नुहोस्…" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0E141B] px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400" />
                <button type="submit" disabled={!groupRoomChatDraft.trim()} className="rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white disabled:opacity-40">पठाऊ</button>
              </form>
            </section>
          )}
          <button type="button" onClick={() => setShowGroupRoomChat((value) => !value)} className="flex items-center gap-2 rounded-2xl border border-emerald-400/40 bg-[#141E2B]/95 px-3 py-2 text-xs font-bold text-emerald-100 shadow-xl backdrop-blur-sm">
            💬 खेलाडी च्याट {groupRoomMessages.length > 0 && <span className="rounded-lg bg-emerald-500 px-1.5 py-0.5 text-[9px] text-slate-950">{groupRoomMessages.length}</span>}
          </button>
        </div>
      )}

      <Suspense fallback={null}>
        {playMode === 'online' &&
          activeRoom &&
          activeRoom.status === 'playing' &&
          !isSpectator &&
          profile &&
          activeRoom.playerUids.some((u) => u !== profile.uid && !String(u).startsWith('khelghar-ai')) && (
            <TableVoiceControls room={activeRoom} myUid={profile.uid} />
          )}
        {showLobbyModal && (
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
        )}

        {showGroupHub && (
          <GroupRoomsHub
            isOpen={showGroupHub}
            onClose={() => setShowGroupHub(false)}
            currentUser={profile}
            onOpenGroupRoom={(gid) => {
              setShowGroupHub(false);
              setActiveGroupId(gid);
            }}
            onInviteCountChange={setGroupInviteCount}
          />
        )}

        {profile && activeGroupId && (
          <GroupRoomView
            groupId={activeGroupId}
            onClose={() => setActiveGroupId(null)}
            currentUser={profile}
            friends={groupFriends}
            appFeatures={appConfig?.features || null}
            wallpapers={appConfig?.wallpapers || []}
            selectedWallpaper={appConfig?.selectedWallpaper || null}
            roomWallpapers={appConfig?.roomWallpapers || {}}
            wallpaperQuota={appConfig?.wallpaperQuota || null}
            onSelectRoomWallpaper={(wallpaperId, roomKey) => handleSelectWallpaper(wallpaperId, roomKey)}
            onOpenGameRoom={(room) => {
              const gid = activeGroupId || String((room.gameState as { _groupId?: string } | undefined)?._groupId || '');
              if (gid) lastRoomGroupIdRef.current = gid;
              setActiveGroupId(null);
              void handleEnterRoom(room);
            }}
          />
        )}
      </Suspense>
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
