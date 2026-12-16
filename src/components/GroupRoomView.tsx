import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  Crown,
  Eye,
  Gamepad2,
  Image as ImageIcon,
  Lock,
  LogOut,
  Mic,
  MicOff,
  MoreVertical,
  Music2,
  Play,
  Send,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  apiUrl,
  buildAuthenticatedWsUrl,
  getCloudflareAccessToken,
  notifyWsSessionRevoked,
  sanitizeWallpaperCss,
  sanitizeWallpaperImageUrl,
} from '../lib/cloudflareAuth';
import {
  beginGroupGame,
  cancelGroupInvite,
  clearSocialGroupChat,
  clearSocialGroupGame,
  deleteSocialGroupRoom,
  getGroupRoomDetail,
  GroupRoomDetailResponse,
  inviteToGroupRoom,
  isUserOnline,
  kickGroupMember,
  leaveGroupGame,
  leaveSocialGroupRoom,
  respondGroupGame,
  sendSocialGroupChat,
  setSocialGroupMic,
  startSocialGroupGame,
  uploadGroupRoomKeys,
} from '../lib/cloudflareService';
import {
  decryptGroupMessage,
  encryptGroupMessage,
  ensureGroupEpochAesKey,
  ensureMyE2eeIdentity,
  isWebCryptoSupported,
} from '../lib/e2ee';
import { triggerHaptic } from '../lib/haptics';
import { soundFX } from '../lib/sound';
import {
  GROUP_VOICE_BITRATE_BPS,
  GroupRemoteSpeechMonitor,
  LocalMicVadController,
  applyAudioSenderEncoding,
  createLocalMicVadController,
  setLocalDescriptionWithOpusTuning,
} from '../lib/webrtcAudio';
import { AppFeatures, GAMES_CATALOG, GameRoom, GameType, GroupRoomMsg, UserProfile, WallpaperPreset, WallpaperQuota } from '../types/game';
import { buildRoomInitialState } from '../lib/gameInitialStates';
const PrivateRoomMusic = lazy(() => import('./PrivateRoomMusic').then((m) => ({ default: m.PrivateRoomMusic })));
const WallpaperPickerModal = lazy(() => import('./WallpaperPickerModal').then((m) => ({ default: m.WallpaperPickerModal })));

interface Props {
  groupId: string | null;
  onClose: () => void;
  currentUser: UserProfile;
  friends: UserProfile[];
  onOpenGameRoom: (room: GameRoom) => void;
  appFeatures?: AppFeatures | null;
  wallpapers?: WallpaperPreset[];
  selectedWallpaper?: WallpaperPreset | null;
  roomWallpapers?: Record<string, string>;
  wallpaperQuota?: WallpaperQuota | null;
  onSelectRoomWallpaper?: (wallpaperId: string, roomKey: string) => Promise<void>;
}

const QUICK_REPLIES = [
  'नमस्ते 👋',
  'खेल्ने हो? 🎮',
  'मेरो पालो!',
  'एकछिन है ⏳',
  'गज्जब! 🔥',
  'सुरु गरौँ!',
];

const GROUP_GAMES = GAMES_CATALOG.filter((g) => g.id !== 'yatra');

const RemoteAudioPlayer: React.FC<{
  stream: MediaStream;
  onPlaybackBlocked?: () => void;
  onPlaybackStarted?: () => void;
}> = ({ stream, onPlaybackBlocked, onPlaybackStarted }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    const tryPlay = () => {
      void el
        .play()
        .then(() => onPlaybackStarted?.())
        .catch(() => onPlaybackBlocked?.());
    };
    tryPlay();
    el.onloadedmetadata = tryPlay;
    el.oncanplay = tryPlay;
    return () => {
      el.onloadedmetadata = null;
      el.oncanplay = null;
    };
  }, [stream, onPlaybackBlocked, onPlaybackStarted]);
  return <audio ref={audioRef} autoPlay playsInline className="hidden" data-group-remote-audio="1" />;
};

export const GroupRoomView: React.FC<Props> = ({
  groupId,
  onClose,
  currentUser,
  friends,
  onOpenGameRoom,
  appFeatures,
  wallpapers = [],
  selectedWallpaper = null,
  roomWallpapers = {},
  wallpaperQuota = null,
  onSelectRoomWallpaper,
}) => {
  const [detail, setDetail] = useState<GroupRoomDetailResponse | null>(null);
  const [onlineUids, setOnlineUids] = useState<string[]>([currentUser.uid]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [invitingUid, setInvitingUid] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'leave' | 'delete' | 'clear_chat' | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [showGroupMenu, setShowGroupMenu] = useState(false);
  const [showMusicBar, setShowMusicBar] = useState(false);
  const [showWallpaperPicker, setShowWallpaperPicker] = useState(false);
  const groupMenuRef = useRef<HTMLDivElement | null>(null);
  const groupMenuPortalRef = useRef<HTMLDivElement | null>(null);

  const [chatText, setChatText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [decryptedMsgs, setDecryptedMsgs] = useState<Record<string, string>>({});
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [showGamePicker, setShowGamePicker] = useState(false);
  const [selectedGameType, setSelectedGameType] = useState<GameType>('pasa_ludo');
  const [selectedPlayers, setSelectedPlayers] = useState<string[]>([]);
  const [startingGame, setStartingGame] = useState(false);
  const [gameActionBusy, setGameActionBusy] = useState(false);
  const lastAnnouncedGameRoomIdRef = useRef<string | null>(null);
  const lastAutoOpenedGameIdRef = useRef<string | null>(null);
  const onOpenGameRoomRef = useRef(onOpenGameRoom);
  onOpenGameRoomRef.current = onOpenGameRoom;

  // Live Toggle Mic + VAD (Voice Activity Detection + Auto-Gate)
  const [myMicOn, setMyMicOn] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [vadGateEnabled, setVadGateEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gchautari.group.vadGate') !== '0';
    } catch {
      return true;
    }
  });
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [remoteSpeakingUids, setRemoteSpeakingUids] = useState<Record<string, boolean>>({});
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [groupAudioNeedsTap, setGroupAudioNeedsTap] = useState(false);
  const wasGroupAudioActiveRef = useRef(false);
  const localVadRef = useRef<LocalMicVadController | null>(null);
  const remoteSpeechMonitorRef = useRef<GroupRemoteSpeechMonitor | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.cloudflare.com:3478' }]);
  const iceServersFetchedAtRef = useRef(0);
  const pcsRef = useRef<
    Map<
      string,
      {
        pc: RTCPeerConnection;
        makingOffer: boolean;
        ignoreOffer: boolean;
        recoveryTimer: ReturnType<typeof setTimeout> | null;
        restartAttempts: number;
      }
    >
  >(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const myMicOnRef = useRef(false);
  myMicOnRef.current = myMicOn;

  const refreshDetail = useCallback(
    async (silent = false) => {
      if (!groupId) return;
      if (!silent) setLoading(true);
      try {
        const res = await getGroupRoomDetail(groupId);
        setDetail(res);
        if (Array.isArray(res.onlineUids)) {
          setOnlineUids(Array.from(new Set([currentUser.uid, ...res.onlineUids])));
        }
        const me = res.members.find((m) => m.uid === currentUser.uid);
        if (me) setMyMicOn(me.micOn);
      } catch (e) {
        if (!silent) setErr(e instanceof Error ? e.message : 'Group Room लोड हुन सकेन।');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [groupId, currentUser.uid]
  );

  useEffect(() => {
    if (!groupId) return;
    setDetail(null);
    setErr('');
    setStatusMsg('');
    setDecryptedMsgs({});
    setMyMicOn(false);
    setShowGroupMenu(false);
    setShowMusicBar(false);
    setShowGamePicker(false);
    setShowWallpaperPicker(false);
    lastAnnouncedGameRoomIdRef.current = null;
    lastAutoOpenedGameIdRef.current = null;
    if (isWebCryptoSupported()) {
      void ensureMyE2eeIdentity(currentUser.uid).catch(() => {});
    }
    void refreshDetail(false);
  }, [groupId, currentUser.uid, refreshDetail]);

  useEffect(() => {
    if (!showGroupMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        groupMenuRef.current?.contains(target) ||
        groupMenuPortalRef.current?.contains(target)
      ) {
        return;
      }
      setShowGroupMenu(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [showGroupMenu]);

  useEffect(() => {
    if (!statusMsg) return;
    const t = setTimeout(() => setStatusMsg(''), 4000);
    return () => clearTimeout(t);
  }, [statusMsg]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [detail?.messages.length]);

  useEffect(() => {
    const waitingExp = Number((detail?.activeGameRoom?.gameState as any)?._waitingExpiresAt || 0);
    const hasWaitingCountdown = detail?.activeGameRoom?.status === 'waiting' && waitingExp > 0;
    if (!detail?.invites?.length && !hasWaitingCountdown) return;
    setNowTick(Date.now());
    let firedWaitingRefresh = false;
    const t = setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (detail?.invites?.some((i) => i.expiresAt <= now)) {
        void refreshDetail(true);
      }
      if (hasWaitingCountdown && waitingExp <= now && !firedWaitingRefresh) {
        firedWaitingRefresh = true;
        void refreshDetail(true);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [detail?.invites, detail?.activeGameRoom?.id, detail?.activeGameRoom?.status, detail?.activeGameRoom?.gameState, refreshDetail]);

  const loadIceServers = useCallback(async () => {
    try {
      const token = getCloudflareAccessToken();
      const res = await fetch(apiUrl('/api/turn-credentials'), {
        credentials: 'include',
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.iceServers) && data.iceServers.length) {
        iceServersRef.current = data.iceServers;
        iceServersFetchedAtRef.current = Date.now();
        for (const entry of pcsRef.current.values()) {
          try {
            entry.pc.setConfiguration({ iceServers: data.iceServers });
          } catch {}
        }
      }
    } catch {}
  }, []);

  // Load ICE servers cleanly
  useEffect(() => {
    if (!groupId) return;
    void loadIceServers();
  }, [groupId, loadIceServers]);

  // Decrypt incoming or loaded E2EE group messages
  useEffect(() => {
    if (!groupId || !detail?.messages?.length) return;
    const encryptedItems = detail.messages.filter((m) => typeof m.text === 'string' && m.text.startsWith('e2ee_grp_v1:'));
    if (!encryptedItems.length) return;
    let cancelled = false;
    void (async () => {
      const updates: Record<string, string> = {};
      let missingKey = false;
      for (const m of encryptedItems) {
        const plain = await decryptGroupMessage({
          groupId,
          myUid: currentUser.uid,
          senderUid: m.senderUid,
          rawText: m.text,
          groupKeys: detail.groupKeys,
        });
        updates[m.id] = plain;
        if (plain.includes('साँचो उपलब्ध छैन')) missingKey = true;
      }
      if (!cancelled) {
        setDecryptedMsgs((prev) => ({ ...prev, ...updates }));
        if (missingKey) {
          void refreshDetail(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [groupId, currentUser.uid, detail?.messages, detail?.groupKeys, refreshDetail]);

  const sendRtcSignal = useCallback(
    (toUid: string, signalType: 'offer' | 'answer' | 'ice' | 'bye', payload?: unknown) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: 'group:rtc-signal', toUid, signalType, payload: payload ?? null }));
    },
    []
  );

  const closePeer = useCallback((peerUid: string) => {
    const entry = pcsRef.current.get(peerUid);
    if (entry) {
      if (entry.recoveryTimer) clearTimeout(entry.recoveryTimer);
      try {
        entry.pc.onnegotiationneeded = null;
        entry.pc.onicecandidate = null;
        entry.pc.oniceconnectionstatechange = null;
        entry.pc.ontrack = null;
        entry.pc.close();
      } catch {}
      pcsRef.current.delete(peerUid);
    }
    pendingIceRef.current.delete(peerUid);
    setRemoteStreams((prev) => {
      if (!prev[peerUid]) return prev;
      const next = { ...prev };
      delete next[peerUid];
      return next;
    });
  }, []);

  const syncLocalTracksToPeer = useCallback((pc: RTCPeerConnection, stream: MediaStream | null) => {
    const senders = pc.getSenders();
    const audioSenders = senders.filter((s) => s.track?.kind === 'audio' || s.track === null);
    if (stream) {
      const track = stream.getAudioTracks()[0] || null;
      if (!track) return;
      if (audioSenders.length > 0) {
        void audioSenders[0]
          .replaceTrack(track)
          .then(() => applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS))
          .catch(() => {});
      } else {
        pc.addTrack(track, stream);
        void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
      }
    } else {
      for (const sender of senders) {
        if (sender.track && sender.track.kind === 'audio') {
          try {
            pc.removeTrack(sender);
          } catch {}
        }
      }
      if (pc.getTransceivers().length === 0) {
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch {}
      }
    }
  }, []);

  const ensurePeer = useCallback(
    (peerUid: string) => {
      const existing = pcsRef.current.get(peerUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      const entry = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        recoveryTimer: null as ReturnType<typeof setTimeout> | null,
        restartAttempts: 0,
      };
      pcsRef.current.set(peerUid, entry);

      syncLocalTracksToPeer(pc, localStreamRef.current);

      pc.onicecandidate = (e) => {
        if (e.candidate) sendRtcSignal(peerUid, 'ice', e.candidate.toJSON());
      };

      pc.ontrack = (e) => {
        const baseStream = e.streams?.[0] || new MediaStream([e.track]);
        if (!baseStream.getTracks().includes(e.track)) {
          baseStream.addTrack(e.track);
        }
        const refreshStream = () => {
          const fresh = new MediaStream(baseStream.getTracks());
          setRemoteStreams((prev) => ({ ...prev, [peerUid]: fresh }));
          try {
            (window as unknown as { GChautariAndroid?: { reapplyAudioRoute?: () => void } }).GChautariAndroid?.reapplyAudioRoute?.();
          } catch {}
        };
        refreshStream();
        e.track.onunmute = refreshStream;
        e.track.onended = refreshStream;
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          if (entry.recoveryTimer) {
            clearTimeout(entry.recoveryTimer);
            entry.recoveryTimer = null;
          }
          entry.restartAttempts = 0;
          return;
        }
        if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          if (entry.recoveryTimer) clearTimeout(entry.recoveryTimer);
          const delay = pc.iceConnectionState === 'failed' ? 250 : 5000;
          entry.recoveryTimer = setTimeout(async () => {
            entry.recoveryTimer = null;
            if (pcsRef.current.get(peerUid) !== entry || entry.restartAttempts >= 3) return;
            entry.restartAttempts += 1;
            try {
              if (
                Date.now() - iceServersFetchedAtRef.current > 12 * 3600_000 ||
                iceServersRef.current.length <= 1
              ) {
                await loadIceServers();
              }
              entry.makingOffer = true;
              const offer = await pc.createOffer({ iceRestart: true });
              await setLocalDescriptionWithOpusTuning(pc, offer, {
                maxAverageBitrateBps: GROUP_VOICE_BITRATE_BPS,
              });
              void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
              sendRtcSignal(peerUid, 'offer', pc.localDescription);
            } catch {
            } finally {
              entry.makingOffer = false;
            }
          }, delay);
        }
      };

      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true;
          const offer = await pc.createOffer();
          await setLocalDescriptionWithOpusTuning(pc, offer, {
            maxAverageBitrateBps: GROUP_VOICE_BITRATE_BPS,
          });
          void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
          sendRtcSignal(peerUid, 'offer', pc.localDescription);
        } catch {
        } finally {
          entry.makingOffer = false;
        }
      };

      return entry;
    },
    [loadIceServers, sendRtcSignal, syncLocalTracksToPeer]
  );

  const hasGroupVoice = myMicOn || Object.keys(remoteStreams).length > 0;
  useEffect(() => {
    const bridge = (window as unknown as {
      GChautariAndroid?: {
        setCallAudioState?: (active: boolean, isVideo: boolean, preferredRoute: string) => void;
        setActiveAudioCall?: (active: boolean) => void;
        reapplyAudioRoute?: () => void;
      };
    }).GChautariAndroid;
    if (!bridge) return;
    if (hasGroupVoice) {
      wasGroupAudioActiveRef.current = true;
      try {
        bridge.setActiveAudioCall?.(true);
        bridge.setCallAudioState?.(true, false, 'speaker');
        bridge.reapplyAudioRoute?.();
      } catch {}
    } else if (wasGroupAudioActiveRef.current) {
      wasGroupAudioActiveRef.current = false;
      try {
        bridge.setActiveAudioCall?.(false);
        bridge.setCallAudioState?.(false, false, 'auto');
      } catch {}
    }
  }, [hasGroupVoice]);

  // Monitor remote group audio streams with a single shared AudioContext for live speaking badges
  useEffect(() => {
    if (!remoteSpeechMonitorRef.current) {
      remoteSpeechMonitorRef.current = new GroupRemoteSpeechMonitor((map) => {
        setRemoteSpeakingUids(map);
      });
    }
    remoteSpeechMonitorRef.current.syncStreams(remoteStreams);
  }, [remoteStreams]);

  // Keep VAD gate setting synced with local VAD controller
  useEffect(() => {
    localVadRef.current?.setGateEnabled(vadGateEnabled);
    try {
      localStorage.setItem('gchautari.group.vadGate', vadGateEnabled ? '1' : '0');
    } catch {}
  }, [vadGateEnabled]);

  // Clean up all mic, VAD monitors & peer connections on unmount or groupId change
  useEffect(() => {
    return () => {
      localVadRef.current?.stop();
      localVadRef.current = null;
      setLocalSpeaking(false);
      remoteSpeechMonitorRef.current?.destroy();
      remoteSpeechMonitorRef.current = null;
      setRemoteSpeakingUids({});
      if (wasGroupAudioActiveRef.current) {
        wasGroupAudioActiveRef.current = false;
        const bridge = (window as unknown as {
          GChautariAndroid?: {
            setCallAudioState?: (active: boolean, isVideo: boolean, preferredRoute: string) => void;
            setActiveAudioCall?: (active: boolean) => void;
          };
        }).GChautariAndroid;
        try {
          bridge?.setActiveAudioCall?.(false);
          bridge?.setCallAudioState?.(false, false, 'auto');
        } catch {}
      }
      for (const peerUid of Array.from(pcsRef.current.keys())) {
        closePeer(peerUid);
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (groupId) {
        void setSocialGroupMic(groupId, false).catch(() => {});
      }
    };
  }, [groupId, closePeer]);

  // Connect Group WebSocket
  useEffect(() => {
    if (!groupId) return;
    let alive = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (!alive) return;
      void buildAuthenticatedWsUrl(`/ws/group/${encodeURIComponent(groupId)}`).then((wsUrl) => {
        if (!alive) return;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        ws.onopen = () => {
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              try { ws.send(JSON.stringify({ type: 'group:ping' })); } catch {}
            }
          }, 25000);
        };

        ws.onmessage = async (ev) => {
          try {
            const data = JSON.parse(String(ev.data || '{}')) as Record<string, any>;
            if (data.type === 'session:revoked') {
              alive = false;
              try { ws.close(); } catch {}
              notifyWsSessionRevoked();
              onClose();
              return;
            }
            if (data.type === 'group:deleted' || data.closeUid === currentUser.uid || data.kickedUid === currentUser.uid) {
              onClose();
              return;
            }
            if (data.type === 'group:keys-updated') {
              void refreshDetail(true);
              return;
            }
            if (data.type === 'group:connected' || data.type === 'group:presence') {
              if (Array.isArray(data.onlineUids)) {
                setOnlineUids(Array.from(new Set([currentUser.uid, ...data.onlineUids.map(String)])));
              }
              return;
            }
            if (data.type === 'group:state') {
              if (Array.isArray(data.onlineUids)) {
                setOnlineUids(Array.from(new Set([currentUser.uid, ...data.onlineUids.map(String)])));
              }
              if (data.room && Array.isArray(data.members) && !data.keyRotated) {
                setDetail((prev) => ({
                  room: data.room,
                  members: data.members,
                  invites: data.invites || [],
                  messages: prev?.messages || data.messages || [],
                  activeGameRoom: data.activeGameRoom ?? null,
                  onlineUids: Array.isArray(data.onlineUids) ? data.onlineUids : prev?.onlineUids,
                  groupKeys: Array.isArray(data.groupKeys) ? data.groupKeys : prev?.groupKeys,
                }));
              } else {
                void refreshDetail(true);
              }
              if (data.startedGameRoom?.id && lastAutoOpenedGameIdRef.current !== data.startedGameRoom.id) {
                const started = data.startedGameRoom as GameRoom;
                lastAutoOpenedGameIdRef.current = started.id;
                if (Array.isArray(started.playerUids) && started.playerUids.includes(currentUser.uid)) {
                  onOpenGameRoomRef.current(started);
                }
              }
              return;
            }
            if (data.type === 'group:chat' && data.message) {
              const msg = data.message as GroupRoomMsg;
              setDetail((prev) => {
                if (!prev) return prev;
                if (prev.messages.some((m) => m.id === msg.id)) return prev;
                return { ...prev, messages: [...prev.messages, msg] };
              });
              return;
            }
            if (data.type === 'group:chat-cleared') {
              setDetail((prev) => (prev ? { ...prev, messages: [] } : prev));
              setStatusMsg('Group च्याट मेटाइयो।');
              return;
            }
            if (data.type === 'group:mic-state') {
              setDetail((prev) => {
                if (!prev) return prev;
                if (Array.isArray(data.members)) {
                  return { ...prev, members: data.members };
                }
                return {
                  ...prev,
                  members: prev.members.map((m) =>
                    m.uid === data.uid ? { ...m, micOn: Boolean(data.micOn) } : m
                  ),
                };
              });
              return;
            }
            if (data.type === 'group:rtc-signal' && data.fromUid && data.fromUid !== currentUser.uid) {
              const fromUid = String(data.fromUid);
              const sig = String(data.signalType || '');
              if (sig === 'bye') {
                closePeer(fromUid);
                return;
              }
              const entry = ensurePeer(fromUid);
              const pc = entry.pc;
              const polite = currentUser.uid > fromUid;
              try {
                if (sig === 'offer' && data.payload) {
                  const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
                  entry.ignoreOffer = !polite && offerCollision;
                  if (entry.ignoreOffer) return;
                  await pc.setRemoteDescription(new RTCSessionDescription(data.payload));
                  syncLocalTracksToPeer(pc, localStreamRef.current);
                  const answer = await pc.createAnswer();
                  await setLocalDescriptionWithOpusTuning(pc, answer, {
                    maxAverageBitrateBps: GROUP_VOICE_BITRATE_BPS,
                  });
                  void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
                  sendRtcSignal(fromUid, 'answer', pc.localDescription);
                  const queued = pendingIceRef.current.get(fromUid) || [];
                  pendingIceRef.current.delete(fromUid);
                  for (const cand of queued) {
                    await pc.addIceCandidate(cand).catch(() => {});
                  }
                } else if (sig === 'answer' && data.payload) {
                  await pc.setRemoteDescription(new RTCSessionDescription(data.payload));
                  const queued = pendingIceRef.current.get(fromUid) || [];
                  pendingIceRef.current.delete(fromUid);
                  for (const cand of queued) {
                    await pc.addIceCandidate(cand).catch(() => {});
                  }
                } else if (sig === 'ice' && data.payload) {
                  if (!entry.ignoreOffer) {
                    if (pc.remoteDescription) {
                      await pc.addIceCandidate(data.payload).catch(() => {});
                    } else {
                      const list = pendingIceRef.current.get(fromUid) || [];
                      list.push(data.payload);
                      pendingIceRef.current.set(fromUid, list);
                    }
                  }
                }
              } catch {}
            }
          } catch {}
        };

        ws.onclose = (ev) => {
          if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
          if (ev.code === 4001) {
            alive = false;
            notifyWsSessionRevoked();
            onClose();
            return;
          }
          if (!alive) return;
          reconnectTimer = setTimeout(connect, 2500);
        };
      });
    };

    connect();
    return () => {
      alive = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      try {
        wsRef.current?.close();
      } catch {}
      wsRef.current = null;
    };
  }, [groupId, currentUser.uid, onClose, refreshDetail, ensurePeer, closePeer, sendRtcSignal, syncLocalTracksToPeer]);

  // Synchronize WebRTC connections whenever active speakers or member list updates
  useEffect(() => {
    const members = detail?.members || [];
    const peerIds = new Set(members.filter((m) => m.uid !== currentUser.uid).map((m) => m.uid));

    for (const existingUid of Array.from(pcsRef.current.keys())) {
      const m = members.find((x) => x.uid === existingUid);
      const shouldKeep = peerIds.has(existingUid) && (myMicOn || Boolean(m?.micOn));
      if (!shouldKeep) closePeer(existingUid);
    }

    for (const m of members) {
      if (m.uid === currentUser.uid) continue;
      if (myMicOn || m.micOn) {
        const entry = ensurePeer(m.uid);
        syncLocalTracksToPeer(entry.pc, myMicOn ? localStreamRef.current : null);
      }
    }
  }, [detail?.members, myMicOn, currentUser.uid, ensurePeer, closePeer, syncLocalTracksToPeer]);

  const toggleMyMic = async () => {
    if (!groupId || micBusy) return;
    setMicBusy(true);
    setErr('');
    try {
      if (!myMicOn) {
        const activeRemoteSpeakers = (detail?.members || []).filter((m) => m.micOn && m.uid !== currentUser.uid).length;
        if (activeRemoteSpeakers >= 6) {
          throw new Error('एकैपटक अधिकतम ६ जनाले मात्र माइक खोल्न मिल्छ (आवाज स्पष्ट राख्न)।');
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('यो उपकरणमा माइक उपलब्ध छैन।');
        }
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: { ideal: true },
              noiseSuppression: { ideal: true },
              autoGainControl: { ideal: true },
              channelCount: { ideal: 1 },
            },
          });
        } catch (err) {
          const name = err instanceof DOMException ? err.name : '';
          if (name === 'NotAllowedError' || name === 'SecurityError') throw err;
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        const micTrack = stream.getAudioTracks()[0];
        if (micTrack) micTrack.contentHint = 'speech';
        localStreamRef.current = stream;
        localVadRef.current?.stop();
        localVadRef.current = createLocalMicVadController({
          stream,
          gateEnabled: vadGateEnabled,
          onSpeakingChange: (speaking) => setLocalSpeaking(speaking),
        });
        await setSocialGroupMic(groupId, true);
        setMyMicOn(true);
        triggerHaptic('medium');
        for (const [, entry] of pcsRef.current.entries()) {
          syncLocalTracksToPeer(entry.pc, stream);
        }
      } else {
        localVadRef.current?.stop();
        localVadRef.current = null;
        setLocalSpeaking(false);
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
        }
        await setSocialGroupMic(groupId, false);
        setMyMicOn(false);
        triggerHaptic('light');
        for (const [peerUid, entry] of pcsRef.current.entries()) {
          const peerMember = detail?.members.find((m) => m.uid === peerUid);
          if (!peerMember?.micOn) {
            sendRtcSignal(peerUid, 'bye');
            closePeer(peerUid);
          } else {
            syncLocalTracksToPeer(entry.pc, null);
          }
        }
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'माइक खोल्न सकिएन।');
    } finally {
      setMicBusy(false);
    }
  };

  const members = detail?.members || [];
  const activeInvites = useMemo(
    () => (detail?.invites || []).filter((i) => i.expiresAt > nowTick),
    [detail?.invites, nowTick]
  );
  const isHost = detail?.room.hostUid === currentUser.uid;
  const availableFriends = useMemo(() => {
    const memberSet = new Set(members.map((m) => m.uid));
    const invitedSet = new Set(activeInvites.map((i) => i.toUid));
    return friends.filter((f) => !memberSet.has(f.uid) && !invitedSet.has(f.uid));
  }, [friends, members, activeInvites]);

  // Keep selectedPlayers valid when switching game, members change, or live in-room presence updates
  useEffect(() => {
    if (!showGamePicker || !detail?.members.length) return;
    const gameMeta = GROUP_GAMES.find((g) => g.id === selectedGameType) || GROUP_GAMES[0];
    const maxP = Math.max(...gameMeta.playerCounts);
    const validIds = detail.members
      .filter((m) => m.uid === currentUser.uid || onlineUids.includes(m.uid))
      .map((m) => m.uid);
    setSelectedPlayers((prev) => {
      const filtered = prev.filter((id) => validIds.includes(id)).slice(0, maxP);
      if (filtered.length >= 2) return filtered;
      const ordered = [currentUser.uid, ...validIds.filter((id) => id !== currentUser.uid)].filter((id) =>
        validIds.includes(id)
      );
      return ordered.slice(0, Math.min(maxP, ordered.length));
    });
  }, [showGamePicker, selectedGameType, detail?.members, onlineUids, currentUser.uid]);

  useEffect(() => {
    const ag = detail?.activeGameRoom;
    if (!ag || ag.status !== 'waiting') return;
    if (lastAnnouncedGameRoomIdRef.current === ag.id) return;
    const gs = (ag.gameState || {}) as Record<string, unknown>;
    const invited = Array.isArray(gs._invitedUids) ? (gs._invitedUids as string[]) : [];
    if (ag.hostUid !== currentUser.uid && invited.includes(currentUser.uid) && !ag.playerUids.includes(currentUser.uid)) {
      lastAnnouncedGameRoomIdRef.current = ag.id;
      soundFX.playPlace();
    }
  }, [detail?.activeGameRoom, currentUser.uid]);

  if (!groupId || typeof document === 'undefined') return null;

  const handleInviteFriend = async (targetUid: string) => {
    if (invitingUid) return;
    setInvitingUid(targetUid);
    setErr('');
    try {
      const res = await inviteToGroupRoom(groupId, targetUid);
      setDetail(res);
      setShowInviteModal(false);
      triggerHaptic('success');
      setStatusMsg('निमन्त्रणा पठाइयो — साथीले स्वीकार गरेपछि सिधै सामेल हुनुहुनेछ।');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'निमन्त्रणा पठाउन सकिएन।');
    } finally {
      setInvitingUid(null);
    }
  };

  const handleSendChat = async (textVal: string, kind: 'text' | 'quick' = 'text') => {
    const clean = textVal.trim();
    if (!clean || sendingChat) return;
    setSendingChat(true);
    try {
      if (!isWebCryptoSupported() || !detail?.room) {
        throw new Error('यो उपकरणमा Group Chat को सुरक्षित E2EE उपलब्ध छैन।');
      }
      const kv = Number(detail.room.keyVersion || 1);
      let payloadText: string;
      try {
        const aesKey = await ensureGroupEpochAesKey({
          groupId,
          myUid: currentUser.uid,
          keyVersion: kv,
          members: detail.members || [],
          existingGroupKeys: detail.groupKeys,
          onUploadKeys: (payload) => uploadGroupRoomKeys(groupId, payload),
        });
        if (!aesKey) throw new Error('Group का सबै सदस्यका लागि सुरक्षित साँचो तयार हुन सकेन।');
        payloadText = await encryptGroupMessage({
          groupId,
          myUid: currentUser.uid,
          keyVersion: kv,
          aesKey,
          plaintext: clean,
        });
      } catch (error) {
        void refreshDetail(true);
        throw error;
      }
      const encrypted = true;
      const res = await sendSocialGroupChat(groupId, payloadText, kind, encrypted);
      if (kind === 'text') setChatText('');
      if (encrypted) {
        setDecryptedMsgs((prev) => ({ ...prev, [res.message.id]: clean }));
      }
      setDetail((prev) => {
        if (!prev) return prev;
        if (prev.messages.some((m) => m.id === res.message.id)) return prev;
        return { ...prev, messages: [...prev.messages, res.message] };
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'सन्देश पठाउन सकिएन।');
    } finally {
      setSendingChat(false);
    }
  };

  const handleStartGame = async () => {
    if (startingGame || !detail) return;
    const gameMeta = GROUP_GAMES.find((g) => g.id === selectedGameType) || GROUP_GAMES[0];
    const offlineSelected = selectedPlayers.filter((uid) => uid !== currentUser.uid && !onlineUids.includes(uid));
    if (offlineSelected.length > 0) {
      const names = offlineSelected.map((uid) => detail.members.find((m) => m.uid === uid)?.displayName || 'साथी');
      setErr(`${names.join(', ')} अहिले Group Room भित्र अनलाइन हुनुहुन्न।`);
      return;
    }
    if (selectedPlayers.length < 2 || !gameMeta.playerCounts.includes(selectedPlayers.length)) {
      setErr(`${gameMeta.titleNe} को लागि ${gameMeta.playersLabel} (कम्तीमा २) छान्नुहोस्।`);
      return;
    }
    setStartingGame(true);
    setErr('');
    try {
      const initialState = buildRoomInitialState(selectedGameType, selectedPlayers.length);
      const res = await startSocialGroupGame(groupId, {
        gameType: selectedGameType,
        playerUids: selectedPlayers,
        gameState: initialState,
      });
      setShowGamePicker(false);
      setDetail(res.group);
      triggerHaptic('success');
      setStatusMsg('खेल निमन्त्रणा पठाइयो — साथीहरूको स्वीकृतिको प्रतीक्षा गर्नुहोस्।');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'खेल निमन्त्रणा पठाउन सकिएन।');
    } finally {
      setStartingGame(false);
    }
  };

  const handleRespondGameCall = async (accept: boolean) => {
    if (gameActionBusy) return;
    setGameActionBusy(true);
    setErr('');
    try {
      const res = await respondGroupGame(groupId, accept);
      setDetail(res.group);
      triggerHaptic(accept ? 'success' : 'light');
      if (res.autoStarted && res.room?.id && Array.isArray(res.room.playerUids) && res.room.playerUids.includes(currentUser.uid)) {
        lastAutoOpenedGameIdRef.current = res.room.id;
        onOpenGameRoom(res.room);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'प्रतिक्रिया पठाउन सकिएन।');
    } finally {
      setGameActionBusy(false);
    }
  };

  const handleBeginWaitingGame = async () => {
    const ag = detail?.activeGameRoom;
    if (!ag || gameActionBusy) return;
    const gameMeta = GROUP_GAMES.find((g) => g.id === ag.gameType);
    if (!gameMeta || ag.players.length < 2 || !gameMeta.playerCounts.includes(ag.players.length)) {
      setErr(`${gameMeta?.titleNe || ag.gameType} सुरु गर्न ${gameMeta?.playersLabel || 'मान्य खेलाडी'} तयार हुनुपर्छ।`);
      return;
    }
    setGameActionBusy(true);
    setErr('');
    try {
      const freshBoardState = buildRoomInitialState(ag.gameType, ag.players.length);
      const res = await beginGroupGame(groupId, freshBoardState);
      lastAutoOpenedGameIdRef.current = res.room.id;
      setDetail(res.group);
      triggerHaptic('success');
      onOpenGameRoom(res.room);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'खेल सुरु गर्न सकिएन।');
    } finally {
      setGameActionBusy(false);
    }
  };

  const handleCancelOrDismissGame = async () => {
    if (gameActionBusy) return;
    setGameActionBusy(true);
    setErr('');
    try {
      const res = await leaveGroupGame(groupId, 'dismiss');
      setDetail(res.group);
    } catch {
      try {
        const res = await clearSocialGroupGame(groupId);
        setDetail(res.group);
      } catch (err2) {
        setErr(err2 instanceof Error ? err2.message : 'खेल बन्द गर्न सकिएन।');
      }
    } finally {
      setGameActionBusy(false);
    }
  };

  const selectedGameMeta = GROUP_GAMES.find((g) => g.id === selectedGameType) || GROUP_GAMES[0];
  const activeGameRoom = detail?.activeGameRoom || null;
  const activeGameMeta = activeGameRoom
    ? GROUP_GAMES.find((g) => g.id === activeGameRoom.gameType)
    : null;
  const activeGameGs = (activeGameRoom?.gameState || {}) as Record<string, unknown>;
  const activeInvitedUids = Array.isArray(activeGameGs._invitedUids) ? (activeGameGs._invitedUids as string[]) : [];
  const activeDeclinedUids = Array.isArray(activeGameGs._declinedUids) ? (activeGameGs._declinedUids as string[]) : [];
  const activeForfeitedUids = Array.isArray(activeGameGs._forfeitedUids) ? (activeGameGs._forfeitedUids as string[]) : [];
  const amPlayerInActiveGame = Boolean(
    activeGameRoom?.playerUids.includes(currentUser.uid) && !activeForfeitedUids.includes(currentUser.uid)
  );
  const canHostBeginWaitingGame = Boolean(
    isHost &&
      activeGameRoom?.status === 'waiting' &&
      activeGameRoom.players.length >= 2 &&
      activeGameMeta?.playerCounts.includes(activeGameRoom.players.length)
  );

  const groupRoomKey = 'group:' + groupId;
  const roomWallpaperOverrideId = roomWallpapers[groupRoomKey] || '';
  const activeGroupWallpaper =
    (roomWallpaperOverrideId && wallpapers.find((w) => w.id === roomWallpaperOverrideId)) ||
    selectedWallpaper ||
    null;

  return createPortal(
    <div className="fixed inset-0 z-[10600] flex flex-col bg-[#0A1420] text-white">
      {/* Hidden audio sinks for remote active speakers */}
      {Object.entries(remoteStreams).map(([uid, stream]) => (
        <RemoteAudioPlayer
          key={uid}
          stream={stream}
          onPlaybackBlocked={() => setGroupAudioNeedsTap(true)}
          onPlaybackStarted={() => setGroupAudioNeedsTap(false)}
        />
      ))}
      {groupAudioNeedsTap && Object.keys(remoteStreams).length > 0 && (
        <button
          type="button"
          onClick={() => {
            const nodes = Array.from(document.querySelectorAll<HTMLAudioElement>('audio[data-group-remote-audio="1"]'));
            void Promise.all(nodes.map((el) => el.play()))
              .then(() => setGroupAudioNeedsTap(false))
              .catch(() => {});
          }}
          className="fixed bottom-20 left-1/2 z-[10700] -translate-x-1/2 rounded-full bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-xl"
        >
          समूह आवाज सुन्न यहाँ थिच्नुहोस्
        </button>
      )}

      {/* Top Header */}
      <header className="chautari-topbar flex shrink-0 items-center justify-between gap-2 px-3 py-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 text-slate-200 hover:bg-white/10"
            aria-label="बन्द गर्नुहोस्"
            title="बाहिर फर्कनुहोस् (Group मा कायम रहनुहुन्छ)"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-white sm:text-base">
              {detail?.room.name || 'Group Room'}
            </h2>
            <p className="flex items-center gap-1.5 text-[11px] text-emerald-200/80">
              <span>
                {members.length} सदस्य · {activeInvites.length > 0 ? `${activeInvites.length} निमन्त्रणा` : 'लाइभ चौतारी'}
              </span>
              {isWebCryptoSupported() && (
                <span
                  className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-300"
                  title={`Group End-to-End Encrypted (Key v${detail?.room.keyVersion || 1})`}
                >
                  <Lock className="h-2.5 w-2.5" /> E2EE
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isHost && appFeatures?.gamesEnabled !== false && !activeGameRoom && (
            <button
              type="button"
              onClick={() => {
                if (members.length < 2) {
                  setErr('खेल खेल्न कम्तीमा १ साथीलाई रुममा बोलाउनुहोस्।');
                  return;
                }
                setShowGamePicker(true);
              }}
              className="flex h-10 items-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/15 px-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
              title="खेलमा निमन्त्रणा पठाउनुहोस्"
            >
              <Gamepad2 className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">खेल</span>
            </button>
          )}
          <button
            type="button"
            disabled={micBusy}
            onClick={() => void toggleMyMic()}
            className={`flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition ${
              myMicOn
                ? localSpeaking
                  ? 'bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-400/40 ring-2 ring-emerald-200/70'
                  : 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/30'
                : 'border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {myMicOn ? <Mic className={`h-4 w-4 ${localSpeaking ? 'animate-bounce' : ''}`} /> : <MicOff className="h-4 w-4" />}
            <span>{myMicOn ? (localSpeaking ? 'बोल्दैछु' : 'माइक ON') : 'माइक OFF'}</span>
          </button>
          {myMicOn && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setVadGateEnabled((v) => !v);
              }}
              title={vadGateEnabled ? 'VAD Auto-Mute सक्रिय छ (नबोल्दा हल्ला रोकिन्छ)' : 'VAD Auto-Mute बन्द छ (सधैँ खुला)'}
              className={`flex h-10 items-center gap-1 rounded-xl border px-2 text-[10px] font-bold transition ${
                vadGateEnabled
                  ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-slate-300'
              }`}
            >
              <span>VAD</span>
              <span>{vadGateEnabled ? 'ON' : 'OFF'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowMusicBar((v) => !v)}
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              showMusicBar ? 'bg-orange-600/80 text-white' : 'bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
            aria-label="संगीत खोल्नुहोस्"
            title="संगीत"
          >
            <Music2 className="h-4 w-4" />
          </button>

          <div ref={groupMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowGroupMenu((v) => !v)}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-slate-200 hover:bg-white/10"
              aria-label="Group विकल्प"
              aria-expanded={showGroupMenu}
            >
              <MoreVertical className="h-5 w-5" />
            </button>
            {showGroupMenu &&
              createPortal(
                <div
                  ref={groupMenuPortalRef}
                  className="fixed right-3 top-[4.25rem] z-[10750] w-60 rounded-2xl border border-white/15 bg-[#1B2532] p-1.5 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      setShowMusicBar((v) => !v);
                    }}
                    className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-orange-200 hover:bg-orange-500/15"
                  >
                    <Music2 className="h-4 w-4" />
                    {showMusicBar ? 'संगीत बन्द गर्नुहोस्' : 'संगीत बजाउनुहोस्'}
                  </button>

                  {isHost && (
                    <button
                      type="button"
                      disabled={appFeatures?.gamesEnabled === false}
                      onClick={() => {
                        setShowGroupMenu(false);
                        if (detail?.activeGameRoom) {
                          setErr('यो Group मा पहिले नै खेल निमन्त्रणा वा चालु खेल छ।');
                          return;
                        }
                        if (members.length < 2) {
                          setErr('खेल खेल्न कम्तीमा १ साथीलाई रुममा बोलाउनुहोस्।');
                          return;
                        }
                        setShowGamePicker(true);
                      }}
                      className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-emerald-200 hover:bg-emerald-500/15 disabled:opacity-50"
                    >
                      <Gamepad2 className="h-4 w-4" />
                      खेल छान्नुहोस्
                    </button>
                  )}

                  {wallpapers.length > 0 && onSelectRoomWallpaper && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowGroupMenu(false);
                        setShowWallpaperPicker(true);
                      }}
                      className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-cyan-200 hover:bg-cyan-500/15"
                    >
                      <ImageIcon className="h-4 w-4" />
                      Wallpaper छान्नुहोस्
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      setShowInviteModal(true);
                    }}
                    className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-200 hover:bg-white/10"
                  >
                    <Users className="h-4 w-4" />
                    {isHost ? 'साथी थप्नुहोस् / हटाउनुहोस्' : 'सदस्य सूची हेर्नुहोस्'}
                  </button>

                  {isHost && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowGroupMenu(false);
                        setConfirmAction('clear_chat');
                      }}
                      className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-amber-200 hover:bg-amber-500/15"
                    >
                      <Trash2 className="h-4 w-4" />
                      च्याट मेटाउनुहोस्
                    </button>
                  )}

                  <div className="my-1 border-t border-white/10" />

                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      setConfirmAction('leave');
                    }}
                    className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-rose-200 hover:bg-rose-500/15"
                  >
                    <LogOut className="h-4 w-4" />
                    Group छोड्नुहोस्
                  </button>

                  {isHost && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowGroupMenu(false);
                        setConfirmAction('delete');
                      }}
                      className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-rose-300 hover:bg-rose-600/25"
                    >
                      <Trash2 className="h-4 w-4" />
                      रुम मेटाउनुहोस्
                    </button>
                  )}
                </div>,
                document.body
              )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {loading && !detail ? (
          <div className="flex flex-1 items-center justify-center text-xs text-slate-400">
            Group Room लोड हुँदैछ…
          </div>
        ) : (
          <>
            {(err || statusMsg) && (
              <div className="shrink-0 space-y-1 px-3 pt-2">
                {err && (
                  <div className="rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                    {err}
                  </div>
                )}
                {statusMsg && (
                  <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
                    {statusMsg}
                  </div>
                )}
              </div>
            )}

            {/* Unlimited Scrollable Member Strip */}
            <div className="shrink-0 border-b border-white/10 bg-[#0E1928] px-3 py-2.5">
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                {members.map((m) => {
                  const inRoomNow = m.uid === currentUser.uid || onlineUids.includes(m.uid);
                  const isSpeaking =
                    m.micOn &&
                    (m.uid === currentUser.uid ? localSpeaking : Boolean(remoteSpeakingUids[m.uid]));
                  return (
                  <div
                    key={m.uid}
                    className={`flex w-[158px] shrink-0 items-center justify-between gap-2 rounded-2xl border px-2.5 py-2 transition-all ${
                      isSpeaking
                        ? 'border-emerald-400 bg-emerald-500/20 shadow-md shadow-emerald-500/20'
                        : m.micOn
                          ? 'border-emerald-400/40 bg-emerald-500/10'
                          : inRoomNow
                            ? 'border-cyan-400/25 bg-[#142235]'
                            : 'border-white/10 bg-[#101B29] opacity-75'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="relative shrink-0">
                        <div
                          className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-white transition-all ${
                            isSpeaking ? 'ring-2 ring-emerald-300 ring-offset-2 ring-offset-[#0E1928]' : ''
                          }`}
                          style={{ backgroundColor: m.avatarColor || '#059669' }}
                        >
                          {m.displayName.slice(0, 1).toUpperCase()}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#142235] ${
                            isSpeaking ? 'bg-emerald-300 animate-ping' : inRoomNow ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-xs font-bold text-white">
                            {m.uid === currentUser.uid ? 'तपाईं' : m.displayName}
                          </span>
                          {m.role === 'host' && <Crown className="h-3 w-3 shrink-0 text-amber-300" />}
                        </div>
                        <div className="flex items-center gap-1 text-[10px] text-slate-400">
                          {isSpeaking ? (
                            <span className="font-semibold text-emerald-200">बोल्दै हुनुहुन्छ</span>
                          ) : m.micOn ? (
                            <span className="text-emerald-300/75">माइक अन · मौन</span>
                          ) : inRoomNow ? (
                            <span className="text-cyan-200/85">रुम भित्र</span>
                          ) : (
                            <span>बाहिर</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {isHost && m.uid !== currentUser.uid && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await kickGroupMember(groupId, m.uid);
                            setDetail(res);
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : 'हटाउन सकिएन।');
                          }
                        }}
                        className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/20"
                        title="सदस्य हटाउनुहोस्"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  );
                })}

                {activeInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex w-[158px] shrink-0 items-center justify-between gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-amber-100">
                        {inv.toDisplayName || inv.toUsername || 'साथी'}
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-amber-300">
                        <Clock className="h-3 w-3" /> निमन्त्रित
                      </div>
                    </div>
                    {isHost && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await cancelGroupInvite(groupId, inv.id);
                            setDetail(res);
                          } catch {}
                        }}
                        className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-bold text-slate-200 hover:bg-rose-500/25"
                      >
                        रद्द
                      </button>
                    )}
                  </div>
                ))}

                {isHost && (
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="flex h-[50px] shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-dashed border-cyan-400/40 bg-cyan-500/5 px-3.5 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/15"
                  >
                    <UserPlus className="h-4 w-4" /> साथी थप्नुहोस्
                  </button>
                )}
              </div>
            </div>

            {/* Synchronized Group Music Bar */}
            <div className={showMusicBar ? 'shrink-0 px-3 pt-2' : 'h-0 overflow-hidden opacity-0 pointer-events-none'}>
              <Suspense fallback={null}>
                <PrivateRoomMusic
                  key={groupId}
                  chatId={groupId}
                  currentUserUid={currentUser.uid}
                  wsPath={'/ws/group/' + encodeURIComponent(groupId)}
                />
              </Suspense>
            </div>

            {/* Active / Waiting Group Game Banner */}
            {activeGameRoom && (
              <div className="shrink-0 border-b border-white/10 bg-[#0B1522] px-3 py-2">
                {activeGameRoom.status === 'waiting' ? (
                  <div className="space-y-2.5 rounded-2xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-emerald-600/10 to-cyan-600/15 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-bold text-amber-100">
                          <Gamepad2 className="h-4 w-4 shrink-0 text-amber-300" />
                          <span>{activeGameMeta?.titleNe || activeGameRoom.gameType} — खेल निमन्त्रणा</span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-300">
                          तयार: <b className="text-emerald-300">{activeGameRoom.players.length}/{activeGameRoom.maxPlayers}</b> ({activeGameMeta?.playersLabel})
                          {Number(activeGameGs._waitingExpiresAt || 0) > nowTick && (
                            <span className="ml-1.5 text-amber-300">
                              · {Math.max(1, Math.ceil((Number(activeGameGs._waitingExpiresAt) - nowTick) / 1000))}s बाँकी
                            </span>
                          )}
                        </p>
                      </div>
                      {isHost && (
                        <button
                          type="button"
                          disabled={gameActionBusy}
                          onClick={() => void handleCancelOrDismissGame()}
                          className="shrink-0 rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                        >
                          रद्द
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {members.map((m) => {
                        const joined = activeGameRoom.playerUids.includes(m.uid);
                        const declined = activeDeclinedUids.includes(m.uid);
                        const invited = activeInvitedUids.includes(m.uid);
                        if (!joined && !invited && !declined) return null;
                        return (
                          <span
                            key={m.uid}
                            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-[10px] font-semibold ${
                              joined
                                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-100'
                                : declined
                                  ? 'border-white/10 bg-white/5 text-slate-400'
                                  : 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                            }`}
                          >
                            <span>{m.uid === currentUser.uid ? 'तपाईं' : m.displayName}</span>
                            <span className="opacity-85">
                              {joined ? '· तयार ✓' : declined ? '· दर्शक' : '· प्रतीक्षामा'}
                            </span>
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!amPlayerInActiveGame && activeInvitedUids.includes(currentUser.uid) && (
                        <>
                          <button
                            type="button"
                            disabled={gameActionBusy}
                            onClick={() => void handleRespondGameCall(true)}
                            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>खेल्छु (सिट पक्का)</span>
                          </button>
                          {!activeDeclinedUids.includes(currentUser.uid) && (
                            <button
                              type="button"
                              disabled={gameActionBusy}
                              onClick={() => void handleRespondGameCall(false)}
                              className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15 disabled:opacity-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>खेल्दिनँ</span>
                            </button>
                          )}
                        </>
                      )}

                      {!amPlayerInActiveGame && !activeInvitedUids.includes(currentUser.uid) && (
                        <span className="rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] text-slate-300">
                          निमन्त्रित खेलाडीहरू तयार हुनासाथ खेल सुरु हुन्छ
                        </span>
                      )}

                      {amPlayerInActiveGame && (
                        <>
                          <span className="rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200">
                            ✓ तपाईंको सिट पक्का छ
                          </span>
                          <button
                            type="button"
                            disabled={gameActionBusy}
                            onClick={() => void handleRespondGameCall(false)}
                            className="rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            निस्कनुहोस्
                          </button>
                        </>
                      )}

                      {isHost && (
                        <button
                          type="button"
                          disabled={!canHostBeginWaitingGame || gameActionBusy}
                          onClick={() => void handleBeginWaitingGame()}
                          className="ml-auto flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-lg hover:bg-emerald-400 disabled:opacity-45"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>खेल सुरु गर्नुहोस् ({activeGameRoom.players.length}/{activeGameRoom.maxPlayers})</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-400/35 bg-gradient-to-r from-emerald-600/20 to-cyan-600/15 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-100">
                        <Gamepad2 className="h-4 w-4 text-emerald-300" />
                        <span>{activeGameMeta?.titleNe || activeGameRoom.gameType} चलिरहेको छ</span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-300">
                        खेलाडी:{' '}
                        {activeGameRoom.players
                          .map((p) =>
                            activeForfeitedUids.includes(p.uid) ? `${p.displayName} (छोड्नुभयो)` : p.displayName
                          )
                          .join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {amPlayerInActiveGame ? (
                        <button
                          type="button"
                          onClick={() => onOpenGameRoom(activeGameRoom)}
                          className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>खेल्नुहोस्</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenGameRoom(activeGameRoom)}
                          className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/15"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>हेर्नुहोस् (दर्शक · म्युट)</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Chat Feed with Per-Group Wallpaper */}
            <div
              className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3"
              style={
                activeGroupWallpaper
                  ? {
                      background: sanitizeWallpaperImageUrl(activeGroupWallpaper.imageUrl)
                        ? `linear-gradient(180deg, rgba(10,16,24,0.45), rgba(10,16,24,0.75)), url(${sanitizeWallpaperImageUrl(activeGroupWallpaper.imageUrl)}) center/cover no-repeat`
                        : sanitizeWallpaperCss(activeGroupWallpaper.bgCss),
                    }
                  : undefined
              }
            >
              {detail?.messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-300/80">
                  <Users className="mb-2 h-7 w-7 text-slate-400" />
                  Group भित्र गफगाफ सुरु गर्नुहोस् वा माइक ON गरी Live बोल्नुहोस्।
                </div>
              ) : (
                detail?.messages.map((m) => {
                  const isMe = m.senderUid === currentUser.uid;
                  const displayText = m.text.startsWith('e2ee_grp_v1:')
                    ? (decryptedMsgs[m.id] ?? '🔓 सन्देश खुल्दैछ…')
                    : m.text;
                  return (
                    <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[82%] rounded-2xl px-3 py-2 shadow-sm ${
                          isMe ? 'bg-[#0B5D4E] text-white' : 'border border-white/[0.06] bg-[#172536] text-slate-100'
                        }`}
                        style={
                          activeGroupWallpaper
                            ? {
                                backgroundColor: isMe
                                  ? activeGroupWallpaper.bubbleMe
                                  : activeGroupWallpaper.bubblePeer,
                              }
                            : undefined
                        }
                      >
                        {!isMe && (
                          <div className="mb-0.5 text-[10px] font-bold text-cyan-300">{m.senderName}</div>
                        )}
                        <p className="break-words text-xs leading-relaxed">{displayText}</p>
                        <div className="mt-0.5 text-right text-[9px] text-white/65">
                          {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Replies & Message Composer */}
            <div className="shrink-0 border-t border-white/10 bg-[#0D1724] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
              <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
                {QUICK_REPLIES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sendingChat}
                    onClick={() => void handleSendChat(q, 'quick')}
                    className="shrink-0 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendChat(chatText, 'text');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  maxLength={400}
                  placeholder="Group मा सन्देश लेख्नुहोस्…"
                  className="min-w-0 flex-1 rounded-2xl border border-white/15 bg-[#142030] px-3.5 py-2.5 text-xs text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  disabled={!chatText.trim() || sendingChat}
                  className="chautari-btn-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl disabled:opacity-40"
                  aria-label="पठाउनुहोस्"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          </>
        )}
      </div>

      {/* Member Management & Invite Friends Modal */}
      {showInviteModal && (
        <div
          className="fixed inset-0 z-[10700] flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setShowInviteModal(false);
          }}
        >
          <div className="animate-sheet-up flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#121D2B] sm:rounded-3xl">
            <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {isHost ? 'सदस्य र साथी व्यवस्थापन' : 'Group सदस्यहरू'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {members.length} सदस्य · जतिजना साथी पनि थप्न मिल्छ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5">
              {/* Current Members & Kick */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300/80">
                  हालका सदस्य ({members.length})
                </div>
                {members.map((m) => (
                  <div
                    key={m.uid}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#172536] px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: m.avatarColor || '#059669' }}
                      >
                        {m.displayName.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-white">
                            {m.uid === currentUser.uid ? 'तपाईं' : m.displayName}
                          </span>
                          {m.role === 'host' && <Crown className="h-3 w-3 shrink-0 text-amber-300" />}
                        </div>
                        <div className="text-[10px] text-slate-400">@{m.username}</div>
                      </div>
                    </div>
                    {isHost && m.uid !== currentUser.uid && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await kickGroupMember(groupId, m.uid);
                            setDetail(res);
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : 'हटाउन सकिएन।');
                          }
                        }}
                        className="flex items-center gap-1 rounded-xl bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/35"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                        हटाउनुहोस्
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Pending Invites */}
              {activeInvites.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300/80">
                    प्रतीक्षारत निमन्त्रणा
                  </div>
                  {activeInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-amber-100">
                          {inv.toDisplayName || inv.toUsername || 'साथी'}
                        </div>
                        <div className="text-[10px] text-amber-300">स्वीकृतिको प्रतीक्षामा</div>
                      </div>
                      {isHost && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await cancelGroupInvite(groupId, inv.id);
                              setDetail(res);
                            } catch {}
                          }}
                          className="rounded-xl bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-rose-500/25"
                        >
                          रद्द
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Add / Invite Friend */}
              {isHost && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300/80">
                    नयाँ साथी बोलाउनुहोस्
                  </div>
                  {availableFriends.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">
                      बोलाउन मिल्ने थप साथी उपलब्ध छैनन्।
                    </p>
                  ) : (
                    availableFriends.map((f) => {
                      const online = isUserOnline(f, nowTick);
                      return (
                        <div
                          key={f.uid}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#172536] px-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                              style={{ backgroundColor: f.avatarColor || '#059669' }}
                            >
                              {f.displayName.slice(0, 1).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-white">{f.displayName}</div>
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                                <span>@{f.username}</span>
                                {online && <span className="text-emerald-300">· Online</span>}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={invitingUid === f.uid}
                            onClick={() => void handleInviteFriend(f.uid)}
                            className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            {invitingUid === f.uid ? 'पठाउँदै…' : 'बोलाउनुहोस्'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Group Game Picker Sheet (Opened via Menu) */}
      {showGamePicker && isHost && (
        <div
          className="fixed inset-0 z-[10700] flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setShowGamePicker(false);
          }}
        >
          <div className="animate-sheet-up flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#121D2B] pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-3xl sm:pb-4">
            <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <Gamepad2 className="h-4.5 w-4.5 text-emerald-300" />
                <h3 className="text-sm font-bold text-white">समूह खेल छान्नुहोस्</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGamePicker(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <div className="grid grid-cols-2 gap-2">
                {GROUP_GAMES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelectedGameType(g.id)}
                    className={`rounded-xl border p-2.5 text-left text-xs font-bold transition ${
                      selectedGameType === g.id
                        ? 'border-emerald-400 bg-emerald-600/30 text-white'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <div>{g.titleNe}</div>
                    <div className="mt-0.5 text-[10px] font-normal text-slate-400">{g.playersLabel}</div>
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 rounded-2xl border border-white/10 bg-[#0E1824] p-3">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>खेलाडी ({selectedPlayers.length} छानियो):</span>
                  <span className="text-cyan-300">
                    दर्शक: {Math.max(0, members.length - selectedPlayers.length)} जना
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {members.map((m) => {
                    const checked = selectedPlayers.includes(m.uid);
                    const inRoomNow = m.uid === currentUser.uid || onlineUids.includes(m.uid);
                    return (
                      <button
                        key={m.uid}
                        type="button"
                        disabled={!inRoomNow}
                        onClick={() => {
                          if (!inRoomNow) return;
                          const maxP = Math.max(...selectedGameMeta.playerCounts);
                          setSelectedPlayers((prev) => {
                            if (prev.includes(m.uid)) return prev.filter((x) => x !== m.uid);
                            if (prev.length >= maxP) return prev;
                            return [...prev, m.uid];
                          });
                        }}
                        className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold ${
                          !inRoomNow
                            ? 'cursor-not-allowed border-white/5 bg-white/[0.03] text-slate-500 opacity-60'
                            : checked
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                              : 'border-white/10 bg-white/5 text-slate-300'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3 text-emerald-300" />}
                        <span className={`h-2 w-2 rounded-full ${inRoomNow ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                        <span>{m.uid === currentUser.uid ? 'तपाईं' : m.displayName}</span>
                        {!inRoomNow && <span className="text-[10px]">(बाहिर)</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={
                  startingGame ||
                  selectedPlayers.length < 2 ||
                  !selectedGameMeta.playerCounts.includes(selectedPlayers.length) ||
                  selectedPlayers.some((uid) => uid !== currentUser.uid && !onlineUids.includes(uid))
                }
                onClick={() => void handleStartGame()}
                className="chautari-btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3 text-xs font-bold disabled:opacity-50"
              >
                <Gamepad2 className="h-4 w-4" />
                {startingGame ? 'निमन्त्रणा पठाइँदैछ…' : `${selectedGameMeta.titleNe} मा बोलाउनुहोस्`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Per-Group Room Wallpaper Picker */}
      {onSelectRoomWallpaper && showWallpaperPicker && (
        <Suspense fallback={null}>
          <WallpaperPickerModal
            isOpen={showWallpaperPicker}
            onClose={() => setShowWallpaperPicker(false)}
            title="Group को Wallpaper छान्नुहोस्"
            wallpapers={wallpapers}
            activeWallpaperId={activeGroupWallpaper?.id || ''}
            hasCustomRoomOverride={Boolean(roomWallpaperOverrideId)}
            quota={wallpaperQuota}
            onSelect={(wpId) => onSelectRoomWallpaper(wpId, groupRoomKey)}
          />
        </Suspense>
      )}

      {/* Confirm Leave / Delete / Clear Chat Modal */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-[10700] flex items-center justify-center bg-black/75 p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && !actionBusy) setConfirmAction(null);
          }}
        >
          <div className="w-full max-w-sm space-y-3 rounded-2xl border border-white/15 bg-[#142030] p-5 text-center shadow-2xl">
            <h3 className="text-sm font-bold text-white">
              {confirmAction === 'delete'
                ? 'यो Group Room स्थायी रूपमा मेटाउने हो?'
                : confirmAction === 'clear_chat'
                  ? 'Group का सबै च्याट सन्देश मेटाउने हो?'
                  : 'यो Group Room बाट बाहिर निस्कने हो?'}
            </h3>
            <p className="text-xs text-slate-300">
              {confirmAction === 'delete'
                ? 'मेटाएपछि सबै सदस्यका लागि यो रुम बन्द हुनेछ।'
                : confirmAction === 'clear_chat'
                  ? 'मेटाएपछि यस Group भित्रका सबै पुराना सन्देश हट्नेछन्।'
                  : 'तपाईं निस्किएपछि सिट खाली हुनेछ र Host ले अर्को साथी बोलाउन पाउनुहुनेछ।'}
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setConfirmAction(null)}
                className="rounded-xl bg-white/10 py-2.5 text-xs font-semibold text-slate-200"
              >
                रद्द
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={async () => {
                  setActionBusy(true);
                  try {
                    if (confirmAction === 'delete') {
                      await deleteSocialGroupRoom(groupId);
                      setConfirmAction(null);
                      onClose();
                    } else if (confirmAction === 'clear_chat') {
                      await clearSocialGroupChat(groupId);
                      setDetail((prev) => (prev ? { ...prev, messages: [] } : prev));
                      setConfirmAction(null);
                      setStatusMsg('Group च्याट मेटाइयो।');
                    } else {
                      await leaveSocialGroupRoom(groupId);
                      setConfirmAction(null);
                      onClose();
                    }
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'कारबाही सफल भएन।');
                    setConfirmAction(null);
                  } finally {
                    setActionBusy(false);
                  }
                }}
                className="rounded-xl bg-rose-600 py-2.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {actionBusy
                  ? 'प्रक्रियामा…'
                  : confirmAction === 'delete' || confirmAction === 'clear_chat'
                    ? 'मेटाउनुहोस्'
                    : 'निस्कनुहोस्'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
