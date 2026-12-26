import { createPortal } from 'react-dom';
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { ChautariLogo } from './ChautariLogo';
import { ChautariStatusModals, useChautariStatus } from './ChautariStatusStrip';
import { ChautariTodayWidget } from './ChautariTodayWidget';
import {
  ArrowLeft,
  Bookmark,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  Copy,
  CornerUpLeft,
  Download,
  ExternalLink,
  Eye,
  Flag,
  Gamepad2,
  Image as ImageIcon,
  Lock,
  MapPin,
  MessageSquare,
  MoreVertical,
  Music2,
  Navigation,
  Phone,
  Plus,
  QrCode,
  RotateCcw,
  ShieldBan,
  Volume2,
  VolumeX,
  Video,
  Trash2,
  Mic,
  Paperclip,
  Square,
  Search,
  Send,
  UserMinus,
  UserPlus,
  Users,
  User,
  X,
} from 'lucide-react';
import {
  AppFeatures,
  ChatMessage,
  ChatReplyPreview,
  ChatThread,
  FriendRequest,
  GAMES_CATALOG,
  GameRoom,
  GameType,
  LocationSharePayload,
  UserProfile,
  WallpaperPreset,
  WallpaperQuota,
} from '../types/game';
import {
  blockUser,
  clearGChatHistory,
  clearGAIMemory,
  deleteGAIMemoryNote,
  getGAIMemory,
  addKhelgharToGroupRoom,
  deleteSentMessage,
  findUserByUsername,
  formatSafetyCode,
  getFriendsProfiles,
  getPairE2eeStatus,
  getServerNowMs,
  getUserProfile,
  isUserOnline,
  joinGameRoomByCode,
  markChatRead,
  removeFriendRequest,
  reportPresenceState,
  reportUser,
  respondFriendRequest,
  retryPrivateChatMessage,
  saveMessageBookmark,
  sendChatMessage,
  sendChatTypingSignal,
  sendLiveGameChallenge,
  sendPrivateChatFile,
  deleteChatHistory,
  sendFriendRequest,
  shareLocationMessage,
  stopLiveLocation,
  subscribeChatMessages,
  updateLiveLocation,
  toMillis,
} from '../lib/cloudflareService';
import { triggerHaptic } from '../lib/haptics';
import { buildRoomInitialState } from '../lib/gameInitialStates';
import type { AppNotification } from '../lib/cloudflareService';
const PrivateRoomMusic = lazy(() => import('./PrivateRoomMusic').then((m) => ({ default: m.PrivateRoomMusic })));
const PrivateCall = lazy(() => import('./PrivateCall').then((m) => ({ default: m.PrivateCall })));
const NotificationsCenter = lazy(() => import('./NotificationsCenter').then((m) => ({ default: m.NotificationsCenter })));
const GOnboarding = lazy(() => import('./GOnboarding').then((m) => ({ default: m.GOnboarding })));
import { GVoiceChatBar, speakGText, stopGSpeech } from './GVoiceChatBar';
const QrContactModal = lazy(() => import('./QrContactModal').then((m) => ({ default: m.QrContactModal })));
const ChatProductivityModal = lazy(() => import('./ChatProductivityModal').then((m) => ({ default: m.ChatProductivityModal })));
const WallpaperPickerModal = lazy(() => import('./WallpaperPickerModal').then((m) => ({ default: m.WallpaperPickerModal })));
import {
  apiUrl,
  getCloudflareAccessToken,
  isSafeExternalHttpUrl,
  sanitizeWallpaperCss,
  sanitizeWallpaperImageUrl,
} from '../lib/cloudflareAuth';

const KHELGHAR_CONTACT: UserProfile = {
  uid: 'khelghar-ai',
  username: 'g',
  usernameLower: 'g',
  displayName: 'G',
  avatarColor: '#7C3AED',
  totalScore: 0,
  wins: 0,
  losses: 0,
  gamesPlayed: 0,
  ludoWins: 0,
  baghChalWins: 0,
  carromWins: 0,
  isPublicProfile: false,
};

const G_STARTER_PROMPTS = [
  'रमाइलो नेपाली कथा सुनाऊ',
  'English बोल्न अभ्यास गरौँ',
  'आज बाघचाल खेलौँ',
  'पढाइमा सहयोग चाहियो',
];

function formatBubbleTime(value: unknown): string {
  const ms = toMillis(value);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatDayLabel(value: unknown): string {
  const ms = toMillis(value);
  if (!ms) return '';
  const target = new Date(ms);
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(target, now)) return 'आज';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(target, yesterday)) return 'हिजो';
  return target.toLocaleDateString('ne-NP', { month: 'short', day: 'numeric' });
}

function formatShortThreadTime(value: unknown): string {
  const ms = toMillis(value);
  if (!ms) return '';
  const target = new Date(ms);
  const now = new Date();
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  if (sameDay) {
    return target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    target.getFullYear() === yesterday.getFullYear() &&
    target.getMonth() === yesterday.getMonth() &&
    target.getDate() === yesterday.getDate()
  ) {
    return 'हिजो';
  }
  return target.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatDurationClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatLastSeen(user: UserProfile, nowTick: number): string {
  if (isUserOnline(user, nowTick)) return 'Online';
  const lastMs = toMillis(user.lastSeenAt || user.updatedAt);
  if (!lastMs) return 'Offline';
  const diffMin = Math.max(1, Math.floor((nowTick - lastMs) / 60_000));
  if (diffMin < 60) return `अन्तिम पटक ${diffMin} मिनेट अघि`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `अन्तिम पटक ${diffHr} घण्टा अघि`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'अन्तिम पटक हिजो';
  return `अन्तिम पटक ${diffDay} दिन अघि`;
}

const AvatarBadge: React.FC<{
  user: Pick<UserProfile, 'uid' | 'displayName' | 'avatarColor' | 'avatarUrl'>;
  sizeClass: string;
  textClass?: string;
  ringClass?: string;
  isAi?: boolean;
}> = ({ user, sizeClass, textClass = 'text-sm', ringClass = 'ring-1 ring-white/15', isAi = false }) => {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [user.avatarUrl]);
  const showImage = Boolean(user.avatarUrl && !imgFailed && !isAi);
  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-white ${sizeClass} ${textClass} ${ringClass} ${
        isAi ? 'bg-gradient-to-br from-violet-500 to-cyan-500 shadow-md' : ''
      }`}
      style={isAi ? undefined : { backgroundColor: user.avatarColor || '#059669' }}
    >
      {showImage ? (
        <img
          src={apiUrl(user.avatarUrl!)}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : isAi ? (
        'G'
      ) : (
        user.displayName.slice(0, 1).toUpperCase()
      )}
    </div>
  );
};

const renderInlineGText = (line: string): React.ReactNode[] => {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx} className="font-bold text-white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return <code key={idx} className="rounded bg-black/40 px-1.5 py-0.5 text-[12px] text-cyan-200">{part.slice(1, -1)}</code>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
};

const FormattedGText: React.FC<{ text: string }> = ({ text }) => {
  const lines = String(text || '').split('\n');
  return (
    <div className="space-y-1.5 break-words leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;
        const bulletMatch = trimmed.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
        if (bulletMatch) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-300" />
              <span className="min-w-0 flex-1">{renderInlineGText(bulletMatch[1])}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineGText(line)}</p>;
      })}
    </div>
  );
};

const VoicePreviewPlayer: React.FC<{ file: File }> = ({ file }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <audio controls src={url} className="h-10 min-w-0 flex-1" /> : null;
};

const PrivateAttachment: React.FC<{
  item: any;
  onPreviewImage?: (preview: { url: string; name: string }) => void;
}> = ({ item, onPreviewImage }) => {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!(item.blob instanceof Blob)) return;
    const next = URL.createObjectURL(item.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [item.blob]);
  if (!url) return <span className="text-xs opacity-70">{item.fileName || 'फाइल'}</span>;
  const type = String(item.contentType || '');
  if (type.startsWith('image/')) {
    return (
      <button
        type="button"
        onClick={() => onPreviewImage?.({ url, name: item.fileName || 'g-chautari-photo.jpg' })}
        className="block cursor-zoom-in overflow-hidden rounded-xl"
        aria-label="फोटो ठूलो बनाएर हेर्नुहोस्"
      >
        <img src={url} alt={item.fileName || 'फोटो'} className="max-h-60 max-w-full rounded-xl object-contain" />
      </button>
    );
  }
  if (type.startsWith('video/')) return <video src={url} controls playsInline className="max-h-60 max-w-full rounded-xl" />;
  if (type.startsWith('audio/')) return <audio src={url} controls className="max-w-full" />;
  return (
    <a href={url} download={item.fileName || 'khelghar-file'} className="text-xs underline break-all">
      ⬇️ {item.fileName || 'फाइल डाउनलोड गर्नुहोस्'}
    </a>
  );
};

function openExternalUrl(url: string) {
  if (!isSafeExternalHttpUrl(url)) return;
  const openViaAnchor = () => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  };
  if (Capacitor.isNativePlatform()) {
    void Browser.open({ url }).catch(openViaAnchor);
  } else {
    openViaAnchor();
  }
}

async function requestRealLocationFix(): Promise<{ lat: number; lng: number; accuracy: number }> {
  const androidBridge = (window as unknown as {
    GChautariAndroid?: { requestAccurateLocation?: () => boolean };
  }).GChautariAndroid;

  if (androidBridge && typeof androidBridge.requestAccurateLocation === 'function') {
    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('khelghar:native-location', onNativeLoc);
        clearTimeout(timer);
      };
      const onNativeLoc = (event: Event) => {
        if (settled) return;
        settled = true;
        cleanup();
        const detail = (event as CustomEvent<{
          ok?: boolean;
          lat?: number;
          lng?: number;
          accuracy?: number;
          error?: string;
        }>).detail;
        if (detail?.ok && typeof detail.lat === 'number' && typeof detail.lng === 'number') {
          resolve({
            lat: detail.lat,
            lng: detail.lng,
            accuracy: typeof detail.accuracy === 'number' ? detail.accuracy : 10,
          });
        } else {
          reject(new Error(detail?.error || 'मोबाइल GPS लोकेसन प्राप्त गर्न सकिएन।'));
        }
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('GPS सिग्नल आउन ढिला भयो। खुला ठाउँमा प्रयास गर्नुहोस्।'));
      }, 15_000);
      window.addEventListener('khelghar:native-location', onNativeLoc);
      try {
        const started = androidBridge.requestAccurateLocation!();
        if (!started) {
          settled = true;
          cleanup();
          reject(new Error('Location अनुमति (Permission) आवश्यक छ।'));
        }
      } catch {
        settled = true;
        cleanup();
        reject(new Error('Native GPS सुरु गर्न सकिएन।'));
      }
    });
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('यो उपकरणमा Location सुविधा उपलब्ध छैन।');
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 15),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('कृपया Browser/Phone मा Location अनुमति दिनुहोस्।'));
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          reject(new Error('GPS स्थान उपलब्ध भएन। Location ON गर्नुहोस्।'));
        } else {
          reject(new Error('लोकेसन पाउन समय लाग्यो। फेरि प्रयास गर्नुहोस्।'));
        }
      },
      { enableHighAccuracy: true, timeout: 14_000, maximumAge: 0 }
    );
  });
}

function parseLocationPayload(raw: string): LocationSharePayload | null {
  if (!raw || raw.startsWith('e2ee_loc_v1:')) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LocationSharePayload>;
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lng === 'number' &&
      (parsed.stopped === true ||
        (typeof parsed.mapsUrl === 'string' && isSafeExternalHttpUrl(parsed.mapsUrl)))
    ) {
      return parsed as LocationSharePayload;
    }
  } catch {}
  return null;
}

function buildInitialGameState(gameType: GameType): Record<string, unknown> {
  return buildRoomInitialState(gameType, 2);
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onOpenProfile: () => void;
  currentUser: UserProfile | null;
  friendRequests: FriendRequest[];
  chatThreads: ChatThread[];
  hasUnresolvedRoom?: boolean;
  onRequireLogin: () => void;
  onEnterRoom: (room: GameRoom) => void;
  onStartOutgoingChallenge: (room: GameRoom, targetFriend: UserProfile, keepRoom?: boolean) => void;
  onOpenMultiplayer: () => void;
  onOpenGroupRooms?: () => void;
  groupInviteCount?: number;
  selectedGame?: GameType | null;
  activeRoom?: GameRoom | null;
  onStartAiGame: (gameType: GameType) => void;
  appFeatures?: AppFeatures | null;
  selectedWallpaper?: WallpaperPreset | null;
  wallpapers?: WallpaperPreset[];
  roomWallpapers?: Record<string, string>;
  wallpaperQuota?: WallpaperQuota | null;
  onSelectRoomWallpaper?: (wallpaperId: string, roomKey: string) => Promise<void>;
  pendingAddUsername?: string | null;
  onClearPendingAddUsername?: () => void;
  qrOpenSignal?: number;
}

export const SocialDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  onOpenProfile,
  currentUser,
  friendRequests,
  chatThreads,
  hasUnresolvedRoom = false,
  onRequireLogin,
  onEnterRoom,
  onStartOutgoingChallenge,
  onOpenMultiplayer,
  onOpenGroupRooms,
  groupInviteCount = 0,
  selectedGame = null,
  activeRoom = null,
  onStartAiGame,
  appFeatures = null,
  selectedWallpaper = null,
  wallpapers = [],
  roomWallpapers = {},
  wallpaperQuota = null,
  onSelectRoomWallpaper,
  pendingAddUsername = null,
  onClearPendingAddUsername,
  qrOpenSignal = 0,
}) => {
  const [tab, setTab] = useState<'friends' | 'chat'>(() => {
    try {
      const saved = localStorage.getItem('khelghar.social.tab');
      return sessionStorage.getItem('gchautari.childSession') || saved === 'chat' ? 'chat' : 'friends';
    } catch {
      return 'friends';
    }
  });
  useEffect(() => {
    if (!currentUser) setTab('friends');
  }, [currentUser]);
  const [searchQuery, setSearchQuery] = useState('');
  const [headerSearchOpen, setHeaderSearchOpen] = useState(false);
  const headerSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [searchResult, setSearchResult] = useState<UserProfile | null>(null);
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (headerSearchOpen) {
      const t = window.setTimeout(() => headerSearchInputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
  }, [headerSearchOpen]);
  const [statusMsg, setStatusMsg] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviting, setInviting] = useState(false);
  const [nowTick, setNowTick] = useState(() => getServerNowMs());

  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [friendsLoaded, setFriendsLoaded] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);
  const chatSwipeRef = useRef<{ startX: number; startY: number; edge: boolean } | null>(null);
  const [activeFriend, setActiveFriend] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem('khelghar.social.friend');
      return sessionStorage.getItem('gchautari.childSession')
        ? KHELGHAR_CONTACT
        : saved
          ? (JSON.parse(saved) as UserProfile)
          : null;
    } catch {
      return null;
    }
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [sendingFile, setSendingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voicePreview, setVoicePreview] = useState<File | null>(null);
  const [showInvitePicker, setShowInvitePicker] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showMusicBar, setShowMusicBar] = useState(false);
  const [showWallpaperPicker, setShowWallpaperPicker] = useState(false);
  const chatMenuRef = useRef<HTMLDivElement | null>(null);
  const chatMenuPortalRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuPortalRef = useRef<HTMLDivElement | null>(null);
  const [deletingChat, setDeletingChat] = useState(false);
  const chautariStatus = useChautariStatus(currentUser, isOpen && tab === 'friends');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [chatHistoryEpoch, setChatHistoryEpoch] = useState(0);
  const [showKhelgharGamePicker, setShowKhelgharGamePicker] = useState(false);
  const [gameFilterCategory, setGameFilterCategory] = useState<'all' | 'nepali' | 'board_cards' | 'kids'>('all');
  const [peerTyping, setPeerTyping] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ChatReplyPreview | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockingUser, setBlockingUser] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState<'spam' | 'harassment' | 'inappropriate' | 'other'>('harassment');
  const [reportDetails, setReportDetails] = useState('');
  const [reportingUser, setReportingUser] = useState(false);
  const [unfriendingUser, setUnfriendingUser] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrInitialTab, setQrInitialTab] = useState<'my_qr' | 'scan'>('my_qr');
  const [showProductivityModal, setShowProductivityModal] = useState(false);
  const [productivityTab, setProductivityTab] = useState<'saved' | 'scheduled' | 'events'>('saved');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [sendingLocation, setSendingLocation] = useState(false);
  const [activeLiveLoc, setActiveLiveLoc] = useState<{ locationId: string; chatId: string; peerUid: string; expiresAt: number } | null>(null);
  const typingSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingSentStateRef = useRef(false);
  const peerTypingClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [e2eeInfo, setE2eeInfo] = useState<{ enabled: boolean; myFingerprint?: string; peerFingerprint?: string; recoveryNeeded?: boolean }>({ enabled: false });
  useEffect(() => {
    if (!currentUser || !activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid) {
      setE2eeInfo({ enabled: false });
      return;
    }
    let live = true;
    const refreshStatus = (force = false) => {
      void getPairE2eeStatus(currentUser.uid, activeFriend.uid, force).then((st) => {
        if (live) setE2eeInfo(st);
      });
    };
    refreshStatus(false);
    const onReady = () => refreshStatus(true);
    window.addEventListener('gchautari:e2ee-identity-ready', onReady);
    window.addEventListener('gchautari:e2ee-recovery-needed', onReady);
    return () => {
      live = false;
      window.removeEventListener('gchautari:e2ee-identity-ready', onReady);
      window.removeEventListener('gchautari:e2ee-recovery-needed', onReady);
    };
  }, [currentUser?.uid, activeFriend?.uid]);
  const [gMode, setGMode] = useState<'child' | 'adult'>(() => {
    try {
      const saved = localStorage.getItem(`gchautari.gMode.${currentUser?.uid || 'default'}`);
      return saved === 'adult' ? 'adult' : 'child';
    } catch {
      return 'child';
    }
  });
  useEffect(() => {
    if (!currentUser?.uid) return;
    try {
      const saved = localStorage.getItem(`gchautari.gMode.${currentUser.uid}`);
      setGMode(saved === 'adult' ? 'adult' : 'child');
    } catch {
      setGMode('child');
    }
  }, [currentUser?.uid]);
  useEffect(() => {
    const onModeChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: 'child' | 'adult' }>).detail;
      if (detail?.mode === 'adult' || detail?.mode === 'child') {
        setGMode(detail.mode);
      }
    };
    window.addEventListener('gchautari:gmode-changed', onModeChanged);
    return () => window.removeEventListener('gchautari:gmode-changed', onModeChanged);
  }, []);
  const [clearingGChat, setClearingGChat] = useState(false);
  const [gMemoryOpen, setGMemoryOpen] = useState(false);
  const [gMemoryLoading, setGMemoryLoading] = useState(false);
  const [gMemoryNotes, setGMemoryNotes] = useState<string[]>([]);
  const [gMemoryConsent, setGMemoryConsent] = useState(false);
  const [gMemoryError, setGMemoryError] = useState('');
  const [gProfileComplete, setGProfileComplete] = useState(true);
  const [gSending, setGSending] = useState(false);
  const [gVoiceOpen, setGVoiceOpen] = useState(false);
  const [gSpeakingId, setGSpeakingId] = useState<string | null>(null);
  useEffect(() => {
    const onVoiceErr = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) {
        setInviteError(detail.message);
      }
      setGSpeakingId(null);
    };
    window.addEventListener('khelghar:g-voice-error', onVoiceErr);
    return () => window.removeEventListener('khelghar:g-voice-error', onVoiceErr);
  }, []);
  useEffect(() => {
    if (!isOpen || tab !== 'chat' || activeFriend?.uid !== KHELGHAR_CONTACT.uid) {
      stopGSpeech();
      setGSpeakingId(null);
      setGVoiceOpen(false);
      setGMemoryOpen(false);
    }
  }, [isOpen, tab, activeFriend?.uid]);

  const [childMode, setChildMode] = useState(() => !!sessionStorage.getItem('gchautari.childSession'));
  const [childGameLocked, setChildGameLocked] = useState(false);
  useEffect(() => {
    if (childMode) {
      setActiveFriend(KHELGHAR_CONTACT);
      setTab('chat');
      setShowKhelgharGamePicker(false);
    } else if (sessionStorage.getItem('gchautari.childSession')) {
      sessionStorage.removeItem('gchautari.childSession');
    }
  }, [childMode]);
  useEffect(() => {
    if (!childMode) return;
    let live = true;
    const tick = async () => {
      const childToken = sessionStorage.getItem('gchautari.childSession');
      if (!childToken) return;
      try {
        const gameActive = Boolean(selectedGame || activeRoom?.status === 'playing');
        const response = await fetch(apiUrl('/api/family'), {
          method: 'POST',
          credentials: 'include',
          headers: {
            'content-type': 'application/json',
            ...(getCloudflareAccessToken() ? { Authorization: `Bearer ${getCloudflareAccessToken()}` } : {}),
          },
          body: JSON.stringify({ action: 'child_tick', childToken, gameActive }),
        });
        if (!response.ok) throw new Error('CHILD_SESSION_ENDED');
        const result = await response.json();
        const locked = result.gameLocked === true;
        setChildGameLocked(locked);
        if (typeof result.remainingMinutes === 'number') {
          window.dispatchEvent(new CustomEvent('gchautari:child-remaining', { detail: { remainingMinutes: result.remainingMinutes } }));
        }
        if (locked && gameActive) window.dispatchEvent(new CustomEvent('gchautari:child-games-locked'));
      } catch {
        if (!live) return;
        sessionStorage.removeItem('gchautari.childSession');
        setChildMode(false);
        setActiveFriend(null);
        setTab('friends');
        setStatusMsg('बच्चाको आजको समय सकियो वा Session समाप्त भयो।');
        window.dispatchEvent(new CustomEvent('gchautari:child-time-ended'));
      }
    };
    const timer = setInterval(() => void tick(), 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [childMode, selectedGame, activeRoom?.status]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecordingVoice) {
      setRecordingSeconds(0);
      return;
    }
    const timer = setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isRecordingVoice]);

  // Keep latest message visible and prevent root WebView scroll when keyboard opens on Android
  useEffect(() => {
    if (tab !== 'chat') return;
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      window.scrollTo(0, 0);
      if (feedRef.current) {
        feedRef.current.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'auto' });
      }
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, [tab]);

  useEffect(() => {
    try {
      localStorage.setItem('khelghar.social.tab', tab);
    } catch {}
  }, [tab]);
  useEffect(() => {
    if (selectedGame || (isOpen && activeRoom?.status === 'waiting' && activeRoom.maxPlayers > 2)) setTab('friends');
  }, [selectedGame, isOpen, activeRoom?.id, activeRoom?.status, activeRoom?.maxPlayers]);

  useEffect(() => {
    if (!isOpen || !currentUser) return;
    const params = new URLSearchParams(window.location.search);
    const incomingChat = params.get('incomingCall') || params.get('openChat');
    const callIdParam = params.get('callId') || '';
    const autoAccept = params.get('autoAccept') === '1';
    if (!incomingChat) return;
    const parts = incomingChat.split('_');
    const friendUid = parts.find((uid) => uid && uid !== currentUser.uid);
    if (!friendUid) return;
    let live = true;
    setTab('chat');
    void getUserProfile(friendUid)
      .then((profile) => {
        if (live && profile) {
          setActiveFriend(profile);
          if (autoAccept && callIdParam) {
            const pendingDetail = {
              action: 'accept_call',
              callId: callIdParam,
              chatId: incomingChat,
              peerUid: friendUid,
              callerName: profile.displayName || profile.username || 'साथी',
              at: Date.now(),
            };
            (window as any).__gchautariPendingCallAction = pendingDetail;
            window.dispatchEvent(new CustomEvent('khelghar:native-call-action', { detail: pendingDetail }));
          }
          params.delete('incomingCall');
          params.delete('openChat');
          params.delete('callId');
          params.delete('autoAccept');
          const query = params.toString();
          window.history.replaceState({}, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isOpen, currentUser?.uid]);

  useEffect(() => {
    if (!currentUser) return;
    const handleRouteDetail = (detail?: {
      actorUid?: string;
      callerUid?: string;
      peerUid?: string;
      chatId?: string;
      callId?: string;
      action?: string;
      at?: number;
    }) => {
      if (!detail) return;
      let targetUid = detail.peerUid || detail.actorUid || detail.callerUid || '';
      if (!targetUid && detail.chatId) {
        targetUid = detail.chatId.split('_').find((uid) => uid && uid !== currentUser.uid) || '';
      }
      if (detail.action === 'accept_call' && detail.callId) {
        const pendingAction = {
          callId: detail.callId,
          peerUid: targetUid,
          action: 'accept_call',
          at: detail.at || Date.now(),
        };
        (window as unknown as { __gchautariPendingCallAction?: unknown }).__gchautariPendingCallAction = pendingAction;
        window.dispatchEvent(new CustomEvent('khelghar:native-call-action', { detail: pendingAction }));
      }
      if (detail.callId) {
        window.dispatchEvent(new CustomEvent('khelghar:incoming-call-push'));
      }
      if (!targetUid) return;
      void getUserProfile(targetUid)
        .then((profile) => {
          if (profile) {
            setFriends((prev) => (prev.some((f) => f.uid === profile.uid) ? prev : [profile, ...prev]));
            setActiveFriend(profile);
            setTab('chat');
          }
        })
        .catch(() => {});
    };

    const pendingWin = window as unknown as {
      __gchautariPendingRoute?: {
        actorUid?: string;
        callerUid?: string;
        peerUid?: string;
        chatId?: string;
        callId?: string;
        action?: string;
        at?: number;
      } | null;
    };
    if (pendingWin.__gchautariPendingRoute) {
      const pending = pendingWin.__gchautariPendingRoute;
      pendingWin.__gchautariPendingRoute = null;
      handleRouteDetail(pending);
    } else {
      try {
        const bridge = (window as unknown as { GChautariAndroid?: { consumePendingRoute?: () => string } }).GChautariAndroid;
        const raw = bridge?.consumePendingRoute?.();
        if (raw) {
          const parsed = JSON.parse(raw) as Parameters<typeof handleRouteDetail>[0];
          if (parsed && (!parsed.at || Date.now() - Number(parsed.at) <= 60000)) {
            handleRouteDetail(parsed);
          }
        }
      } catch {}
    }

    const onOpenChat = (event: Event) => {
      pendingWin.__gchautariPendingRoute = null;
      const detail = (event as CustomEvent<Parameters<typeof handleRouteDetail>[0]>).detail;
      handleRouteDetail(detail);
    };
    window.addEventListener('khelghar:open-chat', onOpenChat);
    return () => window.removeEventListener('khelghar:open-chat', onOpenChat);
  }, [currentUser?.uid]);

  useEffect(() => {
    try {
      if (activeFriend) localStorage.setItem('khelghar.social.friend', JSON.stringify(activeFriend));
      else localStorage.removeItem('khelghar.social.friend');
    } catch {}
    setShowMusicBar(false);
  }, [activeFriend?.uid]);

  const incomingRequests = useMemo(
    () => friendRequests.filter((r) => currentUser && r.toUid === currentUser.uid && r.status === 'pending'),
    [friendRequests, currentUser]
  );

  const orderedFriends = useMemo(() => {
    if (!currentUser) return friends;
    const latestByChat = new Map(chatThreads.map((thread) => [thread.id, toMillis(thread.lastMessageAt)]));
    return [...friends].sort((a, b) => {
      const aId = [currentUser.uid, a.uid].sort().join('_');
      const bId = [currentUser.uid, b.uid].sort().join('_');
      return (latestByChat.get(bId) || 0) - (latestByChat.get(aId) || 0);
    });
  }, [friends, chatThreads, currentUser?.uid]);

  const filteredFriends = useMemo(() => {
    const q = searchQuery.trim().replace(/^@/, '').toLowerCase();
    if (!q) return orderedFriends;
    return orderedFriends.filter(
      (f) => f.displayName.toLowerCase().includes(q) || f.username.toLowerCase().includes(q)
    );
  }, [orderedFriends, searchQuery]);

  // Always mount PrivateCall for restored activeFriend so call signaling works immediately on launch
  const callableContacts = useMemo(() => {
    if (!activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid) return friends;
    if (friends.some((f) => f.uid === activeFriend.uid)) return friends;
    return [activeFriend, ...friends];
  }, [friends, activeFriend]);

  const outgoingRequests = useMemo(
    () => friendRequests.filter((r) => currentUser && r.fromUid === currentUser.uid && r.status === 'pending'),
    [friendRequests, currentUser]
  );

  useEffect(() => {
    if (!currentUser) {
      setFriends([]);
      setFriendsLoaded(false);
      return;
    }
    const friendsCacheKey = `gchautari.cache.friends.${currentUser.uid}`;
    try {
      const rawCached = localStorage.getItem(friendsCacheKey);
      if (rawCached) {
        const cachedList = JSON.parse(rawCached) as UserProfile[];
        if (Array.isArray(cachedList) && cachedList.length) {
          setFriends((prev) => (prev.length ? prev : cachedList));
          setFriendsLoaded(true);
        }
      }
    } catch {}
    const loadFriends = () => {
      getFriendsProfiles(friendRequests, currentUser.uid)
        .then((list) => {
          setFriends(list);
          try {
            localStorage.setItem(friendsCacheKey, JSON.stringify(list));
          } catch {}
          setActiveFriend((prev) => {
            let savedUid = '';
            try {
              const raw = localStorage.getItem('khelghar.social.friend');
              savedUid = raw ? (JSON.parse(raw) as UserProfile).uid : '';
            } catch {}
            const wantedUid = prev?.uid || savedUid;
            if (wantedUid === KHELGHAR_CONTACT.uid) return KHELGHAR_CONTACT;
            if (!wantedUid) return null;
            return (
              list.find((f) => f.uid === wantedUid) ??
              prev ??
              (() => {
                try {
                  const raw = localStorage.getItem('khelghar.social.friend');
                  return raw ? (JSON.parse(raw) as UserProfile) : null;
                } catch {
                  return null;
                }
              })()
            );
          });
          setNowTick(getServerNowMs());
        })
        .catch(() => {})
        .finally(() => {
          setFriendsLoaded(true);
        });
    };
    loadFriends();
    if (!isOpen || tab === 'chat') return;
    let poll: ReturnType<typeof setInterval> | null = null;
    const startPoll = () => {
      if (poll) clearInterval(poll);
      poll = null;
      if (document.visibilityState === 'visible') {
        poll = setInterval(loadFriends, 30_000);
      }
    };
    const onVis = () => {
      startPoll();
      if (document.visibilityState === 'visible') loadFriends();
    };
    startPoll();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (poll) clearInterval(poll);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [friendRequests, currentUser, isOpen, tab]);

  useEffect(() => {
    if (!showChatMenu) return;
    const closeOnOutsideTap = (event: PointerEvent) => {
      const target = event.target as Node;
      const insideTrigger = !!chatMenuRef.current?.contains(target);
      const insidePortal = !!chatMenuPortalRef.current?.contains(target);
      if (!insideTrigger && !insidePortal) setShowChatMenu(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideTap);
    return () => document.removeEventListener('pointerdown', closeOnOutsideTap);
  }, [showChatMenu]);

  useEffect(() => {
    if (!showProfileMenu) return;
    const closeProfileMenu = (event: PointerEvent) => {
      const target = event.target as Node;
      const insideTrigger = !!profileMenuRef.current?.contains(target);
      const insidePortal = !!profileMenuPortalRef.current?.contains(target);
      if (!insideTrigger && !insidePortal) setShowProfileMenu(false);
    };
    document.addEventListener('pointerdown', closeProfileMenu);
    return () => document.removeEventListener('pointerdown', closeProfileMenu);
  }, [showProfileMenu]);

  useEffect(() => {
    if (!isOpen) return;
    setNowTick(getServerNowMs());
    const t = window.setInterval(() => setNowTick(getServerNowMs()), 30_000);
    return () => window.clearInterval(t);
  }, [isOpen]);

  useEffect(() => {
    const handleSocialBack = () => {
      if (tab !== 'chat') return;
      if (childMode) {
        window.dispatchEvent(new Event('gchautari-child-back'));
        return;
      }
      setTab('friends');
      setShowInvitePicker(false);
      setShowDeleteConfirm(false);
      setShowChatMenu(false);
      setShowMusicBar(false);
      setInviteError('');
    };
    window.addEventListener('khelghar-social-back', handleSocialBack);
    return () => window.removeEventListener('khelghar-social-back', handleSocialBack);
  }, [tab, childMode]);

  useEffect(() => {
    setPeerTyping(false);
    setReplyingTo(null);
    setActiveMessageId(null);
    if (typingSendTimerRef.current) clearTimeout(typingSendTimerRef.current);
    if (peerTypingClearRef.current) clearTimeout(peerTypingClearRef.current);
    typingSentStateRef.current = false;

    if (!currentUser || !activeFriend || tab !== 'chat') {
      setChatLoading(false);
      return;
    }
    setChatLoading(true);
    if (activeFriend.uid === KHELGHAR_CONTACT.uid) {
      let live = true;
      const childToken = sessionStorage.getItem('gchautari.childSession') || '';
      const activeMode = childMode ? 'child' : gMode;
      fetch(apiUrl('/api/g/chat?mode=' + encodeURIComponent(activeMode)), {
        credentials: 'include',
        headers: {
          ...(getCloudflareAccessToken() ? { Authorization: `Bearer ${getCloudflareAccessToken()}` } : {}),
          ...(childToken ? { 'x-child-session': childToken } : {}),
        },
      })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'G को च्याट इतिहास लोड भएन।');
          if (live) {
            setMessages(Array.isArray(data.items) ? data.items : []);
            setChatLoading(false);
            setTimeout(() => {
              const feed = feedRef.current;
              if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'auto' });
            }, 60);
          }
        })
        .catch((error) => {
          if (live) {
            setChatLoading(false);
            setInviteError(error instanceof Error ? error.message : 'G को इतिहास लोड भएन।');
          }
        });
      return () => {
        live = false;
      };
    }
    const [a, b] =
      currentUser.uid < activeFriend.uid
        ? [currentUser.uid, activeFriend.uid]
        : [activeFriend.uid, currentUser.uid];
    const chatId = `${a}_${b}`;
    let lastReadSyncAt = 0;
    const syncRead = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastReadSyncAt < 800) return;
      lastReadSyncAt = now;
      void markChatRead(chatId).catch(() => {});
    };
    const onVisibleRead = () => {
      if (document.visibilityState === 'visible') syncRead();
    };
    document.addEventListener('visibilitychange', onVisibleRead);
    syncRead();
    const unsub = subscribeChatMessages(
      chatId,
      currentUser.uid,
      (msgs) => {
        setMessages(msgs);
        setChatLoading(false);
        syncRead();
        setTimeout(() => {
          const feed = feedRef.current;
          if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
        }, 60);
      },
      {
        onTyping: (typing) => {
          setPeerTyping(typing);
          if (peerTypingClearRef.current) clearTimeout(peerTypingClearRef.current);
          if (typing) {
            peerTypingClearRef.current = setTimeout(() => setPeerTyping(false), 3500);
          }
        },
      }
    );
    return () => {
      document.removeEventListener('visibilitychange', onVisibleRead);
      if (typingSendTimerRef.current) clearTimeout(typingSendTimerRef.current);
      if (peerTypingClearRef.current) clearTimeout(peerTypingClearRef.current);
      if (typingSentStateRef.current) {
        sendChatTypingSignal(chatId, false);
        typingSentStateRef.current = false;
      }
      unsub();
    };
  }, [currentUser, activeFriend, tab, chatHistoryEpoch, childMode, gMode]);

  useEffect(() => {
    const activePrivateChatId =
      isOpen &&
      tab === 'chat' &&
      !childMode &&
      currentUser &&
      activeFriend &&
      activeFriend.uid !== KHELGHAR_CONTACT.uid
        ? [currentUser.uid, activeFriend.uid].sort().join('_')
        : '';
    const view = activePrivateChatId ? 'chat' : 'none';
    reportPresenceState({ view, targetId: activePrivateChatId });
    window.dispatchEvent(
      new CustomEvent('khelghar:social-presence', { detail: { view, targetId: activePrivateChatId } })
    );
    return () => {
      reportPresenceState({ view: 'none', targetId: '' });
      window.dispatchEvent(new CustomEvent('khelghar:social-presence', { detail: { view: 'none', targetId: '' } }));
    };
  }, [isOpen, tab, childMode, currentUser?.uid, activeFriend?.uid]);

  const callableContactsRef = useRef(callableContacts);
  callableContactsRef.current = callableContacts;

  useEffect(() => {
    if (!currentUser || childMode) return;
    const onStartCallFallback = (event: Event) => {
      const detail = (event as CustomEvent<{ friendUid?: string; mode?: 'audio' | 'video'; _resolved?: boolean }>).detail;
      if (!detail?.friendUid || detail._resolved) return;
      if (callableContactsRef.current.some((f) => f.uid === detail.friendUid)) return;
      const targetMode = detail.mode === 'video' ? 'video' : 'audio';
      void getUserProfile(detail.friendUid)
        .then((prof) => {
          if (!prof) return;
          setActiveFriend(prof);
          setTab('chat');
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('khelghar:start-call', {
                detail: { friendUid: prof.uid, mode: targetMode, _resolved: true },
              })
            );
          }, 80);
        })
        .catch(() => {});
    };
    window.addEventListener('khelghar:start-call', onStartCallFallback);
    return () => window.removeEventListener('khelghar:start-call', onStartCallFallback);
  }, [currentUser?.uid, childMode]);

  const handleDeleteChatHistory = async () => {
    if (!currentUser || !activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid || deletingChat) return;
    const chatId = [currentUser.uid, activeFriend.uid].sort().join('_');
    setDeletingChat(true);
    try {
      await deleteChatHistory(chatId, currentUser.uid);
      setMessages([]);
      setInviteError('');
      setShowChatMenu(false);
      setChatHistoryEpoch((value) => value + 1);
      setStatusMsg('यो च्याटको पुरानो इतिहास तपाईंकोतर्फबाट हटाइयो।');
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'च्याट इतिहास हटाउन सकिएन।');
    } finally {
      setDeletingChat(false);
    }
  };

  const handleUnfriendActiveFriend = async () => {
    if (!currentUser || !activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid || unfriendingUser) return;
    const req = friendRequests.find(
      (r) =>
        r.status === 'accepted' &&
        ((r.fromUid === currentUser.uid && r.toUid === activeFriend.uid) ||
          (r.toUid === currentUser.uid && r.fromUid === activeFriend.uid))
    );
    if (!req) {
      setInviteError('साथी सम्बन्ध भेटिएन।');
      return;
    }
    setUnfriendingUser(true);
    setInviteError('');
    try {
      await removeFriendRequest(req.id);
      setFriends((prev) => prev.filter((f) => f.uid !== activeFriend.uid));
      setActiveFriend(null);
      setTab('friends');
      setStatusMsg(`${activeFriend.displayName} लाई साथी सूचीबाट हटाइयो।`);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'साथी हटाउन सकिएन।');
    } finally {
      setUnfriendingUser(false);
    }
  };

  const handleBlockActiveFriend = async () => {
    if (!currentUser || !activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid || blockingUser) return;
    setBlockingUser(true);
    setInviteError('');
    try {
      await blockUser(activeFriend.uid);
      setFriends((prev) => prev.filter((f) => f.uid !== activeFriend.uid));
      setShowBlockConfirm(false);
      setActiveFriend(null);
      setTab('friends');
      setStatusMsg(`${activeFriend.displayName} लाई ब्लक गरियो।`);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'ब्लक गर्न सकिएन।');
    } finally {
      setBlockingUser(false);
    }
  };

  const handleReportActiveFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid || reportingUser) return;
    setReportingUser(true);
    setInviteError('');
    try {
      await reportUser(activeFriend.uid, reportReason, reportDetails.trim());
      setShowReportModal(false);
      setReportDetails('');
      setStatusMsg('तपाईंको रिपोर्ट सुरक्षित रूपमा पठाइयो। धन्यवाद!');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'रिपोर्ट पठाउन सकिएन।');
    } finally {
      setReportingUser(false);
    }
  };

  const handleDeleteMessageForEveryone = async (m: ChatMessage) => {
    if (!currentUser || !activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid) return;
    const chatId = [currentUser.uid, activeFriend.uid].sort().join('_');
    setActiveMessageId(null);
    setInviteError('');
    try {
      const isPrivateObject = !m.inviteRoomId && !m.inviteGameType;
      await deleteSentMessage(chatId, m.id, isPrivateObject);
      setMessages((prev) => prev.filter((item) => item.id !== m.id));
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'सन्देश मेटाउन सकिएन।');
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    const username = searchQuery.trim().replace(/^@/, '');
    if (!username) {
      setSearchError('खोज्न username लेख्नुहोस्।');
      setSearchResult(null);
      return;
    }
    setSearching(true);
    setSearchError('');
    setSearchResult(null);
    setStatusMsg('');
    try {
      const found = await findUserByUsername(username);
      if (!found) {
        setSearchError('यो username भएको प्रयोगकर्ता फेला परेन।');
      } else {
        setSearchResult(found);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'खोज्न सकिएन।');
    } finally {
      setSearching(false);
    }
  };

  const handleSendFriendRequest = async (target: UserProfile) => {
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    setStatusMsg('');
    setSearchError('');
    try {
      await sendFriendRequest(currentUser, target);
      setStatusMsg(`@${target.username} लाई फ्रेन्ड रिक्वेस्ट पठाइयो!`);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'रिक्वेस्ट पठाउन सकिएन।');
    }
  };

  const sendMessageToG = async (rawText: string) => {
    const text = rawText.trim();
    if (!currentUser || !text || gSending) return;
    setChatText('');
    setGSending(true);
    setInviteError('');
    const tempUserId = crypto.randomUUID();
    const sentAt = Date.now();
    setMessages((previous) =>
      [
        ...previous,
        {
          id: tempUserId,
          senderUid: currentUser.uid,
          senderName: currentUser.displayName || 'तपाईं',
          participants: [currentUser.uid, KHELGHAR_CONTACT.uid],
          text,
          createdAt: sentAt,
          inviteRoomId: '',
          inviteGameType: '',
        },
      ].slice(-80)
    );
    setTimeout(() => {
      const feed = feedRef.current;
      if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
    }, 40);
    try {
      const childToken = sessionStorage.getItem('gchautari.childSession') || '';
      const activeMode = childMode ? 'child' : gMode;
      const response = await fetch(apiUrl('/api/g/chat'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          ...(getCloudflareAccessToken() ? { Authorization: `Bearer ${getCloudflareAccessToken()}` } : {}),
          ...(childToken ? { 'x-child-session': childToken } : {}),
        },
        body: JSON.stringify({ text, mode: activeMode }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `G सन्देश पठाउन सकिएन (HTTP ${response.status})।`);
      if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('G बाट उत्तर आएन। फेरि प्रयास गर्नुहोस्।');
      const suggestedGameType = GAMES_CATALOG.some((g) => g.id === data.suggestedGame)
        ? (data.suggestedGame as GameType)
        : undefined;
      const replyId = crypto.randomUUID();
      setMessages((previous) =>
        [
          ...previous,
          {
            id: replyId,
            senderUid: 'khelghar-ai',
            senderName: 'G',
            participants: [currentUser.uid, KHELGHAR_CONTACT.uid],
            text: data.reply,
            createdAt: Date.now(),
            inviteRoomId: '',
            inviteGameType: '',
            ...(suggestedGameType ? { suggestedGameType } : {}),
          },
        ].slice(-80)
      );
      setTimeout(() => {
        const feed = feedRef.current;
        if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
      }, 60);
    } catch (err) {
      setMessages((previous) => previous.filter((m) => m.id !== tempUserId));
      setChatText(text);
      setInviteError(err instanceof Error ? err.message : 'G सँग कुरा गर्न सकिएन।');
    } finally {
      setGSending(false);
    }
  };

  const openGMemory = async () => {
    setGMemoryOpen(true);
    setGMemoryLoading(true);
    setGMemoryError('');
    try {
      const data = await getGAIMemory(childMode ? 'child' : gMode);
      setGMemoryNotes(Array.isArray(data.notes) ? data.notes : []);
      setGMemoryConsent(Boolean(data.memoryConsent));
    } catch (err) {
      setGMemoryError(err instanceof Error ? err.message : 'स्मृति लोड गर्न सकिएन।');
    } finally {
      setGMemoryLoading(false);
    }
  };

  const handleDeleteGMemoryNote = async (index: number) => {
    setGMemoryError('');
    try {
      const next = await deleteGAIMemoryNote(index, childMode ? 'child' : gMode);
      setGMemoryNotes(next);
    } catch (err) {
      setGMemoryError(err instanceof Error ? err.message : 'हटाउन सकिएन।');
    }
  };

  const handleClearAllGMemory = async () => {
    setGMemoryError('');
    try {
      await clearGAIMemory(childMode ? 'child' : gMode);
      setGMemoryNotes([]);
    } catch (err) {
      setGMemoryError(err instanceof Error ? err.message : 'सबै हटाउन सकिएन।');
    }
  };

  const handleClearGChat = async () => {
    if (clearingGChat || gSending) return;
    setClearingGChat(true);
    setInviteError('');
    stopGSpeech();
    setGSpeakingId(null);
    try {
      await clearGChatHistory(childMode ? 'child' : gMode);
      setMessages([]);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'नयाँ च्याट सुरु गर्न सकिएन।');
    } finally {
      setClearingGChat(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !activeFriend || !chatText.trim() || gSending) return;
    triggerHaptic('light');
    const text = chatText;
    if (activeFriend.uid === KHELGHAR_CONTACT.uid) {
      await sendMessageToG(text);
      return;
    }
    const chatId = [currentUser.uid, activeFriend.uid].sort().join('_');
    if (typingSendTimerRef.current) clearTimeout(typingSendTimerRef.current);
    if (typingSentStateRef.current) {
      sendChatTypingSignal(chatId, false);
      typingSentStateRef.current = false;
    }
    const replyPayload = replyingTo || undefined;
    setChatText('');
    setReplyingTo(null);
    try {
      await sendChatMessage({
        sender: currentUser,
        recipientUid: activeFriend.uid,
        text,
        replyTo: replyPayload,
      });
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'सन्देश पठाउन सकिएन।');
    }
  };

  const handleSendChatFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentUser || !activeFriend || sendingFile) return;
    if (file.size > 50 * 1024 * 1024) {
      setInviteError('फाइलको अधिकतम आकार ५० MB हो।');
      return;
    }
    setSendingFile(true);
    setInviteError('');
    const replyPayload = replyingTo || undefined;
    setReplyingTo(null);
    try {
      await sendPrivateChatFile({ sender: currentUser, recipientUid: activeFriend.uid, file, replyTo: replyPayload });
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'फाइल पठाउन सकिएन।');
    } finally {
      setSendingFile(false);
    }
  };

  const cancelVoiceRecording = () => {
    triggerHaptic('light');
    const rec = recorderRef.current;
    if (rec) {
      rec.onstop = null;
      if (rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {}
      }
      recorderRef.current = null;
    }
    recorderStreamRef.current?.getTracks().forEach((t) => t.stop());
    recorderStreamRef.current = null;
    voiceChunksRef.current = [];
    setIsRecordingVoice(false);
  };

  const handleVoiceMessage = async () => {
    if (!isRecordingVoice) {
      if (!currentUser || !activeFriend || sendingFile) return;
      triggerHaptic('medium');
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
          throw new Error('यो उपकरणमा Voice Message सुविधा उपलब्ध छैन।');
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) =>
          MediaRecorder.isTypeSupported(type)
        );
        const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        voiceChunksRef.current = [];
        recorderStreamRef.current = stream;
        recorderRef.current = recorder;
        recorder.ondataavailable = (event) => {
          if (event.data.size) voiceChunksRef.current.push(event.data);
        };
        recorder.onstop = async () => {
          const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          stream.getTracks().forEach((track) => track.stop());
          recorderStreamRef.current = null;
          recorderRef.current = null;
          setIsRecordingVoice(false);
          if (!blob.size || !currentUser || !activeFriend) return;
          const extension = blob.type.includes('mp4') ? 'm4a' : 'webm';
          const voiceFile = new File([blob], 'voice-message-' + Date.now() + '.' + extension, {
            type: blob.type || 'audio/webm',
          });
          setVoicePreview(voiceFile);
          setInviteError('');
        };
        recorder.start();
        setInviteError('');
        setIsRecordingVoice(true);
      } catch (err) {
        recorderStreamRef.current?.getTracks().forEach((track) => track.stop());
        recorderStreamRef.current = null;
        setInviteError(err instanceof Error ? err.message : 'माइक्रोफोन खोल्न अनुमति दिनुहोस्।');
      }
      return;
    }
    triggerHaptic('medium');
    recorderRef.current?.stop();
  };

  const handleSendVoicePreview = async () => {
    if (!voicePreview || !currentUser || !activeFriend || sendingFile) return;
    triggerHaptic('success');
    setSendingFile(true);
    setInviteError('');
    const replyPayload = replyingTo || undefined;
    setReplyingTo(null);
    try {
      await sendPrivateChatFile({ sender: currentUser, recipientUid: activeFriend.uid, file: voicePreview, replyTo: replyPayload });
      setVoicePreview(null);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Voice Message पठाउन सकिएन।');
    } finally {
      setSendingFile(false);
    }
  };

  const handleInviteFriendToGame = async (gameType: GameType) => {
    if (!currentUser || !activeFriend || inviting) return;
    const invitingIntoWaitingGroup =
      activeRoom?.status === 'waiting' && activeRoom.playerUids.includes(currentUser?.uid || '');
    if (hasUnresolvedRoom && !invitingIntoWaitingGroup) {
      setInviteError('तपाईंको एउटा खेल अझै चालु वा रोकिएको छ — पहिले त्यसलाई समाप्त वा खारेज गर्नुहोस्।');
      setShowInvitePicker(false);
      return;
    }
    setInviting(true);
    setInviteError('');
    try {
      const freshFriend = await getUserProfile(activeFriend.uid);
      if (!freshFriend) {
        setInviteError(`${activeFriend.displayName} अहिले उपलब्ध हुनुहुन्न।`);
        setShowInvitePicker(false);
        return;
      }
      setShowInvitePicker(false);

      if (invitingIntoWaitingGroup && activeRoom) {
        if (activeRoom.players.length >= activeRoom.maxPlayers) {
          setInviteError('Group Room का सबै सिट भरिएका छन्।');
          return;
        }
        const res = await sendLiveGameChallenge({
          targetUid: freshFriend.uid,
          gameType: activeRoom.gameType,
          existingRoomId: activeRoom.id,
          requireInChat: true,
        });
        onStartOutgoingChallenge(res.room, freshFriend, true);
        setInviteError('');
        setStatusMsg(`${freshFriend.displayName} लाई Group Room मा बोलाइयो।`);
        return;
      }

      const baseState = buildInitialGameState(gameType);
      const res = await sendLiveGameChallenge({
        targetUid: freshFriend.uid,
        gameType,
        gameState: baseState,
        requireInChat: true,
      });
      const invitedRoom = res.room;
      const inviteExpiresAtMs = Number((invitedRoom.gameState as any)?._invite?.expiresAtMs || Date.now() + 45_000);
      try {
        localStorage.setItem(
          'khelghar.outgoingChallenge',
          JSON.stringify({
            roomId: invitedRoom.id,
            gameType,
            targetUser: freshFriend,
            expiresAtMs: inviteExpiresAtMs,
          })
        );
      } catch {}

      onStartOutgoingChallenge(invitedRoom, freshFriend);
      onClose();
    } catch (err) {
      try {
        localStorage.removeItem('khelghar.outgoingChallenge');
      } catch {}
      setInviteError(err instanceof Error ? err.message : 'अनुरोध पठाउन सकिएन।');
    } finally {
      setInviting(false);
    }
  };

  const handleAddKhelgharToCurrentGroup = async () => {
    if (!activeRoom || activeRoom.status !== 'waiting' || activeRoom.maxPlayers <= 2 || inviting) return;
    if (activeRoom.players.some((player) => player.uid === 'khelghar-ai')) {
      setStatusMsg('G पहिले नै Group Room मा छ।');
      return;
    }
    if (activeRoom.players.length >= activeRoom.maxPlayers) {
      setInviteError('Group Room का सबै सिट भरिएका छन्।');
      return;
    }
    setInviting(true);
    setInviteError('');
    try {
      const updated = await addKhelgharToGroupRoom(activeRoom.id);
      setStatusMsg('G Group Room मा जोडियो।');
      onEnterRoom(updated);
    } catch (error) {
      setInviteError(error instanceof Error ? error.message : 'G जोड्न सकिएन।');
    } finally {
      setInviting(false);
    }
  };

  const handleInviteFriendToCurrentGroup = async (friend: UserProfile) => {
    if (!currentUser || !activeRoom || activeRoom.status !== 'waiting' || inviting) return;
    if (!isUserOnline(friend, nowTick)) {
      setInviteError(`${friend.displayName} अहिले अफलाइन हुनुहुन्छ।`);
      return;
    }
    if (activeRoom.players.length >= activeRoom.maxPlayers) {
      setInviteError('Group Room का सबै सिट भरिएका छन्।');
      return;
    }
    setInviting(true);
    setInviteError('');
    try {
      const fresh = await getUserProfile(friend.uid);
      if (!fresh) throw new Error('साथी उपलब्ध हुनुहुन्न।');
      const res = await sendLiveGameChallenge({
        targetUid: fresh.uid,
        gameType: activeRoom.gameType,
        existingRoomId: activeRoom.id,
        requireInChat: false,
      });
      onStartOutgoingChallenge(res.room, fresh, true);
      setStatusMsg(`${fresh.displayName} लाई लाइभ निमन्त्रणा पठाइयो।`);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'निमन्त्रणा पठाउन सकिएन।');
    } finally {
      setInviting(false);
    }
  };

  const handleJoinInviteFromChat = async (roomId: string) => {
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    if (hasUnresolvedRoom) {
      setInviteError('पहिले चालु वा रोकिएको खेल समाप्त वा खारेज गर्नुहोस्।');
      return;
    }
    try {
      const room = await joinGameRoomByCode(roomId, currentUser);
      onEnterRoom(room);
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'रुममा जोडिन सकिएन।');
    }
  };

  useEffect(() => {
    if (qrOpenSignal > 0 && currentUser) {
      setQrInitialTab('my_qr');
      setShowQrModal(true);
    }
  }, [qrOpenSignal, currentUser?.uid]);

  useEffect(() => {
    if (!pendingAddUsername || !currentUser) return;
    const uname = pendingAddUsername.trim().replace(/^@/, '');
    if (!uname) {
      onClearPendingAddUsername?.();
      return;
    }
    setTab('friends');
    setSearchQuery(uname);
    setSearching(true);
    setSearchError('');
    setSearchResult(null);
    void findUserByUsername(uname)
      .then((found) => {
        if (found) setSearchResult(found);
        else setSearchError(`@${uname} प्रयोगकर्ता फेला परेन।`);
      })
      .catch(() => setSearchError('प्रयोगकर्ता खोज्न सकिएन।'))
      .finally(() => {
        setSearching(false);
        onClearPendingAddUsername?.();
      });
  }, [pendingAddUsername, currentUser?.uid]);

  useEffect(() => {
    setShowAttachMenu(false);
  }, [activeFriend?.uid, tab]);

  useEffect(() => {
    if (!activeLiveLoc) return;
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      if (Date.now() >= activeLiveLoc.expiresAt) {
        setActiveLiveLoc(null);
        return;
      }
      try {
        const fix = await requestRealLocationFix();
        if (cancelled) return;
        const res = await updateLiveLocation(activeLiveLoc.locationId, {
          chatId: activeLiveLoc.chatId,
          peerUid: activeLiveLoc.peerUid,
          expiresAt: activeLiveLoc.expiresAt,
          ...fix,
        });
        if (res.stopped) setActiveLiveLoc(null);
      } catch {
        // Retry on next interval cleanly
      }
    };
    const timer = setInterval(() => void tick(), 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeLiveLoc]);

  const handleShareLocation = async (liveMinutes: number) => {
    if (!currentUser || !activeFriend || activeFriend.uid === KHELGHAR_CONTACT.uid || sendingLocation) return;
    if (appFeatures?.locationShareEnabled === false) {
      setInviteError('Location पठाउने सुविधा अहिले Admin द्वारा बन्द गरिएको छ।');
      return;
    }
    setShowAttachMenu(false);
    setSendingLocation(true);
    setInviteError('');
    try {
      const fix = await requestRealLocationFix();
      const chatId = [currentUser.uid, activeFriend.uid].sort().join('_');
      const res = await shareLocationMessage({
        chatId,
        peerUid: activeFriend.uid,
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        liveMinutes,
      });
      if (liveMinutes > 0) {
        setActiveLiveLoc({
          locationId: res.locationId,
          chatId,
          peerUid: activeFriend.uid,
          expiresAt: res.payload.expiresAt,
        });
        setStatusMsg(`Live Location (${liveMinutes} मिनेट) साझा गरियो!`);
      } else {
        setStatusMsg('वास्तविक स्थान (Location) पठाइयो!');
      }
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Location पठाउन सकिएन।');
    } finally {
      setSendingLocation(false);
    }
  };

  const handleStopActiveLiveLocation = async (locationId: string) => {
    try {
      const chatId = currentUser && activeFriend ? [currentUser.uid, activeFriend.uid].sort().join('_') : '';
      await stopLiveLocation(locationId, chatId && activeFriend ? { chatId, peerUid: activeFriend.uid } : undefined);
      setActiveLiveLoc((cur) => (cur?.locationId === locationId ? null : cur));
      setStatusMsg('Live Location साझा गर्न रोकियो।');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'रोक्न सकिएन।');
    }
  };

  const handleSaveBookmarkFromMessage = async (m: ChatMessage, content: string, payloadKind: string) => {
    if (!currentUser || !activeFriend) return;
    const chatId = activeFriend.uid === KHELGHAR_CONTACT.uid ? 'g_ai' : [currentUser.uid, activeFriend.uid].sort().join('_');
    const sourceSenderName = m.senderUid === currentUser.uid ? currentUser.displayName : activeFriend.displayName;
    setActiveMessageId(null);
    try {
      await saveMessageBookmark({
        chatId,
        sourceSenderName,
        content: content.slice(0, 1000),
        payloadKind,
      });
      setStatusMsg('📌 सन्देश Saved Messages मा सुरक्षित गरियो।');
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'सन्देश सेभ गर्न सकिएन।');
    }
  };

  void handleAddKhelgharToCurrentGroup;

  return (
    <>
      {currentUser && !childMode && (
        <Suspense fallback={null}>
          <PrivateCall
            key={'global-call-manager-' + currentUser.uid}
            currentUser={currentUser}
            friends={callableContacts}
            resolveFriendProfile={getUserProfile}
            backgroundOnly
            appFeatures={appFeatures}
          />
        </Suspense>
      )}

      {isOpen && (
        <div className="gchautari-social-overlay chautari-canopy-bg fixed inset-0 z-[55] flex w-full max-w-full justify-end overflow-hidden bg-[#0A1420]">
          {!currentUser && (
            <main className="chautari-canopy-bg absolute inset-0 z-[100] flex min-h-0 flex-col overflow-y-auto text-white">
              <section className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 py-10 text-center">
                <div className="relative mx-auto mb-6 w-fit">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-5 rounded-full bg-gradient-to-tr from-emerald-500/25 via-cyan-400/20 to-amber-400/20 blur-2xl"
                  />
                  <ChautariLogo size="xl" className="relative shadow-2xl ring-1 ring-emerald-300/35" />
                </div>
                <p className="mb-1.5 text-[11px] font-semibold tracking-[0.26em] text-emerald-300/85">नेपाली चौतारी</p>
                <h2 className="font-display text-3xl font-black tracking-tight text-white">G CHAUTARI</h2>
                <p className="mx-auto mt-3 max-w-xs text-sm leading-6 text-slate-300">
                  आफ्ना मान्छेहरूसँग नजिक रहने रमाइलो चौतारी — गफगाफ, कल, रमाइलो र साथ।
                </p>
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="chautari-btn-primary mt-8 w-full max-w-xs cursor-pointer rounded-2xl py-4 text-sm font-bold tracking-wide shadow-lg shadow-emerald-500/20"
                >
                  सुरु गर्नुहोस् · Login / Create Account
                </button>
              </section>
            </main>
          )}

          {showDeleteConfirm &&
            createPortal(
              <div
                className="fixed inset-0 z-[11000] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-label="च्याट इतिहास मेटाउने पुष्टि"
              >
                <div className="animate-sheet-up w-full max-w-md rounded-t-3xl border border-rose-300/30 bg-[#17212D] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-2xl sm:p-4">
                  <h3 className="text-sm font-bold text-white">च्याट हिस्ट्री मेटाउने?</h3>
                  <p className="mt-2 text-xs leading-5 text-white/70">
                    यो च्याटको इतिहास तपाईंको खाताबाट मात्र हट्छ। अर्को व्यक्तिको च्याटमा असर पर्दैन।
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={deletingChat}
                      onClick={() => setShowDeleteConfirm(false)}
                      className="h-11 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white"
                    >
                      रद्द गर्नुहोस्
                    </button>
                    <button
                      type="button"
                      disabled={deletingChat}
                      onClick={() => {
                        triggerHaptic('heavy');
                        setShowDeleteConfirm(false);
                        void handleDeleteChatHistory();
                      }}
                      className="h-11 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {deletingChat ? 'हटाउँदै…' : 'मेटाउनुहोस्'}
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )}

          {lightboxImage &&
            createPortal(
              <div
                className="fixed inset-0 z-[12500] flex flex-col bg-black/95 p-3 pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))]"
                role="dialog"
                aria-modal="true"
                aria-label="फोटो पूर्वावलोकन"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setLightboxImage(null);
                }}
              >
                <div className="flex items-center justify-between px-1 pb-3">
                  <span className="truncate text-xs font-medium text-slate-300">{lightboxImage.name}</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={lightboxImage.url}
                      download={lightboxImage.name}
                      className="flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      <Download className="h-4 w-4" />
                      <span>Save</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setLightboxImage(null)}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                      aria-label="बन्द गर्नुहोस्"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                <div className="flex min-h-0 flex-1 items-center justify-center">
                  <img
                    src={lightboxImage.url}
                    alt={lightboxImage.name}
                    className="max-h-full max-w-full rounded-xl object-contain"
                  />
                </div>
              </div>,
              document.body
            )}

          {showBlockConfirm &&
            activeFriend &&
            createPortal(
              <div
                className="fixed inset-0 z-[11000] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-label="प्रयोगकर्ता ब्लक पुष्टि"
              >
                <div className="animate-sheet-up w-full max-w-md rounded-t-3xl border border-rose-400/30 bg-[#141E2B] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-2xl sm:p-4">
                  <h3 className="text-sm font-bold text-white">{activeFriend.displayName} लाई ब्लक गर्ने?</h3>
                  <p className="mt-2 text-xs leading-5 text-slate-300">
                    ब्लक गरिएपछि यो व्यक्तिले तपाईंलाई सन्देश, कल वा खेल निमन्त्रणा पठाउन सक्नेछैन। पछि Profile Settings
                    बाट Unblock गर्न मिल्छ।
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={blockingUser}
                      onClick={() => setShowBlockConfirm(false)}
                      className="h-11 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white"
                    >
                      रद्द गर्नुहोस्
                    </button>
                    <button
                      type="button"
                      disabled={blockingUser}
                      onClick={() => {
                        triggerHaptic('heavy');
                        void handleBlockActiveFriend();
                      }}
                      className="h-11 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {blockingUser ? 'ब्लक हुँदैछ…' : 'ब्लक गर्नुहोस्'}
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )}

          {showReportModal &&
            activeFriend &&
            createPortal(
              <div
                className="fixed inset-0 z-[11000] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-label="प्रयोगकर्ता रिपोर्ट गर्नुहोस्"
              >
                <form
                  onSubmit={handleReportActiveFriend}
                  className="animate-sheet-up w-full max-w-md space-y-3 rounded-t-3xl border border-amber-400/30 bg-[#141E2B] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-2xl sm:p-4"
                >
                  <h3 className="text-sm font-bold text-white">{activeFriend.displayName} लाई रिपोर्ट गर्नुहोस्</h3>
                  <select
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value as any)}
                    className="w-full rounded-xl border border-white/15 bg-[#0E141B] px-3 py-2.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="harassment">दुर्व्यवहार / धम्की (Harassment)</option>
                    <option value="spam">स्प्याम / अनावश्यक सन्देश (Spam)</option>
                    <option value="inappropriate">अनुचित सामग्री (Inappropriate Content)</option>
                    <option value="other">अन्य कारण</option>
                  </select>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={reportDetails}
                    onChange={(e) => setReportDetails(e.target.value)}
                    placeholder="थप विवरण लेख्नुहोस् (ऐच्छिक)…"
                    className="w-full rounded-xl border border-white/15 bg-[#0E141B] p-3 text-xs text-white placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={reportingUser}
                      onClick={() => setShowReportModal(false)}
                      className="h-11 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white"
                    >
                      रद्द गर्नुहोस्
                    </button>
                    <button
                      type="submit"
                      disabled={reportingUser}
                      className="h-11 rounded-xl bg-amber-600 px-3 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {reportingUser ? 'पठाउँदै…' : 'रिपोर्ट पठाउनुहोस्'}
                    </button>
                  </div>
                </form>
              </div>,
              document.body
            )}

          <div className="gchautari-social-panel chautari-canopy-bg flex h-full min-h-0 w-full min-w-0 max-w-none flex-col overflow-hidden bg-[#0A1420]">
            {/* Messenger / WhatsApp Header */}
            <header className="chautari-topbar sticky top-0 z-30 flex w-full min-w-0 shrink-0 items-center justify-between gap-2 px-3 py-2.5">
              {currentUser && tab !== 'chat' && headerSearchOpen ? (
                <form onSubmit={handleSearch} className="flex w-full min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setHeaderSearchOpen(false);
                      setSearchQuery('');
                      setSearchResult(null);
                      setSearchError('');
                    }}
                    aria-label="खोज बन्द गर्नुहोस्"
                    className="chautari-btn-icon -ml-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-100"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={headerSearchInputRef}
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (!e.target.value.trim()) {
                          setSearchResult(null);
                          setSearchError('');
                        }
                      }}
                      placeholder="साथी वा @username खोज्नुहोस्…"
                      className={`h-10 w-full rounded-full border border-white/10 bg-[#1A2431] pl-9 text-sm text-white placeholder:text-slate-400 focus:border-emerald-400/50 focus:outline-none ${
                        searchQuery ? 'pr-20' : 'pr-11'
                      }`}
                    />
                    <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSearchResult(null);
                            setSearchError('');
                            headerSearchInputRef.current?.focus();
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white"
                          aria-label="खोज खाली गर्नुहोस्"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setQrInitialTab('my_qr');
                          setShowQrModal(true);
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-emerald-300 hover:bg-emerald-500/15"
                        aria-label="QR कोडबाट साथी थप्नुहोस्"
                        title="QR कोड"
                      >
                        <QrCode className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {searchQuery.trim() && (
                    <button
                      type="submit"
                      disabled={searching}
                      className="h-10 shrink-0 rounded-full bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {searching ? '…' : 'खोज'}
                    </button>
                  )}
                </form>
              ) : (
                <>
                  <div className="flex min-w-0 items-center gap-2">
                    {tab === 'chat' && !childMode && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setTab('friends');
                        }}
                        aria-label="साथी सूचीमा फर्कनुहोस्"
                        className="chautari-btn-icon -ml-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-100"
                      >
                        <ArrowLeft className="h-5 w-5" />
                      </button>
                    )}
                    {tab !== 'chat' ? (
                      <ChautariLogo size="md" />
                    ) : activeFriend ? (
                      <div className="relative shrink-0">
                        <AvatarBadge
                          user={activeFriend}
                          sizeClass="h-10 w-10"
                          isAi={activeFriend.uid === KHELGHAR_CONTACT.uid}
                        />
                        <span
                          className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[#141E2B] ${
                            activeFriend.uid === KHELGHAR_CONTACT.uid || isUserOnline(activeFriend, nowTick)
                              ? 'bg-emerald-400'
                              : 'bg-zinc-500'
                          }`}
                        />
                      </div>
                    ) : null}

                    <div className="min-w-0">
                      <h2 className="truncate text-[16px] font-bold leading-tight text-white">
                        {tab === 'chat' && activeFriend ? activeFriend.displayName : 'G CHAUTARI'}
                      </h2>
                      {tab !== 'chat' ? (
                        <p className="text-[11px] font-medium text-emerald-300/75">Messages · Calls · G</p>
                      ) : activeFriend ? (
                        <p
                          className={`flex items-center gap-1 truncate text-[11px] font-medium ${
                            activeFriend.uid === KHELGHAR_CONTACT.uid
                              ? 'text-violet-300'
                              : peerTyping || isUserOnline(activeFriend, nowTick)
                                ? 'text-emerald-300'
                                : 'text-slate-400'
                          }`}
                        >
                          {activeFriend.uid === KHELGHAR_CONTACT.uid ? (
                            childMode || gMode === 'child'
                              ? 'बच्चा मोड · सधैँ उपलब्ध'
                              : 'AI साथी · सधैँ उपलब्ध'
                          ) : (
                            <>
                              <span className="truncate">
                                {peerTyping ? 'लेख्दै हुनुहुन्छ…' : formatLastSeen(activeFriend, nowTick)}
                              </span>
                              {e2eeInfo.enabled && (
                                <span
                                  title={
                                    e2eeInfo.peerFingerprint
                                      ? `End-to-End Encrypted · सुरक्षा कोड: ${formatSafetyCode(e2eeInfo.peerFingerprint)}`
                                      : 'End-to-End Encrypted'
                                  }
                                  className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-emerald-300/85"
                                >
                                  <Lock className="h-2.5 w-2.5" />
                                </span>
                              )}
                              {!e2eeInfo.enabled && e2eeInfo.recoveryNeeded && (
                                <button
                                  type="button"
                                  onClick={onOpenProfile}
                                  className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-300"
                                  title="Settings > गोपनीयता मा गएर E2EE साँचो Restore गर्नुहोस्"
                                >
                                  Key Restore
                                </button>
                              )}
                            </>
                          )}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {currentUser && tab !== 'chat' && (
                      <>
                        {/* Unified Search + QR trigger inside top header */}
                        <div className="flex h-10 items-center rounded-full border border-white/10 bg-white/[0.06] p-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              setHeaderSearchOpen(true);
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-100 hover:bg-white/10"
                            aria-label="साथी वा @username खोज्नुहोस्"
                            title="खोज्नुहोस्"
                          >
                            <Search className="h-4 w-4" />
                          </button>
                          <span className="h-4 w-px bg-white/15" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic('light');
                              setQrInitialTab('my_qr');
                              setShowQrModal(true);
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-full text-emerald-300 hover:bg-emerald-500/15"
                            aria-label="QR कोडबाट साथी थप्नुहोस्"
                            title="QR कोड"
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            setProductivityTab('saved');
                            setShowProductivityModal(true);
                          }}
                          className="chautari-btn-icon flex h-10 w-10 items-center justify-center rounded-full text-cyan-300"
                          aria-label="Saved Messages र Reminders"
                          title="Saved, Auto-Send & Events"
                        >
                          <Bookmark className="h-4.5 w-4.5" />
                        </button>
                      </>
                    )}
                    {currentUser && (
                      <div className={tab === 'chat' ? 'hidden' : 'contents'}>
                        <Suspense fallback={null}>
                          <NotificationsCenter
                            currentUser={currentUser}
                            onOpenNotification={async (item: AppNotification) => {
                              if (item.type === 'group_invite') {
                                onOpenGroupRooms?.();
                                return;
                              }
                              if (item.type === 'friend_request') {
                                setTab('friends');
                                setStatusMsg('नयाँ साथी अनुरोध आएको छ।');
                                return;
                              }
                              if (item.type === 'event_reminder') {
                                setProductivityTab('events');
                                setShowProductivityModal(true);
                                return;
                              }
                              if (item.type === 'admin_broadcast') {
                                setStatusMsg(item.body || item.title);
                                return;
                              }
                              const uid = item.actorUid;
                              if (uid) {
                                const friend = await getUserProfile(uid).catch(() => null);
                                if (friend) {
                                  setActiveFriend(friend);
                                  setTab('chat');
                                }
                              }
                            }}
                          />
                        </Suspense>
                      </div>
                    )}
                    {tab !== 'chat' && (
                      <div ref={profileMenuRef} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('light');
                            if (!currentUser || childMode) {
                              onOpenProfile();
                            } else {
                              setShowProfileMenu((v) => !v);
                            }
                          }}
                          className={`flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 ${
                            !childMode && (chautariStatus.myGroup?.items.length || 0) > 0
                              ? 'bg-gradient-to-tr from-emerald-400 via-teal-300 to-amber-400 p-[2.5px] shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                              : 'overflow-hidden border border-white/15 bg-white/[0.06]'
                          } text-slate-100`}
                          aria-label="प्रोफाइल र २४ घण्टे स्टेटस"
                          title="प्रोफाइल र स्टेटस"
                        >
                          {currentUser ? (
                            <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#141E2B]">
                              <AvatarBadge user={currentUser} sizeClass="h-full w-full" ringClass="" />
                            </div>
                          ) : (
                            <User className="h-5 w-5" />
                          )}
                        </button>
                        {currentUser && !childMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerHaptic('light');
                              setShowProfileMenu(false);
                              chautariStatus.openComposer();
                            }}
                            aria-label="नयाँ २४ घण्टे स्टेटस थप्नुहोस्"
                            title="नयाँ स्टेटस थप्नुहोस्"
                            className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#141E2B] bg-emerald-500 text-white shadow transition hover:bg-emerald-400"
                          >
                            <Plus className="h-3 w-3 stroke-[3]" />
                          </button>
                        )}
                        {showProfileMenu &&
                          currentUser &&
                          !childMode &&
                          createPortal(
                            <div
                              ref={profileMenuPortalRef}
                              className="fixed right-3 top-[4.25rem] z-[10000] w-60 rounded-2xl border border-white/15 bg-[#1B2532] p-1.5 shadow-2xl"
                            >
                              {(chautariStatus.myGroup?.items.length || 0) > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowProfileMenu(false);
                                    chautariStatus.openViewer(currentUser.uid);
                                  }}
                                  className="flex h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-semibold text-emerald-200 hover:bg-emerald-500/15"
                                >
                                  <span className="flex items-center gap-2.5">
                                    <Eye className="h-4 w-4 text-emerald-300" />
                                    मेरो स्टेटस हेर्नुहोस्
                                  </span>
                                  <span className="text-[11px] font-bold text-emerald-300">
                                    {chautariStatus.myGroup?.items.length}
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setShowProfileMenu(false);
                                  chautariStatus.openComposer();
                                }}
                                className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-amber-200 hover:bg-amber-500/15"
                              >
                                <Plus className="h-4 w-4 text-amber-300" />
                                नयाँ २४ घण्टे स्टेटस राख्नुहोस्
                              </button>
                              <div className="my-1 border-t border-white/10" />
                              <button
                                type="button"
                                onClick={() => {
                                  setShowProfileMenu(false);
                                  onOpenProfile();
                                }}
                                className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-slate-100 hover:bg-white/10"
                              >
                                <User className="h-4 w-4 text-cyan-300" />
                                प्रोफाइल र सेटिङ
                              </button>
                            </div>,
                            document.body
                          )}
                      </div>
                    )}

                {tab === 'chat' && activeFriend && activeFriend.uid === KHELGHAR_CONTACT.uid && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void openGMemory()}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
                      aria-label="G को स्मृति हेर्नुहोस्"
                      title="G स्मृति"
                    >
                      <Bookmark className="h-4 w-4" />
                    </button>
                    {messages.length > 0 && (
                      <button
                        type="button"
                        disabled={clearingGChat || gSending}
                        onClick={() => void handleClearGChat()}
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 disabled:opacity-40"
                        aria-label="नयाँ च्याट सुरु गर्नुहोस्"
                        title="नयाँ च्याट"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}

                {tab === 'chat' && activeFriend && activeFriend.uid !== KHELGHAR_CONTACT.uid && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowMusicBar((v) => !v)}
                      className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                        showMusicBar ? 'bg-orange-600/80 text-white' : 'text-slate-200 hover:bg-white/10'
                      }`}
                      aria-label="संगीत खोल्नुहोस्"
                      title="Music"
                    >
                      <Music2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (appFeatures?.callsEnabled === false) {
                          setInviteError('कल सुविधा अहिले Admin द्वारा अस्थायी रूपमा बन्द गरिएको छ।');
                          return;
                        }
                        triggerHaptic('medium');
                        window.dispatchEvent(
                          new CustomEvent('khelghar:start-call', { detail: { friendUid: activeFriend.uid, mode: 'audio' } })
                        );
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-full text-emerald-300 hover:bg-emerald-500/15 active:bg-emerald-500/25"
                      aria-label="आवाज कल गर्नुहोस्"
                      title="आवाज कल"
                    >
                      <Phone className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (appFeatures?.callsEnabled === false || appFeatures?.videoCallsEnabled === false) {
                          setInviteError('भिडियो कल सुविधा अहिले Admin द्वारा अस्थायी रूपमा बन्द गरिएको छ।');
                          return;
                        }
                        triggerHaptic('medium');
                        window.dispatchEvent(
                          new CustomEvent('khelghar:start-call', { detail: { friendUid: activeFriend.uid, mode: 'video' } })
                        );
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-full text-sky-300 hover:bg-sky-500/15 active:bg-sky-500/25"
                      aria-label="भिडियो कल गर्नुहोस्"
                      title="भिडियो कल"
                    >
                      <Video className="h-5 w-5" />
                    </button>
                    <div ref={chatMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setShowChatMenu((value) => !value)}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-slate-300 hover:bg-white/10"
                        aria-label="च्याट विकल्प"
                        aria-expanded={showChatMenu}
                      >
                        <MoreVertical className="h-5 w-5" />
                      </button>
                      {showChatMenu &&
                        createPortal(
                          <div
                            ref={chatMenuPortalRef}
                            className="fixed right-3 top-[4.25rem] z-[10000] w-56 rounded-2xl border border-white/15 bg-[#1B2532] p-1.5 shadow-2xl"
                          >
                            <button
                              type="button"
                              disabled={
                                inviting ||
                                (hasUnresolvedRoom &&
                                  !(activeRoom?.status === 'waiting' && activeRoom.playerUids.includes(currentUser?.uid || '')))
                              }
                              onClick={() => {
                                setShowChatMenu(false);
                                setInviteError('');
                                if (selectedGame) void handleInviteFriendToGame(selectedGame);
                                else setShowInvitePicker((value) => !value);
                              }}
                              className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-emerald-200 hover:bg-emerald-500/15 disabled:opacity-50"
                            >
                              <Gamepad2 className="h-4 w-4" />
                              खेल अनुरोध
                            </button>
                            {wallpapers.length > 0 && onSelectRoomWallpaper && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowChatMenu(false);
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
                              disabled={deletingChat}
                              onClick={() => {
                                setShowChatMenu(false);
                                setShowDeleteConfirm(true);
                              }}
                              className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" />
                              {deletingChat ? 'हटाउँदै…' : 'च्याट हिस्ट्री मेटाउनुहोस्'}
                            </button>
                            <button
                              type="button"
                              disabled={unfriendingUser}
                              onClick={() => {
                                setShowChatMenu(false);
                                void handleUnfriendActiveFriend();
                              }}
                              className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-amber-200 hover:bg-amber-500/15 disabled:opacity-50"
                            >
                              <UserMinus className="h-4 w-4" />
                              साथी हटाउनुहोस् (Unfriend)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowChatMenu(false);
                                setShowBlockConfirm(true);
                              }}
                              className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-rose-200 hover:bg-rose-500/15"
                            >
                              <ShieldBan className="h-4 w-4" />
                              ब्लक गर्नुहोस् (Block)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowChatMenu(false);
                                setShowReportModal(true);
                              }}
                              className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-rose-200 hover:bg-rose-500/15"
                            >
                              <Flag className="h-4 w-4" />
                              रिपोर्ट गर्नुहोस् (Report)
                            </button>
                          </div>,
                          document.body
                        )}
                    </div>
                  </div>
                )}
                  </div>
                </>
              )}
            </header>

            {/* Fixed Daily Nepali Clock, Date, Greeting & Live Local Weather right below Header */}
            {currentUser && tab !== 'chat' && (
              <ChautariTodayWidget
                displayName={currentUser.displayName}
                onRequestGpsCoords={requestRealLocationFix}
              />
            )}

            {/* Main Drawer Body (scrollable friend list in center) */}
            <div
              className={
                tab === 'chat'
                  ? 'animate-chat-enter flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden px-2.5 pb-2.5 pt-2'
                  : 'animate-friends-enter min-h-0 w-full min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 py-3'
              }
            >
              {!currentUser ? null : tab === 'friends' ? (
                <>
                  {!childMode && chautariStatus.modalState && (
                    <ChautariStatusModals
                      {...chautariStatus.modalState}
                      onReplyToStatus={(friendUid, quoteText) => {
                        const target = friends.find((f) => f.uid === friendUid);
                        if (!target) return;
                        setActiveFriend(target);
                        setShowInvitePicker(false);
                        setShowKhelgharGamePicker(false);
                        setChatText(quoteText);
                        setTab('chat');
                      }}
                    />
                  )}
                  {searchError && <p className="px-1 text-xs text-rose-300">{searchError}</p>}
                  {inviteError && <p className="px-1 text-xs text-rose-300">{inviteError}</p>}
                  {statusMsg && <p className="px-1 text-xs text-emerald-300">{statusMsg}</p>}
                  {activeRoom?.status === 'waiting' && (
                    <p className="rounded-xl border border-emerald-500/25 bg-emerald-950/30 p-2.5 text-xs text-emerald-200">
                      🎮 Group Room · {activeRoom.players.length}/{activeRoom.maxPlayers} सिट भरिएका छन्। अनलाइन साथीलाई बोलाउनुहोस्।
                    </p>
                  )}

                  {searchResult && (
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-400/30 bg-[#172330] p-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <AvatarBadge user={searchResult} sizeClass="h-11 w-11" ringClass="" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-white">{searchResult.displayName}</div>
                          <div className="text-xs font-mono text-emerald-300">@{searchResult.username}</div>
                        </div>
                      </div>
                      {(() => {
                        const isSelf = searchResult.uid === currentUser.uid;
                        const isFriend = friends.some((friend) => friend.uid === searchResult.uid);
                        const isPending = outgoingRequests.some((request) => request.toUid === searchResult.uid);
                        return (
                          <button
                            type="button"
                            disabled={isSelf || isFriend || isPending}
                            onClick={() => void handleSendFriendRequest(searchResult)}
                            className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:bg-white/10 disabled:text-slate-400"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            <span>{isSelf ? 'तपाईं' : isFriend ? 'साथी' : isPending ? 'पठाइयो' : 'थप्नुहोस्'}</span>
                          </button>
                        );
                      })()}
                    </div>
                  )}

                  {/* Incoming Friend Requests */}
                  {incomingRequests.length > 0 && (
                    <div className="space-y-2 rounded-2xl border border-amber-400/20 bg-[#17212D] p-3">
                      <h3 className="text-xs font-semibold text-amber-200">
                        आएका फ्रेन्ड रिक्वेस्ट ({incomingRequests.length})
                      </h3>
                      {incomingRequests.map((req) => (
                        <div key={req.id} className="flex items-center justify-between gap-2 rounded-xl bg-black/25 p-2.5">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-white">{req.fromDisplayName}</div>
                            <div className="text-xs font-mono text-slate-400">@{req.fromUsername}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => respondFriendRequest(req.id, 'accepted')}
                              className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white"
                              title="स्वीकार गर्नुहोस्"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => respondFriendRequest(req.id, 'declined')}
                              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-rose-300"
                              title="अस्वीकार गर्नुहोस्"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Outgoing Pending */}
                  {outgoingRequests.length > 0 && (
                    <div className="space-y-1.5">
                      {outgoingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-[#151E29] px-3 py-2 text-xs"
                        >
                          <span className="truncate text-slate-300">
                            अनुरोध पठाइयो: {req.toDisplayName} (@{req.toUsername})
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFriendRequest(req.id)}
                            className="shrink-0 font-semibold text-rose-300 hover:underline"
                          >
                            रद्द
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Chat List */}
                  <div className="space-y-1">
                    {/* Pinned AI Companion Row */}
                    {!searchQuery.trim() && (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          triggerHaptic('light');
                          setActiveFriend(KHELGHAR_CONTACT);
                          setMessages([]);
                          setInviteError('');
                          setShowKhelgharGamePicker(false);
                          setTab('chat');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            triggerHaptic('light');
                            setActiveFriend(KHELGHAR_CONTACT);
                            setMessages([]);
                            setInviteError('');
                            setShowKhelgharGamePicker(false);
                            setTab('chat');
                          }
                        }}
                        className="flex min-h-[68px] cursor-pointer items-center gap-3 rounded-2xl px-2.5 py-2.5 transition hover:bg-white/[0.04] active:bg-white/[0.07]"
                      >
                        <div className="relative shrink-0">
                          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-500 text-lg font-black text-white shadow-md">
                            G
                          </div>
                          <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0E141B] bg-emerald-400" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[15px] font-semibold text-white">G</span>
                            <span className="text-[11px] font-semibold text-violet-300">AI साथी</span>
                          </div>
                          <p className="truncate text-[13px] text-slate-400">नेपाली गफ, आवाज कुराकानी र खेल</p>
                        </div>
                      </div>
                    )}

                    {!friendsLoaded && friends.length === 0 ? (
                      <div className="space-y-2 py-2" aria-label="साथी सूची लोड हुँदैछ">
                        {[0, 1, 2, 3].map((rowIdx) => (
                          <div key={rowIdx} className="flex min-h-[68px] items-center gap-3 rounded-2xl px-2.5 py-2.5">
                            <div className="skeleton-shimmer h-12 w-12 shrink-0 rounded-full" />
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="skeleton-shimmer h-3.5 w-32 rounded-full" />
                              <div className="skeleton-shimmer h-3 w-48 rounded-full" />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : friends.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        माथि @username खोजेर साथी थप्नुहोस्।
                      </p>
                    ) : filteredFriends.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-400">
                        तपाईंको सूचीमा "{searchQuery}" भेटिएन। "खोज्नुहोस्" थिचेर विश्वभर खोज्नुहोस्।
                      </p>
                    ) : (
                      filteredFriends.map((fr) => {
                        const online = isUserOnline(fr, nowTick);
                        const lastSeenText = formatLastSeen(fr, nowTick);
                        const friendStatusGrp = !childMode ? chautariStatus.statusByUid.get(fr.uid) : undefined;
                        const chatId = [currentUser?.uid || '', fr.uid].sort().join('_');
                        const latestThread = chatThreads.find((thread) => thread.id === chatId);
                        const timeLabel = formatShortThreadTime(latestThread?.lastMessageAt);
                        const preview = latestThread?.lastMessage
                          ? (latestThread.lastSenderUid === currentUser?.uid ? 'तपाईं: ' : '') + latestThread.lastMessage
                          : '@' + fr.username;
                        return (
                          <div
                            key={fr.uid}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              triggerHaptic('light');
                              setActiveFriend(fr);
                              setInviteError('');
                              setTab('chat');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                triggerHaptic('light');
                                setActiveFriend(fr);
                                setInviteError('');
                                setTab('chat');
                              }
                            }}
                            className="flex min-h-[72px] cursor-pointer items-center justify-between gap-3 rounded-2xl px-2.5 py-2.5 transition hover:bg-white/[0.04] active:bg-white/[0.07]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <div className="relative shrink-0">
                                {friendStatusGrp ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      triggerHaptic('light');
                                      chautariStatus.openViewer(fr.uid);
                                    }}
                                    aria-label={`${fr.displayName} को स्टेटस हेर्नुहोस्`}
                                    title="२४ घण्टे स्टेटस हेर्नुहोस्"
                                    className={`flex h-12 w-12 items-center justify-center rounded-full p-[2.5px] transition active:scale-95 ${
                                      friendStatusGrp.hasUnseen
                                        ? 'bg-gradient-to-tr from-emerald-400 via-cyan-300 to-amber-400 shadow-[0_0_10px_rgba(16,185,129,0.28)]'
                                        : 'bg-slate-500/55'
                                    }`}
                                  >
                                    <div className="flex h-full w-full items-center justify-center rounded-full bg-[#0A1420] p-[1.5px]">
                                      <AvatarBadge
                                        user={fr}
                                        sizeClass="h-full w-full"
                                        textClass="text-base"
                                        ringClass=""
                                      />
                                    </div>
                                  </button>
                                ) : (
                                  <AvatarBadge
                                    user={fr}
                                    sizeClass="h-12 w-12"
                                    textClass="text-base"
                                    ringClass="ring-1 ring-white/10"
                                  />
                                )}
                                <span
                                  className={`pointer-events-none absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0E141B] ${
                                    online ? 'bg-emerald-400' : 'bg-zinc-500'
                                  }`}
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[15px] font-semibold text-white">
                                    {fr.displayName}
                                  </span>
                                  {timeLabel && (
                                    <span
                                      className={`shrink-0 text-[11px] tabular-nums ${
                                        Number(latestThread?.unreadCount || 0) > 0
                                          ? 'font-semibold text-emerald-300'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {timeLabel}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] leading-tight">
                                  <span className={online ? 'font-semibold text-emerald-300' : 'text-slate-400'}>
                                    {lastSeenText}
                                  </span>
                                  {friendStatusGrp && (
                                    <span
                                      className={
                                        friendStatusGrp.hasUnseen ? 'font-semibold text-amber-300' : 'text-slate-500'
                                      }
                                    >
                                      · {friendStatusGrp.hasUnseen ? 'नयाँ स्टेटस' : 'स्टेटस'}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex items-center justify-between gap-2">
                                  <p className="truncate text-[12.5px] text-slate-400">{preview}</p>
                                  {Number(latestThread?.unreadCount || 0) > 0 && (
                                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[11px] font-black text-white">
                                      {Number(latestThread?.unreadCount) > 99 ? '99+' : latestThread?.unreadCount}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            {activeRoom?.status === 'waiting' && online && !activeRoom.playerUids.includes(fr.uid) && (
                              <button
                                type="button"
                                disabled={inviting || activeRoom.players.length >= activeRoom.maxPlayers}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleInviteFriendToCurrentGroup(fr);
                                }}
                                className="h-9 shrink-0 rounded-full bg-emerald-600 px-3 text-[11px] font-bold text-white disabled:opacity-40"
                              >
                                {inviting ? '…' : 'बोलाउनुहोस्'}
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : tab === 'chat' ? (
                <div
                  className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden"
                  onTouchStart={(e) => {
                    if (childMode || e.touches.length !== 1) return;
                    const t = e.touches[0];
                    chatSwipeRef.current = { startX: t.clientX, startY: t.clientY, edge: t.clientX <= 44 };
                  }}
                  onTouchEnd={(e) => {
                    const swipe = chatSwipeRef.current;
                    chatSwipeRef.current = null;
                    if (!swipe || !swipe.edge || childMode || e.changedTouches.length !== 1) return;
                    const t = e.changedTouches[0];
                    const dx = t.clientX - swipe.startX;
                    const dy = Math.abs(t.clientY - swipe.startY);
                    if (dx > 64 && dy < 48) {
                      triggerHaptic('light');
                      setTab('friends');
                    }
                  }}
                  onTouchCancel={() => {
                    chatSwipeRef.current = null;
                  }}
                >
                  {!activeFriend ? (
                    <div className="rounded-xl border border-white/10 bg-black/25 p-4 text-xs text-slate-400">
                      साथी छानेर कुराकानी सुरु गर्नुहोस्।
                    </div>
                  ) : (
                    <>
                      {activeFriend.uid !== KHELGHAR_CONTACT.uid && (
                        <div className="relative z-[100] isolate space-y-1.5">
                          {inviteError && (
                            <div className="mb-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 p-2.5 text-xs text-rose-200">
                              {inviteError}
                            </div>
                          )}
                          {statusMsg && <div className="px-2 py-0.5 text-[11px] text-emerald-300">{statusMsg}</div>}
                          {showInvitePicker &&
                            createPortal(
                              <div
                                className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/65 p-0 backdrop-blur-sm sm:items-center sm:p-4"
                                role="dialog"
                                aria-modal="true"
                                aria-label="खेल छान्नुहोस्"
                              >
                                <button
                                  type="button"
                                  aria-label="बन्द गर्नुहोस्"
                                  className="absolute inset-0 h-full w-full cursor-default"
                                  onClick={() => setShowInvitePicker(false)}
                                />
                                <div className="animate-sheet-up relative z-[1] max-h-[75dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-emerald-300/25 bg-[#101B2A] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:max-w-sm sm:rounded-2xl sm:p-3.5">
                                  <div className="mb-2.5 flex items-center justify-between">
                                    <span className="text-sm font-bold text-white">खेल छान्नुहोस्</span>
                                    <button
                                      type="button"
                                      onClick={() => setShowInvitePicker(false)}
                                      className="rounded-lg px-3 py-1.5 text-xs text-white/75 hover:bg-white/10"
                                    >
                                      बन्द ✕
                                    </button>
                                  </div>
                                  <div className="mb-2.5 flex gap-1 overflow-x-auto pb-1">
                                    {[
                                      { id: 'all', label: 'सबै' },
                                      { id: 'nepali', label: 'नेपाली' },
                                      { id: 'board_cards', label: 'बोर्ड/तास' },
                                      { id: 'kids', label: 'केटाकेटी' },
                                    ].map((cat) => (
                                      <button
                                        key={cat.id}
                                        type="button"
                                        onClick={() => setGameFilterCategory(cat.id as 'all' | 'nepali' | 'board_cards' | 'kids')}
                                        className={`shrink-0 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                                          gameFilterCategory === cat.id
                                            ? 'bg-emerald-500 text-slate-950'
                                            : 'bg-white/10 text-slate-300 hover:bg-white/15'
                                        }`}
                                      >
                                        {cat.label}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="grid grid-cols-2 gap-2.5">
                                    {GAMES_CATALOG.filter(
                                      (g) => g.playerCounts.includes(2) && (gameFilterCategory === 'all' || g.category === gameFilterCategory)
                                    ).map((g) => (
                                      <button
                                        key={g.id}
                                        type="button"
                                        disabled={inviting}
                                        onClick={() => handleInviteFriendToGame(g.id)}
                                        className="group overflow-hidden rounded-2xl border border-white/10 bg-[#1B2A3C] text-left text-xs text-white transition hover:border-emerald-400/50 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                                      >
                                        <div className="h-20 w-full overflow-hidden bg-slate-900">
                                          <img src={g.image} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                                        </div>
                                        <div className="p-2.5">
                                          <div className="font-bold text-[13px] truncate">{g.titleNe}</div>
                                          <div className="text-[11px] text-emerald-300/80 truncate">{g.playersLabel}</div>
                                        </div>
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>,
                              document.body
                            )}
                        </div>
                      )}

                      {activeFriend.uid !== KHELGHAR_CONTACT.uid && currentUser && (
                        <div className={showMusicBar ? 'mb-1.5' : 'h-0 overflow-hidden opacity-0 pointer-events-none'}>
                          <Suspense fallback={null}>
                            <PrivateRoomMusic
                              key={[currentUser.uid, activeFriend.uid].sort().join('_')}
                              chatId={[currentUser.uid, activeFriend.uid].sort().join('_')}
                              currentUserUid={currentUser.uid}
                            />
                          </Suspense>
                        </div>
                      )}

                      {activeFriend.uid === KHELGHAR_CONTACT.uid && (
                        <div className="mb-2 space-y-2">
                          <Suspense fallback={null}>
                            <GOnboarding
                              onComplete={setGProfileComplete}
                              onChildModeChange={(active) => {
                                setChildMode(active);
                              }}
                            />
                          </Suspense>
                          {inviteError && (
                            <div
                              role="alert"
                              aria-live="polite"
                              className="rounded-xl border border-rose-400/40 bg-rose-500/15 p-2.5 text-xs leading-relaxed text-rose-200"
                            >
                              {inviteError}
                            </div>
                          )}
                          <button
                            type="button"
                            disabled={!gProfileComplete || (childMode && childGameLocked)}
                            onClick={() => {
                              if (selectedGame) {
                                onStartAiGame(selectedGame);
                                onClose();
                              } else setShowKhelgharGamePicker((value) => !value);
                            }}
                            className="h-10 w-full rounded-xl border border-violet-400/30 bg-violet-600/20 px-3 text-xs font-semibold text-violet-100 disabled:opacity-40"
                          >
                            {childMode && childGameLocked
                              ? '🔒 आजको गेम समय सकियो — G सँग सिक्न भने पाइन्छ'
                              : '🎮 G सँग खेल्नुहोस्'}
                          </button>
                          {showKhelgharGamePicker && (
                            <div className="relative z-20 space-y-2 rounded-2xl border border-violet-300/30 bg-[#171B31] p-2.5 shadow-xl">
                              <div className="flex gap-1 overflow-x-auto pb-0.5">
                                {[
                                  { id: 'all', label: `सबै (${GAMES_CATALOG.length})` },
                                  { id: 'nepali', label: 'नेपाली' },
                                  { id: 'board_cards', label: 'बोर्ड/तास' },
                                  { id: 'kids', label: 'केटाकेटी' },
                                ].map((cat) => (
                                  <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => setGameFilterCategory(cat.id as 'all' | 'nepali' | 'board_cards' | 'kids')}
                                    className={`shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                                      gameFilterCategory === cat.id
                                        ? 'bg-violet-500 text-white'
                                        : 'bg-white/10 text-violet-200/80 hover:bg-white/15'
                                    }`}
                                  >
                                    {cat.label}
                                  </button>
                                ))}
                              </div>
                              <div className="grid max-h-[48dvh] grid-cols-2 gap-2 overflow-y-auto pr-0.5">
                                {GAMES_CATALOG.filter(
                                  (game) => gameFilterCategory === 'all' || game.category === gameFilterCategory
                                ).map((game) => (
                                  <button
                                    key={game.id}
                                    type="button"
                                    disabled={!gProfileComplete || (childMode && childGameLocked)}
                                    onClick={() => {
                                      onStartAiGame(game.id);
                                      onClose();
                                    }}
                                    className="group flex items-center gap-2 rounded-xl border border-violet-500/25 bg-sky-600/15 p-2 text-left text-xs text-violet-50 transition hover:border-violet-300/60 hover:bg-violet-500/20 active:scale-[0.98] disabled:opacity-40 cursor-pointer"
                                  >
                                    <img
                                      src={game.image}
                                      alt=""
                                      className="h-10 w-10 shrink-0 rounded-lg border border-white/15 object-cover"
                                    />
                                    <div className="min-w-0">
                                      <div className="truncate font-bold">{game.titleNe}</div>
                                      <div className="truncate text-[11px] text-violet-200/75">{game.playersLabel}</div>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Conversation Feed */}
                      {(() => {
                        const activeChatKey =
                          currentUser && activeFriend && activeFriend.uid !== KHELGHAR_CONTACT.uid
                            ? 'chat:' + [currentUser.uid, activeFriend.uid].sort().join('_')
                            : '';
                        const roomWpId = activeChatKey ? roomWallpapers[activeChatKey] || '' : '';
                        const activeChatWallpaper =
                          (roomWpId && wallpapers.find((w) => w.id === roomWpId)) || selectedWallpaper || null;
                        return (
                      <div
                        ref={feedRef}
                        className="min-h-0 w-full min-w-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden overscroll-contain rounded-2xl px-1.5 py-2"
                        style={
                          activeFriend.uid !== KHELGHAR_CONTACT.uid && activeChatWallpaper
                            ? {
                                background: sanitizeWallpaperImageUrl(activeChatWallpaper.imageUrl)
                                  ? `linear-gradient(180deg, rgba(10,16,24,0.45), rgba(10,16,24,0.75)), url(${sanitizeWallpaperImageUrl(activeChatWallpaper.imageUrl)}) center/cover no-repeat`
                                  : sanitizeWallpaperCss(activeChatWallpaper.bgCss),
                              }
                            : undefined
                        }
                      >
                        {messages.length === 0 && !gSending ? (
                          chatLoading ? (
                            <div className="space-y-3 px-2 py-4" aria-label="सन्देश लोड हुँदैछ">
                              <div className="flex justify-start">
                                <div className="skeleton-shimmer h-10 w-44 rounded-2xl rounded-bl-sm" />
                              </div>
                              <div className="flex justify-end">
                                <div className="skeleton-shimmer h-12 w-56 rounded-2xl rounded-br-sm" />
                              </div>
                              <div className="flex justify-start">
                                <div className="skeleton-shimmer h-9 w-36 rounded-2xl rounded-bl-sm" />
                              </div>
                            </div>
                          ) : activeFriend.uid === KHELGHAR_CONTACT.uid ? (
                            <div className="mx-auto max-w-sm space-y-4 py-6 text-center">
                              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-300/30 bg-gradient-to-br from-violet-500/30 to-cyan-500/25 text-2xl font-black text-white shadow-lg">
                                G
                              </div>
                              <div className="space-y-1">
                                <p className="text-sm font-bold text-white">
                                  {childMode || gMode === 'child' ? 'नमस्ते साथी! म G हुँ।' : 'नमस्ते! म G हुँ।'}
                                </p>
                                <p className="text-xs leading-relaxed text-slate-300">
                                  {childMode || gMode === 'child'
                                    ? 'कथा, पढाइ, रमाइलो कुरा वा खेल — जे मन लाग्छ सिधै कुरा गरौँ।'
                                    : 'कथा, जानकारी, भाषा अभ्यास वा खेल — जे मन लाग्छ सिधै सोध्नुहोस्।'}
                                </p>
                              </div>
                              <div className="flex flex-wrap justify-center gap-2">
                                {G_STARTER_PROMPTS.map((prompt) => (
                                  <button
                                    key={prompt}
                                    type="button"
                                    disabled={gSending}
                                    onClick={() => void sendMessageToG(prompt)}
                                    className="cursor-pointer rounded-xl border border-violet-300/25 bg-violet-500/15 px-3 py-2 text-xs text-violet-100 transition-colors hover:bg-violet-500/25 disabled:opacity-40"
                                  >
                                    {prompt}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="py-10 text-center text-xs text-slate-500">कुराकानी सुरु गर्नुहोस्।</div>
                          )
                        ) : (
                          messages.map((m, idx) => {
                            const prevMsg = idx > 0 ? messages[idx - 1] : null;
                            const dayLabel = formatDayLabel(m.createdAt);
                            const prevDayLabel = prevMsg ? formatDayLabel(prevMsg.createdAt) : '';
                            const showDayDivider = Boolean(dayLabel && dayLabel !== prevDayLabel);

                            const isMe = m.senderUid === currentUser?.uid;
                            const locationPayload =
                              m.inviteGameType === 'LOCATION' ? parseLocationPayload(m.text) : null;
                            const isLocationCard = m.inviteGameType === 'LOCATION' && Boolean(locationPayload);
                            const isEncryptedLocationPending =
                              m.inviteGameType === 'LOCATION' && !locationPayload;
                            const isCallLog = m.inviteGameType === 'CALL_LOG';
                            const isGameSignal = Boolean(m.inviteGameType) && !isLocationCard && !isEncryptedLocationPending && !isCallLog;
                            const isGMessage = activeFriend.uid === KHELGHAR_CONTACT.uid && !isMe;
                            const suggestedGame =
                              isGMessage && m.suggestedGameType
                                ? GAMES_CATALOG.find((g) => g.id === m.suggestedGameType)
                                : undefined;
                            const isSystemLog = [
                              'REJECT',
                              'TIMEOUT',
                              'PLAYED',
                              'PAUSE',
                              'DISMISS',
                              'REOPEN',
                              'EXIT_REQ',
                              'REOPEN_REQ',
                              'REOPEN_REJECT',
                              'REOPEN_TIMEOUT',
                              'CANCEL_EXIT',
                              'INGAME',
                            ].includes(m.inviteGameType);
                            const showJoinBtn =
                              Boolean(m.inviteRoomId) && !isSystemLog && !isLocationCard && !isCallLog && m.inviteGameType !== 'CHALLENGE';
                            const shortSignal = (() => {
                              const raw = String(m.text || '');
                              const relatedChallenge = m.inviteRoomId
                                ? messages.find(
                                    (x) => x.inviteRoomId === m.inviteRoomId && x.inviteGameType === 'CHALLENGE'
                                  )
                                : undefined;
                              const sourceText = relatedChallenge?.text || raw;
                              const game =
                                sourceText.match(/🎮\s*(.*?)\s*(?:खेल्न अनुरोध पठाइयो|खेल्न अनुरोध|ले खेल)/)?.[1] ||
                                sourceText.match(/(?:क्यारम|Carrom|लुडो|Ludo|बाघचाल|टायलचाल)/i)?.[0] ||
                                'खेल';
                              const labels: Record<string, string> = {
                                CHALLENGE: isMe ? 'निमन्त्रणा पठाइयो' : 'खेल निमन्त्रणा',
                                REJECT: isMe ? 'अनुरोध अस्वीकार' : 'तपाईंको अनुरोध अस्वीकार',
                                TIMEOUT: 'समय सकियो',
                                PLAYED: 'खेल सुरु',
                                PAUSE: 'खेल रोकियो',
                                DISMISS: 'खेल बन्द',
                                REOPEN: 'खेल फेरि सुरु',
                                REOPEN_REQ: isMe ? 'फेरि खोल्ने अनुरोध' : 'फेरि खोल्ने निमन्त्रणा',
                                REOPEN_REJECT: 'फेरि खोल्ने अनुरोध अस्वीकार',
                                REOPEN_TIMEOUT: 'फेरि खोल्ने समय सकियो',
                                EXIT_REQ: 'बाहिरिने अनुरोध',
                                CANCEL_EXIT: 'बाहिरिने अनुरोध रद्द',
                                INGAME: 'खेलभित्रको सूचना',
                              };
                              return { game, label: labels[m.inviteGameType] || raw };
                            })();
                            const timeStr = formatBubbleTime(m.createdAt);

                            const canActOnMessage = !isSystemLog && !isCallLog;
                            const isMenuActive = activeMessageId === m.id;
                            const replyPreviewText = isLocationCard && locationPayload
                              ? `📍 Location (${locationPayload.lat.toFixed(4)}, ${locationPayload.lng.toFixed(4)})`
                              : m.payloadKind === 'voice'
                                ? '🎤 भ्वाइस सन्देश'
                                : m.payloadKind === 'file'
                                  ? `📎 ${m.fileName || 'फाइल'}`
                                  : m.text;

                            return (
                              <React.Fragment key={m.id}>
                                {showDayDivider && (
                                  <div className="my-2 flex justify-center">
                                    <span className="rounded-full bg-[#17212D]/90 px-3 py-1 text-[11px] font-medium text-slate-300">
                                      {dayLabel}
                                    </span>
                                  </div>
                                )}
                                {isCallLog ? (
                                  <div className="my-1 flex justify-center">
                                    <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#131F2C]/90 px-3.5 py-1 text-[11px] text-slate-200 shadow-sm">
                                      <span className="font-medium">{m.text}</span>
                                      {timeStr && <span className="text-[11px] text-slate-400">{timeStr}</span>}
                                    </div>
                                  </div>
                                ) : (
                                <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                                  <div
                                    onClick={() => {
                                      if (!canActOnMessage) return;
                                      setActiveMessageId((cur) => (cur === m.id ? null : m.id));
                                    }}
                                    className={`max-w-[82%] space-y-1.5 rounded-2xl px-3.5 py-2 text-[14.5px] leading-snug shadow-sm ${
                                      isMe
                                        ? 'rounded-br-sm bg-[#0B5D4E] text-[#F1FBF7]'
                                        : isGMessage
                                          ? 'rounded-bl-sm border border-violet-300/20 bg-gradient-to-br from-[#23203D] to-[#1A2538] text-[#F5EFE6]'
                                          : 'rounded-bl-sm border border-white/[0.06] bg-[#1B2532] text-[#EDF2F7]'
                                    }`}
                                    style={
                                      !isGMessage && activeChatWallpaper
                                        ? {
                                            backgroundColor: isMe
                                              ? activeChatWallpaper.bubbleMe
                                              : activeChatWallpaper.bubblePeer,
                                          }
                                        : undefined
                                    }
                                  >
                                    {m.replyTo && (
                                      <div className="rounded-lg border-l-2 border-emerald-300 bg-black/25 px-2.5 py-1.5 text-[11px]">
                                        <div className="font-semibold text-emerald-200">{m.replyTo.senderName}</div>
                                        <div className="truncate text-white/75">{m.replyTo.text}</div>
                                      </div>
                                    )}

                                    {isLocationCard && locationPayload ? (
                                      <div className="space-y-2 py-0.5">
                                        <div className="flex items-center gap-2">
                                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/25 text-emerald-200">
                                            <MapPin className="h-4 w-4" />
                                          </span>
                                          <div className="min-w-0">
                                            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                                              <span>
                                                {locationPayload.stopped
                                                  ? 'Live Location (रोकियो)'
                                                  : locationPayload.isLive
                                                    ? 'Live Location'
                                                    : 'वास्तविक स्थान (Location)'}
                                              </span>
                                              {locationPayload.isLive && !locationPayload.stopped && (
                                                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-emerald-300" />
                                              )}
                                            </div>
                                            {!locationPayload.stopped && (
                                              <div className="text-[11px] text-white/75 tabular-nums">
                                                GPS ±{Math.round(locationPayload.accuracy || 10)}m · {locationPayload.lat.toFixed(5)},{' '}
                                                {locationPayload.lng.toFixed(5)}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                          {locationPayload.mapsUrl && isSafeExternalHttpUrl(locationPayload.mapsUrl) && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                openExternalUrl(locationPayload.mapsUrl);
                                              }}
                                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
                                            >
                                              <ExternalLink className="h-3.5 w-3.5" />
                                              <span>Google Maps मा खोल्नुहोस्</span>
                                            </button>
                                          )}
                                          {isMe && locationPayload.isLive && !locationPayload.stopped && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                void handleStopActiveLiveLocation(locationPayload.locationId);
                                              }}
                                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-600/80 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                                            >
                                              <span>रोक्नुहोस्</span>
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    ) : isEncryptedLocationPending ? (
                                      <div className="flex items-center gap-2 text-xs text-white/80">
                                        <MapPin className="h-4 w-4 text-emerald-300" />
                                        <span>🔒 गोप्य लोकेसन</span>
                                      </div>
                                    ) : isGameSignal ? (
                                      <div className="flex items-center gap-2">
                                        <span className="text-base">🎮</span>
                                        <span className="font-semibold">{shortSignal.game}</span>
                                        <span className="text-xs opacity-90">· {shortSignal.label}</span>
                                      </div>
                                    ) : m.payloadKind === 'file' || m.payloadKind === 'voice' ? (
                                      <PrivateAttachment item={m} onPreviewImage={setLightboxImage} />
                                    ) : isGMessage ? (
                                      <div className="gchautari-selectable space-y-1.5">
                                        <FormattedGText text={m.text} />
                                        <div className="flex justify-end">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              if (gSpeakingId === m.id) {
                                                stopGSpeech();
                                                setGSpeakingId(null);
                                              } else {
                                                setGSpeakingId(m.id);
                                                speakGText(m.text, () =>
                                                  setGSpeakingId((cur) => (cur === m.id ? null : cur))
                                                );
                                              }
                                            }}
                                            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-violet-200/80 hover:bg-white/10 hover:text-white"
                                            aria-label={gSpeakingId === m.id ? 'आवाज रोक्नुहोस्' : 'सुन्नुहोस्'}
                                          >
                                            {gSpeakingId === m.id ? (
                                              <VolumeX className="h-3 w-3" />
                                            ) : (
                                              <Volume2 className="h-3 w-3" />
                                            )}
                                            <span>{gSpeakingId === m.id ? 'रोक्नुहोस्' : 'सुन्नुहोस्'}</span>
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="gchautari-selectable whitespace-pre-wrap break-words">{m.text}</p>
                                    )}

                                    {suggestedGame && (
                                      <button
                                        type="button"
                                        disabled={!gProfileComplete || (childMode && childGameLocked)}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onStartAiGame(suggestedGame.id);
                                          onClose();
                                        }}
                                        className="mt-1 w-full cursor-pointer rounded-xl border border-violet-300/35 bg-gradient-to-r from-violet-600/80 to-blue-600/80 px-3 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-40"
                                      >
                                        🎮 {suggestedGame.titleNe} सुरु गर्नुहोस् →
                                      </button>
                                    )}
                                    {showJoinBtn && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleJoinInviteFromChat(m.inviteRoomId);
                                        }}
                                        className="w-full cursor-pointer rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                                      >
                                        रुम {m.inviteRoomId} मा जोडिनुहोस् →
                                      </button>
                                    )}

                                    {/* WhatsApp-style inline timestamp & delivery/seen ticks */}
                                    <div className="flex items-center justify-end gap-1.5 pt-0.5 text-[11px] leading-none opacity-80">
                                      {timeStr && <span className="tabular-nums">{timeStr}</span>}
                                      {isMe && !isGameSignal && activeFriend.uid !== KHELGHAR_CONTACT.uid && m.deliveryStatus && (
                                        m.deliveryStatus === 'failed' ? (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              if (!currentUser || !activeFriend) return;
                                              setInviteError('');
                                              void retryPrivateChatMessage(m.id, currentUser, activeFriend.uid).catch((err) => {
                                                setInviteError(err instanceof Error ? err.message : 'पुनः पठाउन सकिएन।');
                                              });
                                            }}
                                            className="font-semibold text-rose-200 underline"
                                          >
                                            पुनः पठाउनुहोस्
                                          </button>
                                        ) : m.deliveryStatus === 'seen' ? (
                                          <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="हेरियो" />
                                        ) : m.deliveryStatus === 'delivered' ? (
                                          <CheckCheck className="h-3.5 w-3.5 text-slate-300" aria-label="प्राप्त भयो" />
                                        ) : m.deliveryStatus === 'stored' ? (
                                          <Check className="h-3.5 w-3.5 text-emerald-200" aria-label="पठाइयो" />
                                        ) : (
                                          <Clock className="h-3 w-3 text-white/75" aria-label="पठाउँदै" />
                                        )
                                      )}
                                    </div>
                                  </div>

                                  {isMenuActive && (
                                    <div className="mt-1 flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-[#141E2B] px-1.5 py-1 text-[11px] shadow-lg">
                                      {activeFriend.uid !== KHELGHAR_CONTACT.uid && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setReplyingTo({
                                              id: m.id,
                                              senderName: isMe ? 'तपाईं' : activeFriend.displayName,
                                              text: replyPreviewText.slice(0, 120),
                                            });
                                            setActiveMessageId(null);
                                          }}
                                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-emerald-200 hover:bg-white/10"
                                        >
                                          <CornerUpLeft className="h-3 w-3" />
                                          <span>जवाफ</span>
                                        </button>
                                      )}
                                      {m.text && m.payloadKind !== 'file' && m.payloadKind !== 'voice' && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            navigator.clipboard?.writeText(isLocationCard && locationPayload ? locationPayload.mapsUrl : m.text).catch(() => {});
                                            setActiveMessageId(null);
                                            setStatusMsg('सन्देश कपी भयो।');
                                          }}
                                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-slate-200 hover:bg-white/10"
                                        >
                                          <Copy className="h-3 w-3" />
                                          <span>कपी</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleSaveBookmarkFromMessage(
                                            m,
                                            isLocationCard && locationPayload ? locationPayload.mapsUrl : replyPreviewText,
                                            isLocationCard ? 'location' : m.payloadKind || 'text'
                                          )
                                        }
                                        className="flex items-center gap-1 rounded-lg px-2 py-1 text-cyan-200 hover:bg-white/10"
                                      >
                                        <Bookmark className="h-3 w-3" />
                                        <span>सेभ</span>
                                      </button>
                                      {isMe && activeFriend.uid !== KHELGHAR_CONTACT.uid && m.deliveryStatus !== 'failed' && (
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteMessageForEveryone(m)}
                                          className="flex items-center gap-1 rounded-lg px-2 py-1 text-rose-300 hover:bg-rose-500/15"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                          <span>मेटाउनुहोस्</span>
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                                )}
                              </React.Fragment>
                            );
                          })
                        )}

                        {activeFriend.uid !== KHELGHAR_CONTACT.uid && peerTyping && (
                          <div className="flex flex-col items-start">
                            <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-white/[0.06] bg-[#1B2532] px-3.5 py-2.5 text-xs text-slate-300">
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-300" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-300 [animation-delay:150ms]" />
                              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-emerald-300 [animation-delay:300ms]" />
                            </div>
                          </div>
                        )}

                        {activeFriend.uid === KHELGHAR_CONTACT.uid && gSending && (
                          <div className="flex flex-col items-start">
                            <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-violet-300/25 bg-gradient-to-br from-[#23203D] to-[#1A2538] px-3.5 py-2.5 text-xs text-violet-100">
                              <span className="flex items-center gap-1">
                                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-300" />
                                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-300 [animation-delay:150ms]" />
                                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-violet-300 [animation-delay:300ms]" />
                              </span>
                              <span>G सोच्दैछ…</span>
                            </div>
                          </div>
                        )}
                        <div ref={messagesEndRef} />
                      </div>
                        );
                      })()}

                      {activeFriend.uid === KHELGHAR_CONTACT.uid && gVoiceOpen && (
                        <GVoiceChatBar
                          active={gVoiceOpen}
                          mode={childMode ? 'child' : gMode}
                          onClose={() => {
                            stopGSpeech();
                            setGSpeakingId(null);
                            setGVoiceOpen(false);
                          }}
                        />
                      )}

                      {replyingTo && activeFriend.uid !== KHELGHAR_CONTACT.uid && (
                        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border-l-2 border-emerald-400 bg-[#141E2B] px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-emerald-300">{replyingTo.senderName} लाई जवाफ</div>
                            <div className="truncate text-slate-300">{replyingTo.text}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setReplyingTo(null)}
                            className="shrink-0 rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                            aria-label="जवाफ रद्द गर्नुहोस्"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      )}

                      {activeLiveLoc &&
                        currentUser &&
                        activeFriend.uid !== KHELGHAR_CONTACT.uid &&
                        [currentUser.uid, activeFriend.uid].sort().join('_') === activeLiveLoc.chatId && (
                          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-400/35 bg-emerald-950/50 px-3 py-1.5 text-xs text-emerald-100">
                            <span className="flex items-center gap-1.5">
                              <span className="h-2 w-2 animate-ping rounded-full bg-emerald-400" />
                              <span>Live Location साझा भइरहेको छ…</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleStopActiveLiveLocation(activeLiveLoc.locationId)}
                              className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              रोक्नुहोस्
                            </button>
                          </div>
                        )}

                      {showAttachMenu && activeFriend.uid !== KHELGHAR_CONTACT.uid && (
                        <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#141E2B] p-2 text-xs shadow-xl">
                          <button
                            type="button"
                            disabled={sendingFile}
                            onClick={() => {
                              setShowAttachMenu(false);
                              fileInputRef.current?.click();
                            }}
                            className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-left font-medium text-slate-100 hover:bg-white/10"
                          >
                            <Paperclip className="h-4 w-4 text-emerald-300" />
                            <span>फोटो / फाइल</span>
                          </button>
                          <button
                            type="button"
                            disabled={sendingLocation || appFeatures?.locationShareEnabled === false}
                            onClick={() => void handleShareLocation(0)}
                            className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-left font-medium text-slate-100 hover:bg-white/10 disabled:opacity-40"
                          >
                            <MapPin className="h-4 w-4 text-cyan-300" />
                            <span>{sendingLocation ? 'खोज्दै…' : 'वास्तविक Location'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={sendingLocation || appFeatures?.locationShareEnabled === false}
                            onClick={() => void handleShareLocation(15)}
                            className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-left font-medium text-slate-100 hover:bg-white/10 disabled:opacity-40"
                          >
                            <Navigation className="h-4 w-4 text-emerald-300" />
                            <span>Live Location (१५m)</span>
                          </button>
                          <button
                            type="button"
                            disabled={appFeatures?.scheduledMessagesEnabled === false}
                            onClick={() => {
                              setShowAttachMenu(false);
                              setProductivityTab('scheduled');
                              setShowProductivityModal(true);
                            }}
                            className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-left font-medium text-slate-100 hover:bg-white/10 disabled:opacity-40"
                          >
                            <CalendarClock className="h-4 w-4 text-amber-300" />
                            <span>समयमा Auto-Send</span>
                          </button>
                        </div>
                      )}

                      {/* WhatsApp / Messenger Composer */}
                      <form
                        onSubmit={handleSendChat}
                        className="mt-2 flex w-full min-w-0 shrink-0 items-center gap-2 border-t border-white/[0.07] pt-2"
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*,video/*,audio/*,.pdf,.txt,.doc,.docx,.zip"
                          className="hidden"
                          onChange={handleSendChatFile}
                        />
                        {voicePreview ? (
                          <>
                            <VoicePreviewPlayer file={voicePreview} />
                            <button
                              type="button"
                              disabled={sendingFile}
                              onClick={() => setVoicePreview(null)}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-rose-300 disabled:opacity-50"
                              aria-label="रेकर्डिङ हटाउनुहोस्"
                              title="रद्द गर्नुहोस्"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={sendingFile}
                              onClick={() => void handleSendVoicePreview()}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
                              aria-label="Voice Message पठाउनुहोस्"
                              title="Send"
                            >
                              {sendingFile ? '…' : <Send className="h-4 w-4" />}
                            </button>
                          </>
                        ) : isRecordingVoice ? (
                          <>
                            <button
                              type="button"
                              onClick={cancelVoiceRecording}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-rose-300"
                              aria-label="रेकर्डिङ रद्द गर्नुहोस्"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                            <div className="flex h-11 flex-1 items-center gap-2.5 rounded-full border border-rose-500/35 bg-rose-950/35 px-4 text-sm text-rose-100">
                              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500" />
                              <span className="font-mono-tabular font-semibold">
                                {formatDurationClock(recordingSeconds)}
                              </span>
                              <span className="truncate text-xs text-rose-200/80">रेकर्ड हुँदैछ…</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleVoiceMessage()}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg"
                              aria-label="रेकर्डिङ रोक्नुहोस्"
                            >
                              <Square className="h-4 w-4 fill-current" />
                            </button>
                          </>
                        ) : (
                          <>
                            {activeFriend.uid !== KHELGHAR_CONTACT.uid && (
                              <button
                                type="button"
                                disabled={sendingFile || sendingLocation}
                                onClick={() => setShowAttachMenu((v) => !v)}
                                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition disabled:opacity-50 ${
                                  showAttachMenu ? 'bg-emerald-600 text-white' : 'bg-[#1A2431] text-slate-200 hover:bg-white/15'
                                }`}
                                aria-label="फाइल, Location वा Auto-Send मेनु"
                                title="फाइल, Location, Auto-Send"
                              >
                                <Plus className={`h-5 w-5 transition-transform ${showAttachMenu ? 'rotate-45' : ''}`} />
                              </button>
                            )}
                            {activeFriend.uid === KHELGHAR_CONTACT.uid && (
                              <button
                                type="button"
                                disabled={gSending}
                                onClick={() => {
                                  stopGSpeech();
                                  setGSpeakingId(null);
                                  setGVoiceOpen((open) => !open);
                                }}
                                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white disabled:opacity-50 ${
                                  gVoiceOpen ? 'bg-violet-600' : 'bg-[#1A2431] hover:bg-white/15'
                                }`}
                                aria-label="G सँग Live आवाजमा गफ गर्नुहोस्"
                                title="Live आवाजमा गफ गर्नुहोस्"
                              >
                                <Mic className="h-5 w-5" />
                              </button>
                            )}
                            <input
                              type="text"
                              value={chatText}
                              disabled={gSending}
                              maxLength={activeFriend.uid === KHELGHAR_CONTACT.uid ? 3500 : 500}
                              onChange={(e) => {
                                const next = e.target.value;
                                setChatText(next);
                                if (currentUser && activeFriend.uid !== KHELGHAR_CONTACT.uid) {
                                  const cid = [currentUser.uid, activeFriend.uid].sort().join('_');
                                  const hasText = Boolean(next.trim());
                                  if (hasText && !typingSentStateRef.current) {
                                    typingSentStateRef.current = true;
                                    sendChatTypingSignal(cid, true);
                                  }
                                  if (typingSendTimerRef.current) clearTimeout(typingSendTimerRef.current);
                                  if (hasText) {
                                    typingSendTimerRef.current = setTimeout(() => {
                                      if (typingSentStateRef.current) {
                                        typingSentStateRef.current = false;
                                        sendChatTypingSignal(cid, false);
                                      }
                                    }, 2200);
                                  } else if (typingSentStateRef.current) {
                                    typingSentStateRef.current = false;
                                    sendChatTypingSignal(cid, false);
                                  }
                                }
                              }}
                              placeholder={
                                activeFriend.uid === KHELGHAR_CONTACT.uid ? 'G सँग कुरा गर्नुहोस्…' : 'सन्देश लेख्नुहोस्…'
                              }
                              className="h-11 w-0 min-w-0 flex-1 rounded-3xl border border-white/[0.08] bg-[#1A2431] px-4 text-[15px] text-white placeholder:text-slate-400 focus:border-emerald-400/50 focus:outline-none"
                            />
                            {activeFriend.uid !== KHELGHAR_CONTACT.uid && !chatText.trim() ? (
                              <button
                                type="button"
                                disabled={sendingFile}
                                onClick={() => void handleVoiceMessage()}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md hover:bg-emerald-500 disabled:opacity-50"
                                aria-label="Voice Message रेकर्ड गर्नुहोस्"
                                title="Voice Message"
                              >
                                <Mic className="h-5 w-5" />
                              </button>
                            ) : (
                              <button
                                type="submit"
                                disabled={gSending || !chatText.trim()}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md hover:bg-emerald-500 disabled:opacity-40"
                                aria-label="पठाउनुहोस्"
                              >
                                {gSending ? <span className="text-xs">…</span> : <Send className="h-4 w-4" />}
                              </button>
                            )}
                          </>
                        )}
                      </form>
                    </>
                  )}
                </div>
              ) : null}
            </div>

            {/* Fixed Bottom Chats / Group Rooms Switcher */}
            {currentUser && tab !== 'chat' && (
              <nav
                aria-label="मुख्य ट्याब"
                className="shrink-0 border-t border-emerald-400/12 bg-[#0D1724]/95 px-3 pt-2 pb-[max(0.55rem,env(safe-area-inset-bottom))]"
              >
                <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-emerald-400/15 bg-[#09121C] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setTab('friends');
                    }}
                    className={`flex h-10 items-center justify-center gap-2 rounded-xl text-xs font-bold ${
                      tab === 'friends'
                        ? 'chautari-btn-primary text-white'
                        : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <MessageSquare className="h-4 w-4" />
                    <span>Chats</span>
                    {incomingRequests.length > 0 && (
                      <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[11px] font-bold text-white">
                        {incomingRequests.length}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      if (onOpenGroupRooms) onOpenGroupRooms();
                      else onOpenMultiplayer();
                    }}
                    className="chautari-btn-glass flex h-10 items-center justify-center gap-2 rounded-xl text-xs font-semibold text-slate-200"
                  >
                    <Users className="h-4 w-4 text-cyan-300" />
                    <span>Group Rooms</span>
                    {groupInviteCount > 0 && (
                      <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-slate-950">
                        {groupInviteCount}
                      </span>
                    )}
                  </button>
                </div>
              </nav>
            )}
          </div>
        </div>
      )}

      {currentUser && showQrModal && (
        <Suspense fallback={null}>
          <QrContactModal
            open={showQrModal}
            onClose={() => setShowQrModal(false)}
            currentUser={currentUser}
            initialTab={qrInitialTab}
            onFriendAdded={(fr) => {
              setStatusMsg(`@${fr.username} लाई फ्रेन्ड रिक्वेस्ट पठाइयो!`);
            }}
          />
        </Suspense>
      )}

      {currentUser && showProductivityModal && (
        <Suspense fallback={null}>
          <ChatProductivityModal
            open={showProductivityModal}
            onClose={() => setShowProductivityModal(false)}
            friends={friends}
            initialTab={productivityTab}
            defaultFriendUid={activeFriend && activeFriend.uid !== KHELGHAR_CONTACT.uid ? activeFriend.uid : ''}
            defaultDraftText={chatText}
            onOpenChatWithFriend={(fr) => {
              setActiveFriend(fr);
              setTab('chat');
              setShowProductivityModal(false);
            }}
          />
        </Suspense>
      )}

      {currentUser && showWallpaperPicker && activeFriend && activeFriend.uid !== KHELGHAR_CONTACT.uid && onSelectRoomWallpaper && (() => {
        const activeChatKey = 'chat:' + [currentUser.uid, activeFriend.uid].sort().join('_');
        const overrideId = roomWallpapers[activeChatKey] || '';
        const currentWp = (overrideId && wallpapers.find((w) => w.id === overrideId)) || selectedWallpaper || null;
        return (
          <Suspense fallback={null}>
            <WallpaperPickerModal
              isOpen={showWallpaperPicker}
              onClose={() => setShowWallpaperPicker(false)}
              title={`${activeFriend.displayName} सँगको Wallpaper`}
              wallpapers={wallpapers}
              activeWallpaperId={currentWp?.id || ''}
              hasCustomRoomOverride={Boolean(overrideId)}
              quota={wallpaperQuota}
              onSelect={(wpId) => onSelectRoomWallpaper(wpId, activeChatKey)}
            />
          </Suspense>
        );
      })()}

      {gMemoryOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setGMemoryOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101824] p-4 text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">G को स्मृति ({childMode || gMode === 'child' ? 'बच्चा मोड' : 'वयस्क मोड'})</h3>
                <p className="text-[11px] text-slate-400">
                  {gMemoryConsent ? 'नयाँ जानकारी सम्झन अनुमति खुलै छ।' : 'स्मृति अनुमति बन्द छ (सेटिङबाट खोल्न सकिन्छ)।'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGMemoryOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/5 text-slate-300 hover:bg-white/10"
                aria-label="बन्द गर्नुहोस्"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {gMemoryError && (
              <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {gMemoryError}
              </div>
            )}

            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
              {gMemoryLoading ? (
                <div className="py-6 text-center text-xs text-slate-400">लोड हुँदैछ...</div>
              ) : gMemoryNotes.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">अहिलेसम्म कुनै स्मृति सुरक्षित छैन।</div>
              ) : (
                gMemoryNotes.map((note, idx) => (
                  <div key={`${idx}-${note.slice(0, 12)}`} className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                    <p className="text-xs leading-relaxed text-slate-100">{note}</p>
                    <button
                      type="button"
                      onClick={() => void handleDeleteGMemoryNote(idx)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/20"
                      aria-label="यो स्मृति हटाउनुहोस्"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            {gMemoryNotes.length > 0 && (
              <div className="mt-4 flex justify-end border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={() => void handleClearAllGMemory()}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
                >
                  सबै स्मृति हटाउनुहोस्
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
