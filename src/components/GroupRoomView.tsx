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
  Pause,
  Play,
  Reply,
  Send,
  Shield,
  SmilePlus,
  Square,
  Trash2,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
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
  fetchGroupEncryptedMediaBytes,
  getGroupRoomDetail,
  getGroupWeeklyLeaderboard,
  GroupRoomDetailResponse,
  inviteToGroupRoom,
  isUserOnline,
  kickGroupMember,
  leaveGroupGame,
  leaveSocialGroupRoom,
  reactGroupMessage,
  respondGroupGame,
  sendSocialGroupChat,
  setGroupMemberCohost,
  setSocialGroupMic,
  startSocialGroupGame,
  uploadGroupEncryptedMedia,
  uploadGroupRoomKeys,
} from '../lib/cloudflareService';
import {
  decryptGroupMediaBytes,
  decryptGroupMessage,
  encryptGroupMediaBytes,
  encryptGroupMessage,
  ensureGroupEpochAesKey,
  ensureMyE2eeIdentity,
  isWebCryptoSupported,
  sanitizeGroupMediaMime,
} from '../lib/e2ee';
import { triggerHaptic } from '../lib/haptics';
import { soundFX } from '../lib/sound';
import {
  GROUP_VOICE_BITRATE_BPS,
  GroupRemoteSpeechMonitor,
  LocalMicVadController,
  attachNormalizedRemoteAudio,
  createLocalMicVadController,
  fetchCachedIceServers,
  getNetworkQualityDisplayNe,
  useNetworkOnlineStatus,
  useRtcNetworkQuality,
} from '../lib/webrtcAudio';
import {
  ManagedPeerEntry,
  adaptMeshAudioBitrate,
  buildPeerConnectionConfig,
  closeManagedPeerEntry,
  createManagedPeerEntry,
  handleManagedRtcSignal,
  syncManagedAudioTrack,
  triggerManagedIceRestart,
} from '../lib/rtcMesh';
import {
  CloudflareSfuSession,
  isRealtimeSfuAvailable,
  sanitizeSfuTracksPayload,
} from '../lib/cloudflareSfu';
import {
  AppFeatures,
  GAMES_CATALOG,
  GameRoom,
  GameType,
  GroupLeaderboardEntry,
  GroupRoomMsg,
  GroupRoomReaction,
  UserProfile,
  WallpaperPreset,
  WallpaperQuota,
} from '../types/game';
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

const GROUP_GAMES = GAMES_CATALOG.filter((g) => g.playerCounts.some((c) => c >= 2));
const GROUP_REACTIONS = ['❤️', '🔥', '😂', '👍', '🙏'] as const;

interface RichGroupMediaMeta {
  kind: 'image' | 'voice';
  mediaId: string;
  kv: number;
  iv: string;
  mime: string;
  durationSec?: number;
}

interface RichGroupReplyMeta {
  id: string;
  senderName: string;
  snippet: string;
}

interface RichGroupPayload {
  _gmsg: 1;
  text?: string;
  replyTo?: RichGroupReplyMeta;
  media?: RichGroupMediaMeta;
}

function parseRichGroupText(rawPlain: string): {
  isRich: boolean;
  text: string;
  replyTo?: RichGroupReplyMeta;
  media?: RichGroupMediaMeta;
} {
  if (!rawPlain || rawPlain[0] !== '{') return { isRich: false, text: rawPlain };
  try {
    const parsed = JSON.parse(rawPlain) as Partial<RichGroupPayload>;
    if (parsed && parsed._gmsg === 1) {
      return {
        isRich: true,
        text: typeof parsed.text === 'string' ? parsed.text : '',
        replyTo:
          parsed.replyTo && typeof parsed.replyTo.id === 'string'
            ? {
                id: parsed.replyTo.id,
                senderName: String(parsed.replyTo.senderName || 'सदस्य'),
                snippet: String(parsed.replyTo.snippet || '').slice(0, 90),
              }
            : undefined,
        media:
          parsed.media &&
          (parsed.media.kind === 'image' || parsed.media.kind === 'voice') &&
          typeof parsed.media.mediaId === 'string'
            ? {
                kind: parsed.media.kind,
                mediaId: parsed.media.mediaId,
                kv: Number(parsed.media.kv || 1),
                iv: String(parsed.media.iv || ''),
                mime: sanitizeGroupMediaMime(String(parsed.media.mime || ''), parsed.media.kind),
                durationSec:
                  typeof parsed.media.durationSec === 'number'
                    ? Math.max(0, Math.round(parsed.media.durationSec))
                    : undefined,
              }
            : undefined,
      };
    }
  } catch {}
  return { isRich: false, text: rawPlain };
}

function formatVoiceDuration(sec?: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

async function compressGroupPhoto(file: File): Promise<{ bytes: Uint8Array; mime: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxSide = 1080;
        let w = img.naturalWidth || 720;
        let h = img.naturalHeight || 720;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objUrl);
          reject(new Error('फोटो प्रशोधन गर्न सकिएन।'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          async (blob) => {
            URL.revokeObjectURL(objUrl);
            if (!blob) {
              reject(new Error('फोटो तयार गर्न सकिएन।'));
              return;
            }
            const buf = await blob.arrayBuffer();
            resolve({ bytes: new Uint8Array(buf), mime: 'image/jpeg' });
          },
          'image/jpeg',
          0.82
        );
      } catch (e) {
        URL.revokeObjectURL(objUrl);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      reject(new Error('यो फोटो खोल्न सकिएन।'));
    };
    img.src = objUrl;
  });
}

const RemoteAudioPlayer: React.FC<{
  stream: MediaStream;
  onPlaybackBlocked?: () => void;
  onPlaybackStarted?: () => void;
}> = ({ stream, onPlaybackBlocked, onPlaybackStarted }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const detach = attachNormalizedRemoteAudio(el, stream, {
      onPlaybackStarted,
      onPlaybackBlocked,
    });
    return () => {
      detach();
    };
  }, [stream, onPlaybackBlocked, onPlaybackStarted]);
  return <audio ref={audioRef} autoPlay playsInline className="hidden" data-group-remote-audio="1" />;
};

const GroupVoiceNotePlayer: React.FC<{
  src: string;
  durationSec?: number;
  isMe: boolean;
}> = ({ src, durationSec, isMe }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState<number>(durationSec || 0);

  useEffect(() => {
    setPlaying(false);
    setCurrentSec(0);
    setTotalSec(durationSec || 0);
  }, [src, durationSec]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const progressPct = totalSec > 0 ? Math.min(100, Math.round((currentSec / totalSec) * 100)) : 0;

  return (
    <div
      className={`flex min-w-[190px] max-w-[250px] items-center gap-2.5 rounded-xl border px-2.5 py-2 ${
        isMe ? 'border-white/15 bg-black/20' : 'border-white/10 bg-[#0F1B29]'
      }`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        className="hidden"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotalSec(Math.round(d));
        }}
        onTimeUpdate={(e) => setCurrentSec(Math.floor(e.currentTarget.currentTime || 0))}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentSec(0);
        }}
      />
      <button
        type="button"
        onClick={togglePlay}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
          isMe
            ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
            : 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
        }`}
        aria-label={playing ? 'आवाज रोक्नुहोस्' : 'आवाज सुन्नुहोस्'}
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-[1px] fill-current" />}
      </button>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
          <div
            className={`h-full rounded-full transition-[width] duration-150 ${
              isMe ? 'bg-emerald-300' : 'bg-cyan-300'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] font-medium text-white/75 tabular-nums">
          <span>आवाज नोट</span>
          <span>{formatVoiceDuration(playing ? currentSec : totalSec)}</span>
        </div>
      </div>
    </div>
  );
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
  const [replyingTo, setReplyingTo] = useState<RichGroupReplyMeta | null>(null);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [mediaBlobUrls, setMediaBlobUrls] = useState<Record<string, string>>({});
  const mediaBlobUrlsRef = useRef<Record<string, string>>({});
  const [mediaLoadingIds, setMediaLoadingIds] = useState<Record<string, boolean>>({});
  const [mediaErrorIds, setMediaErrorIds] = useState<Record<string, boolean>>({});
  const attemptedMediaIdsRef = useRef<Set<string>>(new Set());
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [mediaUploading, setMediaUploading] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceRecSeconds, setVoiceRecSeconds] = useState(0);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceRecStreamRef = useRef<MediaStream | null>(null);
  const voiceRecTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceRecStartedAtRef = useRef<number>(0);

  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboardEntries, setLeaderboardEntries] = useState<GroupLeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [togglingRoleUid, setTogglingRoleUid] = useState<string | null>(null);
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
  const sfuSessionRef = useRef<CloudflareSfuSession | null>(null);
  const sfuEnabledRef = useRef(false);
  const sfuPeersRef = useRef<Set<string>>(new Set());
  const sfuFallbackTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const hasTurnRelayRef = useRef(true);
  const pcsRef = useRef<Map<string, ManagedPeerEntry>>(new Map());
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
        if (me) {
          // Never leave UI showing mic ON without an active local MediaStream (fixes phantom micOn after reload/crash)
          if (me.micOn && !localStreamRef.current) {
            setMyMicOn(false);
            void setSocialGroupMic(groupId, false).catch(() => {});
          } else {
            setMyMicOn(Boolean(me.micOn && localStreamRef.current));
          }
        }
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
    setReplyingTo(null);
    setActiveReactionMsgId(null);
    setPhotoPreviewUrl(null);
    setShowLeaderboard(false);
    setMyMicOn(false);
    setShowGroupMenu(false);
    setShowMusicBar(false);
    setShowGamePicker(false);
    setShowWallpaperPicker(false);
    attemptedMediaIdsRef.current.clear();
    Object.values(mediaBlobUrlsRef.current).forEach((u) => {
      try {
        URL.revokeObjectURL(u);
      } catch {}
    });
    mediaBlobUrlsRef.current = {};
    setMediaBlobUrls({});
    setMediaLoadingIds({});
    setMediaErrorIds({});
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

  const loadIceServers = useCallback(async (forceRefresh = false) => {
    const result = await fetchCachedIceServers(forceRefresh);
    hasTurnRelayRef.current = result.hasTurnRelay;
    for (const entry of pcsRef.current.values()) {
      try {
        entry.pc.setConfiguration(buildPeerConnectionConfig(result.iceServers));
      } catch {}
    }
    return result;
  }, []);

  // Load ICE servers & SFU availability cleanly
  useEffect(() => {
    if (!groupId) return;
    void loadIceServers();
    void isRealtimeSfuAvailable().then((ok) => {
      sfuEnabledRef.current = ok;
    });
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

  const loadMessageMedia = useCallback(
    async (msg: GroupRoomMsg, media: RichGroupMediaMeta) => {
      if (!groupId || mediaBlobUrlsRef.current[msg.id]) return;
      setMediaLoadingIds((prev) => ({ ...prev, [msg.id]: true }));
      setMediaErrorIds((prev) => {
        if (!prev[msg.id]) return prev;
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
      try {
        const cipherBytes = await fetchGroupEncryptedMediaBytes(groupId, media.mediaId);
        const blob = await decryptGroupMediaBytes({
          groupId,
          myUid: currentUser.uid,
          senderUid: msg.senderUid,
          keyVersion: media.kv,
          iv: media.iv,
          cipherBytes,
          mime: media.mime,
          kind: media.kind,
          groupKeys: detail?.groupKeys,
        });
        if (!blob) throw new Error('Decrypt failed');
        const url = URL.createObjectURL(blob);
        mediaBlobUrlsRef.current[msg.id] = url;
        setMediaBlobUrls((prev) => ({ ...prev, [msg.id]: url }));
      } catch {
        setMediaErrorIds((prev) => ({ ...prev, [msg.id]: true }));
      } finally {
        setMediaLoadingIds((prev) => {
          if (!prev[msg.id]) return prev;
          const next = { ...prev };
          delete next[msg.id];
          return next;
        });
      }
    },
    [groupId, currentUser.uid, detail?.groupKeys]
  );

  // Lazy-decrypt rich media attachments (images & voice notes) once message envelopes decrypt
  useEffect(() => {
    if (!groupId || !detail?.messages?.length) return;
    for (const m of detail.messages) {
      if (mediaBlobUrlsRef.current[m.id] || attemptedMediaIdsRef.current.has(m.id)) continue;
      const plain = m.text.startsWith('e2ee_grp_v1:') ? decryptedMsgs[m.id] : m.text;
      if (!plain) continue;
      const parsed = parseRichGroupText(plain);
      if (parsed.media) {
        attemptedMediaIdsRef.current.add(m.id);
        void loadMessageMedia(m, parsed.media);
      }
    }
  }, [groupId, detail?.messages, decryptedMsgs, loadMessageMedia]);

  const sendRtcSignal = useCallback(
    (
      toUid: string,
      signalType: 'offer' | 'answer' | 'ice' | 'ice_batch' | 'bye' | 'sfu_tracks',
      payload?: unknown
    ) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: 'group:rtc-signal', toUid, signalType, payload: payload ?? null }));
    },
    []
  );

  const ensureSfuSession = useCallback(async () => {
    if (sfuSessionRef.current) return sfuSessionRef.current;
    const ice = await fetchCachedIceServers();
    const sfu = new CloudflareSfuSession(ice.iceServers, {
      onRemoteTrack: (peerUid, _track, stream) => {
        setRemoteStreams((prev) => ({ ...prev, [peerUid]: new MediaStream(stream.getTracks()) }));
      },
    });
    sfu.pc.oniceconnectionstatechange = () => {
      if (sfuSessionRef.current !== sfu) return;
      if (sfu.pc.iceConnectionState === 'failed') {
        void sfu.renegotiateIceRestart();
      }
    };
    sfuSessionRef.current = sfu;
    return sfu;
  }, []);

  const broadcastSfuTracks = useCallback(
    (targetUids?: string[]) => {
      const published = sfuSessionRef.current?.getPublishedPayload();
      if (!published) return;
      const targets =
        targetUids ||
        (detail?.members || [])
          .filter((m) => m.uid !== currentUser.uid && onlineUids.includes(m.uid))
          .map((m) => m.uid);
      for (const uid of targets) {
        if (uid && uid !== currentUser.uid) {
          sendRtcSignal(uid, 'sfu_tracks', published);
        }
      }
    },
    [detail?.members, onlineUids, currentUser.uid, sendRtcSignal]
  );

  const closePeer = useCallback((peerUid: string) => {
    const entry = pcsRef.current.get(peerUid);
    if (entry) {
      closeManagedPeerEntry(entry);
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

  const syncLocalTracksToPeer = useCallback((entry: ManagedPeerEntry, stream: MediaStream | null) => {
    syncManagedAudioTrack(entry, stream, GROUP_VOICE_BITRATE_BPS, true);
  }, []);

  const ensurePeer = useCallback(
    (peerUid: string) => {
      const existing = pcsRef.current.get(peerUid);
      if (existing) return existing;
      const entry = createManagedPeerEntry({
        peerUid,
        localStream: localStreamRef.current,
        sendSignal: sendRtcSignal,
        onRemoteStream: (uid, stream) => setRemoteStreams((prev) => ({ ...prev, [uid]: stream })),
        getEntry: (uid) => pcsRef.current.get(uid),
        bitrateBps: GROUP_VOICE_BITRATE_BPS,
      });
      pcsRef.current.set(peerUid, entry);
      return entry;
    },
    [sendRtcSignal]
  );

  const hasGroupVoice = myMicOn || Object.keys(remoteStreams).length > 0;
  const { online: netOnline, reconnectingBanner: netReconnecting } = useNetworkOnlineStatus();
  const { quality: rtcQuality, rttMs: rtcRttMs } = useRtcNetworkQuality(
    () => {
      const list = Array.from(pcsRef.current.values()).map((e) => e.pc);
      if (sfuSessionRef.current?.pc) list.push(sfuSessionRef.current.pc);
      return list;
    },
    hasGroupVoice
  );
  useEffect(() => {
    if (!hasGroupVoice) return;
    adaptMeshAudioBitrate(pcsRef.current.values(), rtcQuality, GROUP_VOICE_BITRATE_BPS);
  }, [hasGroupVoice, rtcQuality]);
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

  // Clean up all mic, voice recorder, media URLs, VAD monitors & peer connections on unmount or groupId change
  useEffect(() => {
    return () => {
      if (voiceRecTimerRef.current) {
        clearInterval(voiceRecTimerRef.current);
        voiceRecTimerRef.current = null;
      }
      try {
        if (voiceRecorderRef.current && voiceRecorderRef.current.state !== 'inactive') {
          voiceRecorderRef.current.stop();
        }
      } catch {}
      voiceRecorderRef.current = null;
      voiceRecStreamRef.current?.getTracks().forEach((t) => t.stop());
      voiceRecStreamRef.current = null;
      Object.values(mediaBlobUrlsRef.current).forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {}
      });
      mediaBlobUrlsRef.current = {};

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
      for (const timer of sfuFallbackTimersRef.current.values()) {
        clearTimeout(timer);
      }
      sfuFallbackTimersRef.current.clear();
      for (const peerUid of Array.from(pcsRef.current.keys())) {
        closePeer(peerUid);
      }
      if (sfuSessionRef.current) {
        sfuSessionRef.current.close();
        sfuSessionRef.current = null;
      }
      sfuPeersRef.current.clear();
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
                  reactions: Array.isArray(data.reactions) ? data.reactions : prev?.reactions || [],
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
            if (data.type === 'group:reaction' && data.msgId) {
              const msgId = String(data.msgId);
              const nextMsgReacts = Array.isArray(data.msgReactions)
                ? (data.msgReactions as GroupRoomReaction[])
                : [];
              setDetail((prev) => {
                if (!prev) return prev;
                const filtered = (prev.reactions || []).filter((r) => r.msgId !== msgId);
                return { ...prev, reactions: [...filtered, ...nextMsgReacts] };
              });
              return;
            }
            if (data.type === 'group:chat-cleared') {
              Object.values(mediaBlobUrlsRef.current).forEach((u) => {
                try {
                  URL.revokeObjectURL(u);
                } catch {}
              });
              mediaBlobUrlsRef.current = {};
              attemptedMediaIdsRef.current.clear();
              setMediaBlobUrls({});
              setDetail((prev) => (prev ? { ...prev, messages: [], reactions: [] } : prev));
              setStatusMsg('Group च्याट मेटाइयो।');
              return;
            }
            if (data.type === 'group:mic-state') {
              if (data.uid && data.uid !== currentUser.uid && data.micOn && sfuSessionRef.current?.getPublishedPayload()) {
                sendRtcSignal(String(data.uid), 'sfu_tracks', sfuSessionRef.current.getPublishedPayload());
              }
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
                const t = sfuFallbackTimersRef.current.get(fromUid);
                if (t) {
                  clearTimeout(t);
                  sfuFallbackTimersRef.current.delete(fromUid);
                }
                sfuPeersRef.current.delete(fromUid);
                closePeer(fromUid);
                return;
              }
              if (sig === 'sfu_tracks') {
                const parsed = sanitizeSfuTracksPayload(data.payload);
                if (!parsed) return;
                const t = sfuFallbackTimersRef.current.get(fromUid);
                if (t) {
                  clearTimeout(t);
                  sfuFallbackTimersRef.current.delete(fromUid);
                }
                try {
                  const sfu = await ensureSfuSession();
                  await sfu.subscribePeerTracks(fromUid, parsed);
                  sfuPeersRef.current.add(fromUid);
                  // Close any fallback P2P mesh connection to this peer since SFU is now live
                  if (pcsRef.current.has(fromUid)) {
                    closePeer(fromUid);
                  }
                  if (sfu.getPublishedPayload()) {
                    sendRtcSignal(fromUid, 'sfu_tracks', sfu.getPublishedPayload());
                  }
                } catch {
                  // Leave P2P mesh fallback available on SFU failure
                }
                return;
              }
              if (sfuPeersRef.current.has(fromUid)) return;
              const entry = ensurePeer(fromUid);
              await handleManagedRtcSignal({
                myUid: currentUser.uid,
                entry,
                signalType: sig,
                payload: data.payload,
                pendingIceMap: pendingIceRef.current,
                sendSignal: sendRtcSignal,
                bitrateBps: GROUP_VOICE_BITRATE_BPS,
              });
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
    const onBackOnline = () => {
      if (!alive) return;
      void refreshDetail(true);
      void loadIceServers();
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        connect();
      }
      for (const [peerUid, entry] of pcsRef.current.entries()) {
        if (
          entry.pc.iceConnectionState !== 'connected' &&
          entry.pc.iceConnectionState !== 'completed'
        ) {
          void triggerManagedIceRestart(
            entry,
            sendRtcSignal,
            () => GROUP_VOICE_BITRATE_BPS,
            () => pcsRef.current.get(peerUid) === entry
          );
        }
      }
    };
    const onVisibilityResume = () => {
      if (document.visibilityState !== 'visible') return;
      localVadRef.current?.resume();
      remoteSpeechMonitorRef.current?.resume();
      document.querySelectorAll<HTMLAudioElement>('audio[data-group-remote-audio="1"]').forEach((el) => {
        void el.play().catch(() => {});
      });
      for (const [peerUid, entry] of pcsRef.current.entries()) {
        if (
          entry.pc.iceConnectionState === 'disconnected' ||
          entry.pc.iceConnectionState === 'failed'
        ) {
          void triggerManagedIceRestart(
            entry,
            sendRtcSignal,
            () => GROUP_VOICE_BITRATE_BPS,
            () => pcsRef.current.get(peerUid) === entry
          );
        }
      }
    };
    window.addEventListener('online', onBackOnline);
    document.addEventListener('visibilitychange', onVisibilityResume);
    return () => {
      alive = false;
      window.removeEventListener('online', onBackOnline);
      document.removeEventListener('visibilitychange', onVisibilityResume);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      try {
        wsRef.current?.close();
      } catch {}
      wsRef.current = null;
    };
  }, [groupId, currentUser.uid, onClose, refreshDetail, loadIceServers, ensurePeer, closePeer, sendRtcSignal]);

  // Synchronize WebRTC connections ONLY with group members currently online inside the room
  useEffect(() => {
    const members = detail?.members || [];
    const onlineSet = new Set(onlineUids);
    const peerIds = new Set(
      members
        .filter((m) => m.uid !== currentUser.uid && onlineSet.has(m.uid))
        .map((m) => m.uid)
    );

    for (const existingUid of Array.from(pcsRef.current.keys())) {
      const m = members.find((x) => x.uid === existingUid);
      const shouldKeep =
        peerIds.has(existingUid) &&
        !sfuPeersRef.current.has(existingUid) &&
        (myMicOn || Boolean(m?.micOn));
      if (!shouldKeep) closePeer(existingUid);
    }

    for (const [timerUid, timer] of Array.from(sfuFallbackTimersRef.current.entries())) {
      const m = members.find((x) => x.uid === timerUid);
      if (!peerIds.has(timerUid) || sfuPeersRef.current.has(timerUid) || !(myMicOn || m?.micOn)) {
        clearTimeout(timer);
        sfuFallbackTimersRef.current.delete(timerUid);
      }
    }

    for (const m of members) {
      if (m.uid === currentUser.uid || !onlineSet.has(m.uid)) continue;
      if (sfuPeersRef.current.has(m.uid)) continue;
      if (sfuEnabledRef.current && sfuSessionRef.current?.getPublishedPayload()) continue;
      if (myMicOn || m.micOn) {
        if (!myMicOn && sfuEnabledRef.current && !pcsRef.current.has(m.uid)) {
          if (!sfuFallbackTimersRef.current.has(m.uid)) {
            const peerUid = m.uid;
            const timer = setTimeout(() => {
              sfuFallbackTimersRef.current.delete(peerUid);
              if (sfuPeersRef.current.has(peerUid) || (sfuEnabledRef.current && sfuSessionRef.current?.getPublishedPayload())) {
                return;
              }
              const entry = ensurePeer(peerUid);
              syncLocalTracksToPeer(entry, myMicOnRef.current ? localStreamRef.current : null);
            }, 2400);
            sfuFallbackTimersRef.current.set(peerUid, timer);
          }
          continue;
        }
        const entry = ensurePeer(m.uid);
        syncLocalTracksToPeer(entry, myMicOn ? localStreamRef.current : null);
      }
    }
  }, [detail?.members, onlineUids, myMicOn, currentUser.uid, ensurePeer, closePeer, syncLocalTracksToPeer]);

  const isPrivateCallActiveNow = useCallback(() => {
    try {
      const w = window as unknown as {
        __gchautariCallActive?: boolean;
        GChautariAndroid?: { isNativeCallActive?: () => boolean };
      };
      return Boolean(w.__gchautariCallActive || w.GChautariAndroid?.isNativeCallActive?.());
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (!groupId) return;
    const onCallState = (evt: Event) => {
      const evDetail = (evt as CustomEvent<{ active?: boolean }>).detail;
      const active = Boolean(evDetail?.active || isPrivateCallActiveNow());
      if (!active || (!myMicOn && !localStreamRef.current)) return;
      localVadRef.current?.stop();
      localVadRef.current = null;
      setLocalSpeaking(false);
      if (sfuSessionRef.current) {
        void sfuSessionRef.current.unpublishTrackKind('audio').catch(() => {});
      }
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      void setSocialGroupMic(groupId, false).catch(() => {});
      setMyMicOn(false);
      setErr('फोन कल चल्दैछ — ग्रुपको माइक बन्द गरिएको छ।');
      for (const [peerUid, entry] of pcsRef.current.entries()) {
        syncLocalTracksToPeer(entry, null);
        const m = detail?.members?.find((x) => x.uid === peerUid);
        if (!m?.micOn || !onlineUids.includes(peerUid)) {
          sendRtcSignal(peerUid, 'bye');
          closePeer(peerUid);
        }
      }
    };
    window.addEventListener('khelghar:call-state', onCallState);
    return () => window.removeEventListener('khelghar:call-state', onCallState);
  }, [groupId, myMicOn, detail?.members, isPrivateCallActiveNow, onlineUids, sendRtcSignal, closePeer, syncLocalTracksToPeer]);

  const toggleMyMic = async () => {
    if (!groupId || micBusy) return;
    if (!myMicOn && isPrivateCallActiveNow()) {
      setErr('फोन कल चल्दैछ — पहिले कल सकाएर मात्र ग्रुपको माइक अन गर्नुहोस्।');
      triggerHaptic('light');
      return;
    }
    setMicBusy(true);
    setErr('');
    try {
      if (!myMicOn) {
        const activeRemoteSpeakers = (detail?.members || []).filter(
          (m) => m.micOn && m.uid !== currentUser.uid && onlineUids.includes(m.uid)
        ).length;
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
        let sfuPublished = false;
        if (sfuEnabledRef.current) {
          try {
            const sfu = await ensureSfuSession();
            const published = await sfu.publishTracks(stream);
            if (published) {
              sfuPublished = true;
              broadcastSfuTracks();
            }
          } catch {
            sfuPublished = false;
          }
        }
        if (!sfuPublished) {
          for (const entry of pcsRef.current.values()) {
            syncLocalTracksToPeer(entry, stream);
          }
        }
      } else {
        localVadRef.current?.stop();
        localVadRef.current = null;
        setLocalSpeaking(false);
        if (sfuSessionRef.current) {
          void sfuSessionRef.current.unpublishTrackKind('audio').catch(() => {});
        }
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
        }
        await setSocialGroupMic(groupId, false);
        setMyMicOn(false);
        triggerHaptic('light');
        for (const [peerUid, entry] of pcsRef.current.entries()) {
          const peerMember = detail?.members.find((m) => m.uid === peerUid);
          if (!peerMember?.micOn || !onlineUids.includes(peerUid)) {
            sendRtcSignal(peerUid, 'bye');
            closePeer(peerUid);
          } else {
            syncLocalTracksToPeer(entry, null);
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
  const myMember = members.find((m) => m.uid === currentUser.uid);
  const isHost = detail?.room.hostUid === currentUser.uid;
  const isCohost = !isHost && myMember?.role === 'cohost';
  const isPrivileged = isHost || isCohost;
  const reactionsByMsg = useMemo(() => {
    const map: Record<string, GroupRoomReaction[]> = {};
    for (const r of detail?.reactions || []) {
      if (!map[r.msgId]) map[r.msgId] = [];
      map[r.msgId].push(r);
    }
    return map;
  }, [detail?.reactions]);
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

  const handleSendChat = async (
    textVal: string,
    kind: 'text' | 'quick' = 'text',
    richMedia?: RichGroupMediaMeta
  ) => {
    const clean = textVal.trim();
    if ((!clean && !richMedia) || sendingChat) return;
    setSendingChat(true);
    try {
      if (!isWebCryptoSupported() || !detail?.room) {
        throw new Error('यो उपकरणमा Group Chat को सुरक्षित E2EE उपलब्ध छैन।');
      }
      const kv = Number(detail.room.keyVersion || 1);
      const plaintextToEncrypt =
        richMedia || replyingTo
          ? JSON.stringify({
              _gmsg: 1,
              ...(clean ? { text: clean } : {}),
              ...(replyingTo ? { replyTo: replyingTo } : {}),
              ...(richMedia ? { media: richMedia } : {}),
            } satisfies RichGroupPayload)
          : clean;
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
          plaintext: plaintextToEncrypt,
        });
      } catch (error) {
        void refreshDetail(true);
        throw error;
      }
      const encrypted = true;
      const res = await sendSocialGroupChat(groupId, payloadText, kind, encrypted, richMedia?.mediaId);
      if (kind === 'text' && !richMedia) setChatText('');
      setReplyingTo(null);
      if (encrypted) {
        setDecryptedMsgs((prev) => ({ ...prev, [res.message.id]: plaintextToEncrypt }));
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

  const handleUploadAndSendMedia = async (
    bytes: Uint8Array,
    mime: string,
    kind: 'image' | 'voice',
    durationSec?: number
  ) => {
    if (!groupId || !detail?.room || mediaUploading) return;
    if (!isWebCryptoSupported()) {
      setErr('यो उपकरणमा सुरक्षित मिडिया E2EE उपलब्ध छैन।');
      return;
    }
    setMediaUploading(true);
    setErr('');
    try {
      const kv = Number(detail.room.keyVersion || 1);
      const aesKey = await ensureGroupEpochAesKey({
        groupId,
        myUid: currentUser.uid,
        keyVersion: kv,
        members: detail.members || [],
        existingGroupKeys: detail.groupKeys,
        onUploadKeys: (payload) => uploadGroupRoomKeys(groupId, payload),
      });
      if (!aesKey) throw new Error('Group का सबै सदस्यका लागि सुरक्षित साँचो तयार हुन सकेन।');
      const safeMime = sanitizeGroupMediaMime(mime, kind);
      const { cipherBlob, iv } = await encryptGroupMediaBytes({
        groupId,
        myUid: currentUser.uid,
        keyVersion: kv,
        aesKey,
        plainBytes: bytes,
      });
      const uploaded = await uploadGroupEncryptedMedia(groupId, cipherBlob);
      await handleSendChat(chatText, 'text', {
        kind,
        mediaId: uploaded.mediaId,
        kv,
        iv,
        mime: safeMime,
        ...(typeof durationSec === 'number' ? { durationSec } : {}),
      });
      if (chatText.trim()) setChatText('');
      triggerHaptic('success');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'मिडिया पठाउन सकिएन।');
    } finally {
      setMediaUploading(false);
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressGroupPhoto(file);
      await handleUploadAndSendMedia(compressed.bytes, compressed.mime, 'image');
    } catch (err2) {
      setErr(err2 instanceof Error ? err2.message : 'फोटो पठाउन सकिएन।');
    }
  };

  const startVoiceRecording = async () => {
    if (voiceRecording || mediaUploading || sendingChat) return;
    if (myMicOn) {
      setErr('आवाज नोट रेकर्ड गर्न पहिले माथिको Live माइक बन्द गर्नुहोस्।');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErr('यो उपकरणमा आवाज नोट रेकर्डिङ उपलब्ध छैन।');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: { ideal: true },
          noiseSuppression: { ideal: true },
          autoGainControl: { ideal: true },
          channelCount: { ideal: 1 },
        },
      });
      voiceRecStreamRef.current = stream;
      voiceChunksRef.current = [];
      const preferredMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const chosenMime = preferredMimes.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime, audioBitsPerSecond: 24000 })
        : new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;
      voiceRecStartedAtRef.current = Date.now();
      setVoiceRecSeconds(0);
      setVoiceRecording(true);
      triggerHaptic('medium');

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      if (voiceRecTimerRef.current) clearInterval(voiceRecTimerRef.current);
      voiceRecTimerRef.current = setInterval(() => {
        const secs = Math.max(0, Math.floor((Date.now() - voiceRecStartedAtRef.current) / 1000));
        setVoiceRecSeconds(secs);
        if (secs >= 60) {
          void stopVoiceRecording(true);
        }
      }, 400);

      recorder.start(250);
    } catch (err2) {
      setVoiceRecording(false);
      setErr(err2 instanceof Error ? err2.message : 'माइक खोल्न सकिएन।');
    }
  };

  const stopVoiceRecording = async (shouldSend: boolean) => {
    if (voiceRecTimerRef.current) {
      clearInterval(voiceRecTimerRef.current);
      voiceRecTimerRef.current = null;
    }
    const recorder = voiceRecorderRef.current;
    const stream = voiceRecStreamRef.current;
    voiceRecorderRef.current = null;
    voiceRecStreamRef.current = null;
    const durationSec = Math.max(1, Math.round((Date.now() - voiceRecStartedAtRef.current) / 1000));
    setVoiceRecording(false);
    setVoiceRecSeconds(0);

    if (!recorder) {
      stream?.getTracks().forEach((t) => t.stop());
      return;
    }

    await new Promise<void>((resolve) => {
      if (recorder.state === 'inactive') {
        resolve();
        return;
      }
      recorder.onstop = () => resolve();
      try {
        recorder.stop();
      } catch {
        resolve();
      }
    });
    stream?.getTracks().forEach((t) => t.stop());

    if (!shouldSend) {
      voiceChunksRef.current = [];
      triggerHaptic('light');
      return;
    }
    const rawMime = recorder.mimeType || 'audio/webm';
    const blob = new Blob(voiceChunksRef.current, { type: rawMime });
    voiceChunksRef.current = [];
    if (blob.size < 200) {
      setErr('आवाज नोट धेरै छोटो भयो।');
      return;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await handleUploadAndSendMedia(bytes, rawMime, 'voice', durationSec);
  };

  const handleOpenLeaderboard = async () => {
    if (!groupId) return;
    setShowLeaderboard(true);
    setLeaderboardLoading(true);
    try {
      const res = await getGroupWeeklyLeaderboard(groupId);
      setLeaderboardEntries(Array.isArray(res.entries) ? res.entries : []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'च्याम्पियन सूची लोड हुन सकेन।');
    } finally {
      setLeaderboardLoading(false);
    }
  };

  const handleReactMessage = async (msgId: string, emoji: string) => {
    if (!groupId) return;
    setActiveReactionMsgId(null);
    triggerHaptic('light');
    try {
      const res = await reactGroupMessage(groupId, msgId, emoji);
      setDetail((prev) => {
        if (!prev) return prev;
        const filtered = (prev.reactions || []).filter((r) => r.msgId !== msgId);
        return { ...prev, reactions: [...filtered, ...(res.msgReactions || [])] };
      });
    } catch {}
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
    isPrivileged &&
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
      <header className="chautari-topbar flex shrink-0 items-center justify-between gap-2 px-3 pb-2.5 pt-[max(0.65rem,env(safe-area-inset-top))] sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 text-slate-200 hover:bg-white/10"
            aria-label="बन्द गर्नुहोस्"
            title="बाहिर फर्कनुहोस् (Group मा कायम रहनुहुन्छ)"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-bold text-white sm:text-base">
              {detail?.room.name || 'Group Room'}
            </h2>
            <p className="flex items-center gap-1.5 truncate text-[11px] text-emerald-200/80">
              <span className="truncate">
                {members.length} सदस्य
                {activeInvites.length > 0 ? ` · ${activeInvites.length} निमन्त्रणा` : ''}
                {isWebCryptoSupported() ? ' · E2EE' : ''}
              </span>
              {(hasGroupVoice || !netOnline) && (() => {
                const nq = getNetworkQualityDisplayNe(netOnline ? rtcQuality : 'offline');
                return (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold ${nq.textClass}`}
                    title={rtcRttMs !== null ? `RTT: ${rtcRttMs}ms` : 'नेटवर्क अवस्था'}
                  >
                    <span aria-hidden="true">·</span>
                    <span>{nq.label}</span>
                  </span>
                );
              })()}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isPrivileged && appFeatures?.gamesEnabled !== false && !activeGameRoom && (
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
            className={`flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition ${
              myMicOn
                ? localSpeaking
                  ? 'bg-emerald-400 text-slate-950 shadow-lg shadow-emerald-400/40 ring-2 ring-emerald-200/70'
                  : 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/30'
                : 'border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {myMicOn ? <Mic className={`h-4 w-4 ${localSpeaking ? 'animate-bounce' : ''}`} /> : <MicOff className="h-4 w-4" />}
            <span>{myMicOn ? (localSpeaking ? 'बोल्दैछु' : 'माइक ON') : 'माइक'}</span>
          </button>

          <div ref={groupMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowGroupMenu((v) => !v)}
              className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-slate-200 hover:bg-white/10"
              aria-label="Group विकल्प"
              aria-expanded={showGroupMenu}
            >
              <MoreVertical className="h-5 w-5" />
            </button>
            {showGroupMenu &&
              createPortal(
                <div
                  ref={groupMenuPortalRef}
                  className="fixed right-3 top-[calc(4rem+env(safe-area-inset-top))] z-[10750] w-60 rounded-2xl border border-white/15 bg-[#1B2532] p-1.5 shadow-2xl"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowGroupMenu(false);
                      void handleOpenLeaderboard();
                    }}
                    className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-amber-200 hover:bg-amber-500/15"
                  >
                    <Trophy className="h-4 w-4" />
                    यो हप्ताको च्याम्पियन
                  </button>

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

                  {isPrivileged && (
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
                    {isPrivileged ? 'साथी थप्नुहोस् / हटाउनुहोस्' : 'सदस्य सूची हेर्नुहोस्'}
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
            {(!netOnline || netReconnecting) && (
              <div
                className={`flex shrink-0 items-center justify-center gap-2 border-b px-3 py-1.5 text-[11px] font-semibold ${
                  !netOnline
                    ? 'border-rose-400/30 bg-rose-500/20 text-rose-100'
                    : 'border-amber-400/30 bg-amber-500/15 text-amber-100'
                }`}
              >
                {!netOnline ? <WifiOff className="h-3.5 w-3.5 shrink-0" /> : <Wifi className="h-3.5 w-3.5 shrink-0 animate-pulse" />}
                <span>
                  {!netOnline
                    ? 'इन्टरनेट जडान टुट्यो — नेटवर्क आएपछि स्वतः जोडिनेछ'
                    : 'नेटवर्क फर्कियो — ग्रुप अडियो र च्याट पुनः सिन्क हुँदैछ…'}
                </span>
              </div>
            )}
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
            <div className="shrink-0 border-b border-white/10 bg-[#0E1928] px-3 py-2">
              <div className="mx-auto flex w-full max-w-4xl items-center gap-2 overflow-x-auto pb-0.5">
                {members.map((m) => {
                  const inRoomNow = m.uid === currentUser.uid || onlineUids.includes(m.uid);
                  const liveMicOn = inRoomNow && m.micOn;
                  const isSpeaking =
                    liveMicOn &&
                    (m.uid === currentUser.uid ? localSpeaking : Boolean(remoteSpeakingUids[m.uid]));
                  const canKickThis = (isHost || (isCohost && m.role === 'member')) && m.uid !== currentUser.uid;
                  return (
                  <div
                    key={m.uid}
                    className={`flex h-[54px] w-[154px] shrink-0 items-center justify-between gap-2 rounded-2xl border px-2.5 transition-all ${
                      isSpeaking
                        ? 'border-emerald-400 bg-emerald-500/20 shadow-md shadow-emerald-500/20'
                        : liveMicOn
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
                            isSpeaking ? 'bg-emerald-300' : inRoomNow ? 'bg-emerald-400' : 'bg-slate-500'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-xs font-bold text-white">
                            {m.uid === currentUser.uid ? 'तपाईं' : m.displayName}
                          </span>
                          {m.role === 'host' && <Crown className="h-3 w-3 shrink-0 text-amber-300" />}
                          {m.role === 'cohost' && (
                            <span title="Co-Host" className="inline-flex shrink-0">
                              <Shield className="h-3 w-3 text-cyan-300" />
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">
                          {isSpeaking ? (
                            <span className="font-semibold text-emerald-200">बोल्दै हुनुहुन्छ</span>
                          ) : liveMicOn ? (
                            <span className="text-emerald-300/75">माइक अन · मौन</span>
                          ) : inRoomNow ? (
                            <span className="text-cyan-200/85">रुम भित्र</span>
                          ) : (
                            <span>बाहिर</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {canKickThis && (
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
                    className="flex h-[54px] w-[154px] shrink-0 items-center justify-between gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-amber-100">
                        {inv.toDisplayName || inv.toUsername || 'साथी'}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] text-amber-300">
                        <Clock className="h-3 w-3" /> निमन्त्रित
                      </div>
                    </div>
                    {isPrivileged && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await cancelGroupInvite(groupId, inv.id);
                            setDetail(res);
                          } catch {}
                        }}
                        className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-bold text-slate-200 hover:bg-rose-500/25"
                      >
                        रद्द
                      </button>
                    )}
                  </div>
                ))}

                {myMicOn && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setVadGateEnabled((v) => !v);
                    }}
                    title={vadGateEnabled ? 'VAD Auto-Mute सक्रिय छ (नबोल्दा हल्ला रोकिन्छ)' : 'VAD Auto-Mute बन्द छ'}
                    className={`flex h-[54px] shrink-0 flex-col items-center justify-center rounded-2xl border px-3 text-[11px] font-bold transition ${
                      vadGateEnabled
                        ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                        : 'border-white/15 bg-white/5 text-slate-300'
                    }`}
                  >
                    <span>VAD</span>
                    <span className="text-[11px]">{vadGateEnabled ? 'ON' : 'OFF'}</span>
                  </button>
                )}

                {isPrivileged && (
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="flex h-[54px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-dashed border-cyan-400/40 bg-cyan-500/5 px-3.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/15"
                  >
                    <UserPlus className="h-4 w-4" /> साथी थप्नुहोस्
                  </button>
                )}
              </div>
            </div>

            {/* Synchronized Group Music Bar */}
            <div className={showMusicBar ? 'mx-auto w-full max-w-4xl shrink-0 px-3 pt-2' : 'h-0 overflow-hidden opacity-0 pointer-events-none'}>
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
                <div className="mx-auto w-full max-w-4xl">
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
                      {isPrivileged && (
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
                            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] font-semibold ${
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

                      {isPrivileged && (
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
              </div>
            )}

            {/* Chat Feed with Per-Group Wallpaper */}
            <div
              className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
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
              <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col space-y-2.5">
              {detail?.messages.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-slate-300/80">
                  <Users className="mb-2 h-7 w-7 text-slate-400" />
                  Group भित्र गफगाफ सुरु गर्नुहोस् वा माइक ON गरी Live बोल्नुहोस्।
                </div>
              ) : (
                detail?.messages.map((m) => {
                  const isMe = m.senderUid === currentUser.uid;
                  const rawPlain = m.text.startsWith('e2ee_grp_v1:')
                    ? (decryptedMsgs[m.id] ?? '🔓 सन्देश खुल्दैछ…')
                    : m.text;
                  const parsed = parseRichGroupText(rawPlain);
                  const msgReactions = reactionsByMsg[m.id] || [];
                  const reactionMap = new Map<string, { count: number; mine: boolean }>();
                  for (const r of msgReactions) {
                    const prev = reactionMap.get(r.emoji) || { count: 0, mine: false };
                    reactionMap.set(r.emoji, {
                      count: prev.count + 1,
                      mine: prev.mine || r.uid === currentUser.uid,
                    });
                  }
                  const replySnippet = parsed.media
                    ? parsed.media.kind === 'image'
                      ? '📷 फोटो'
                      : '🎙️ आवाज नोट'
                    : parsed.text.slice(0, 65);
                  return (
                    <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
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
                          <div className="mb-0.5 text-[11px] font-bold text-cyan-300">{m.senderName}</div>
                        )}
                        {parsed.replyTo && (
                          <div className="mb-1.5 rounded-xl border border-white/10 bg-black/25 px-2.5 py-1 text-[11px]">
                            <div className="font-bold text-emerald-200">{parsed.replyTo.senderName}</div>
                            <div className="truncate text-slate-300/90">{parsed.replyTo.snippet}</div>
                          </div>
                        )}
                        {parsed.media?.kind === 'image' && (
                          <div className="mb-1.5">
                            {mediaBlobUrls[m.id] ? (
                              <button
                                type="button"
                                onClick={() => setPhotoPreviewUrl(mediaBlobUrls[m.id])}
                                className="block overflow-hidden rounded-xl border border-white/10"
                              >
                                <img
                                  src={mediaBlobUrls[m.id]}
                                  alt="Group photo"
                                  className="max-h-60 max-w-[230px] object-cover"
                                />
                              </button>
                            ) : mediaLoadingIds[m.id] ? (
                              <div className="flex h-28 w-44 items-center justify-center rounded-xl bg-black/25 text-[11px] text-slate-300">
                                फोटो खुल्दैछ…
                              </div>
                            ) : mediaErrorIds[m.id] ? (
                              <button
                                type="button"
                                onClick={() => void loadMessageMedia(m, parsed.media!)}
                                className="rounded-xl bg-black/30 px-3 py-2 text-[11px] font-semibold text-amber-200"
                              >
                                फोटो खुलेन — फेरि प्रयास
                              </button>
                            ) : (
                              <div className="flex h-28 w-44 items-center justify-center rounded-xl bg-black/25 text-[11px] text-slate-300">
                                फोटो तयार हुँदैछ…
                              </div>
                            )}
                          </div>
                        )}
                        {parsed.media?.kind === 'voice' && (
                          <div className="mb-1.5">
                            {mediaBlobUrls[m.id] ? (
                              <GroupVoiceNotePlayer
                                src={mediaBlobUrls[m.id]}
                                durationSec={parsed.media.durationSec}
                                isMe={isMe}
                              />
                            ) : mediaLoadingIds[m.id] ? (
                              <div className="rounded-xl bg-black/25 px-3 py-2 text-[11px] text-slate-300">
                                आवाज खुल्दैछ…
                              </div>
                            ) : mediaErrorIds[m.id] ? (
                              <button
                                type="button"
                                onClick={() => void loadMessageMedia(m, parsed.media!)}
                                className="rounded-xl bg-black/30 px-3 py-2 text-[11px] font-semibold text-amber-200"
                              >
                                आवाज खुलेन — फेरि प्रयास
                              </button>
                            ) : (
                              <div className="rounded-xl bg-black/25 px-3 py-2 text-[11px] text-slate-300">
                                आवाज तयार हुँदैछ…
                              </div>
                            )}
                          </div>
                        )}
                        {parsed.text && (
                          <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{parsed.text}</p>
                        )}
                        <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] text-white/65">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingTo({
                                id: m.id,
                                senderName: isMe ? 'तपाईं' : m.senderName,
                                snippet: replySnippet || 'सन्देश',
                              });
                              triggerHaptic('light');
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
                            title="जवाफ दिनुहोस्"
                            aria-label="जवाफ दिनुहोस्"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveReactionMsgId((cur) => (cur === m.id ? null : m.id))
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
                            title="प्रतिक्रिया"
                            aria-label="प्रतिक्रिया"
                          >
                            <SmilePlus className="h-3.5 w-3.5" />
                          </button>
                          <span className="pl-0.5 tabular-nums">
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>

                      {activeReactionMsgId === m.id && (
                        <div className="mt-1 flex items-center gap-1 rounded-full border border-white/15 bg-[#121D2B] px-2 py-1 shadow-lg">
                          {GROUP_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => void handleReactMessage(m.id, emoji)}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-sm transition hover:scale-110 hover:bg-white/10"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}

                      {reactionMap.size > 0 && (
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {Array.from(reactionMap.entries()).map(([emoji, info]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => void handleReactMessage(m.id, emoji)}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition ${
                                info.mine
                                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                                  : 'border-white/15 bg-[#121D2B]/90 text-slate-200 hover:bg-white/10'
                              }`}
                            >
                              <span>{emoji}</span>
                              <span className="text-[11px] tabular-nums">{info.count}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
              </div>
            </div>

            {/* Quick Replies & Rich E2EE Composer */}
            <div className="shrink-0 border-t border-white/10 bg-[#0D1724] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
              <div className="mx-auto w-full max-w-4xl">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void handlePhotoFileChange(e)}
              />

              {replyingTo && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-white/[0.06] px-3 py-1.5 text-xs">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-emerald-300">
                      जवाफ: {replyingTo.senderName}
                    </div>
                    <div className="truncate text-[11px] text-slate-300">{replyingTo.snippet}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-slate-300 hover:text-white"
                    aria-label="जवाफ रद्द"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
                {QUICK_REPLIES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sendingChat || mediaUploading || voiceRecording}
                    onClick={() => void handleSendChat(q, 'quick')}
                    className="shrink-0 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {voiceRecording ? (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-400/40 bg-rose-500/15 px-3 py-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-100">
                    <span className="h-2.5 w-2.5 animate-ping rounded-full bg-rose-400" />
                    <span>रेकर्ड हुँदैछ… {formatVoiceDuration(voiceRecSeconds)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void stopVoiceRecording(false)}
                      className="flex h-9 items-center gap-1 rounded-xl bg-white/10 px-2.5 text-xs font-semibold text-slate-200 hover:bg-white/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      रद्द
                    </button>
                    <button
                      type="button"
                      onClick={() => void stopVoiceRecording(true)}
                      className="flex h-9 items-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      पठाउनुहोस्
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendChat(chatText, 'text');
                  }}
                  className="flex items-center gap-1.5"
                >
                  <button
                    type="button"
                    disabled={mediaUploading || sendingChat}
                    onClick={() => photoInputRef.current?.click()}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 disabled:opacity-40"
                    title="फोटो पठाउनुहोस्"
                    aria-label="फोटो पठाउनुहोस्"
                  >
                    <ImageIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={mediaUploading || sendingChat}
                    onClick={() => void startVoiceRecording()}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/5 text-emerald-300 hover:bg-emerald-500/15 disabled:opacity-40"
                    title="आवाज नोट रेकर्ड गर्नुहोस्"
                    aria-label="आवाज नोट रेकर्ड गर्नुहोस्"
                  >
                    <Mic className="h-4 w-4" />
                  </button>
                  <input
                    type="text"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    maxLength={400}
                    placeholder={mediaUploading ? 'सुरक्षित मिडिया पठाइँदैछ…' : 'Group मा सन्देश लेख्नुहोस्…'}
                    className="min-w-0 flex-1 rounded-2xl border border-white/15 bg-[#142030] px-3.5 py-2.5 text-xs text-white outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    disabled={!chatText.trim() || sendingChat || mediaUploading}
                    className="chautari-btn-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl disabled:opacity-40"
                    aria-label="पठाउनुहोस्"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              )}
              </div>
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
                  {isPrivileged ? 'सदस्य र साथी व्यवस्थापन' : 'Group सदस्यहरू'}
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
              {/* Current Members, Co-Host Role & Kick */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300/80">
                  हालका सदस्य ({members.length})
                </div>
                {members.map((m) => {
                  const canKickRow = (isHost || (isCohost && m.role === 'member')) && m.uid !== currentUser.uid;
                  return (
                    <div
                      key={m.uid}
                      className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-[#172536] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: m.avatarColor || '#059669' }}
                        >
                          {m.displayName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-white">
                              {m.uid === currentUser.uid ? 'तपाईं' : m.displayName}
                            </span>
                            {m.role === 'host' && <Crown className="h-3 w-3 shrink-0 text-amber-300" />}
                            {m.role === 'cohost' && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-cyan-500/20 px-1.5 py-0.5 text-[11px] font-bold text-cyan-200">
                                <Shield className="h-2.5 w-2.5" /> Co-Host
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-slate-400">@{m.username}</div>
                        </div>
                      </div>
                      {(isHost || canKickRow) && m.uid !== currentUser.uid && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {isHost && (
                            <button
                              type="button"
                              disabled={togglingRoleUid === m.uid}
                              onClick={async () => {
                                setTogglingRoleUid(m.uid);
                                try {
                                  const res = await setGroupMemberCohost(groupId, m.uid, m.role !== 'cohost');
                                  setDetail(res);
                                } catch (e) {
                                  setErr(e instanceof Error ? e.message : 'भूमिका परिवर्तन हुन सकेन।');
                                } finally {
                                  setTogglingRoleUid(null);
                                }
                              }}
                              className={`whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition disabled:opacity-50 ${
                                m.role === 'cohost'
                                  ? 'bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/35'
                                  : 'bg-white/10 text-slate-200 hover:bg-cyan-500/20'
                              }`}
                            >
                              {togglingRoleUid === m.uid
                                ? '…'
                                : m.role === 'cohost'
                                  ? 'Co-Host हटाउनुहोस्'
                                  : 'Co-Host बनाउनुहोस्'}
                            </button>
                          )}
                          {canKickRow && (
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
                              className="flex items-center gap-1 whitespace-nowrap rounded-xl bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/35"
                            >
                              <UserMinus className="h-3.5 w-3.5" />
                              हटाउनुहोस्
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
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
                        <div className="text-[11px] text-amber-300">स्वीकृतिको प्रतीक्षामा</div>
                      </div>
                      {isPrivileged && (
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
              {isPrivileged && (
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
      {showGamePicker && isPrivileged && (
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
                    <div className="mt-0.5 text-[11px] font-normal text-slate-400">{g.playersLabel}</div>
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
                        {!inRoomNow && <span className="text-[11px]">(बाहिर)</span>}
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
      {/* Weekly Group Leaderboard Sheet */}
      {showLeaderboard && (
        <div
          className="fixed inset-0 z-[10700] flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setShowLeaderboard(false);
          }}
        >
          <div className="animate-sheet-up flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-amber-400/25 bg-[#121D2B] pb-[max(1rem,env(safe-area-inset-bottom))] sm:rounded-3xl sm:pb-4">
            <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <Trophy className="h-5 w-5 text-amber-300" />
                <div>
                  <h3 className="text-sm font-bold text-white">यो हप्ताको ग्रुप च्याम्पियन</h3>
                  <p className="text-[11px] text-slate-400">ग्रुपभित्रका खेल जित र अंकको आधारमा</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLeaderboard(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3.5">
              {leaderboardLoading ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  च्याम्पियन सूची लोड हुँदैछ…
                </div>
              ) : leaderboardEntries.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  यो हप्ता अहिलेसम्म ग्रुपमा खेल समाप्त भएको छैन।
                </div>
              ) : (
                leaderboardEntries.map((entry, idx) => {
                  const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}.`;
                  return (
                    <div
                      key={entry.uid}
                      className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5 ${
                        idx === 0
                          ? 'border-amber-400/45 bg-amber-500/15'
                          : idx === 1
                            ? 'border-slate-300/30 bg-white/[0.06]'
                            : 'border-white/10 bg-[#172536]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="w-6 shrink-0 text-center text-sm font-bold">{medal}</span>
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                          style={{ backgroundColor: entry.avatarColor || '#059669' }}
                        >
                          {entry.displayName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-white">
                            {entry.uid === currentUser.uid ? `${entry.displayName} (तपाईं)` : entry.displayName}
                          </div>
                          <div className="text-[11px] text-slate-300">
                            {entry.weeklyWins} जित · {entry.weeklyGames} खेल
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 rounded-xl border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-xs font-bold text-amber-200">
                        {entry.weeklyPoints} अंक
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Photo Preview Modal */}
      {photoPreviewUrl && (
        <div
          className="fixed inset-0 z-[10850] flex items-center justify-center bg-black/90 p-3"
          onClick={() => setPhotoPreviewUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPhotoPreviewUrl(null)}
            className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="बन्द गर्नुहोस्"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={photoPreviewUrl}
            alt="Group photo preview"
            className="max-h-[90dvh] max-w-full rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>,
    document.body
  );
};
