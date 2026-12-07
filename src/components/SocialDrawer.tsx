import { createPortal } from 'react-dom';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCheck,
  Clock,
  Gamepad2,
  MessageSquare,
  MoreVertical,
  Music2,
  Phone,
  RotateCcw,
  Volume2,
  VolumeX,
  Video,
  Trash2,
  Mic,
  Paperclip,
  Square,
  Search,
  Send,
  UserPlus,
  Users,
  User,
  X,
} from 'lucide-react';
import {
  ChatMessage,
  ChatThread,
  FriendRequest,
  GAMES_CATALOG,
  GameRoom,
  GameType,
  UserProfile,
} from '../types/game';
import {
  clearGChatHistory,
  createGameRoom,
  addKhelgharToGroupRoom,
  findUserByUsername,
  getFriendsProfiles,
  getServerNowMs,
  getUserProfile,
  isUserOnline,
  joinGameRoomByCode,
  removeFriendRequest,
  respondFriendRequest,
  retryPrivateChatMessage,
  sendChatMessage,
  sendPrivateChatFile,
  deleteChatHistory,
  sendFriendRequest,
  subscribeChatMessages,
  updateGameRoom,
  toMillis,
} from '../lib/cloudflareService';
import { createInitialPasaLudoState } from './games/PasaLudoGame';
import { createInitialKaudiLudoState } from './games/KaudiLudoGame';
import { createInitialBaghChalState } from './games/BaghChalGame';
import { createInitialCarromState } from './games/CarromGame';
import { createInitialTayalChalState } from './games/TayalChalGame';
import { PrivateRoomMusic } from './PrivateRoomMusic';
import { PrivateCall } from './PrivateCall';
import { NotificationsCenter } from './NotificationsCenter';
import type { AppNotification } from '../lib/cloudflareService';
import { GOnboarding } from './GOnboarding';
import { GVoiceChatBar, speakGText, stopGSpeech } from './GVoiceChatBar';
import { apiUrl, getCloudflareAccessToken } from '../lib/cloudflareAuth';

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
  kaudiWins: 0,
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

const PrivateAttachment: React.FC<{ item: any }> = ({ item }) => {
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
      <a href={url} target="_blank" rel="noreferrer">
        <img src={url} alt={item.fileName || 'फोटो'} className="max-h-60 max-w-full rounded-xl object-contain" />
      </a>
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

function buildInitialGameState(gameType: GameType): Record<string, unknown> {
  if (gameType === 'pasa_ludo') return createInitialPasaLudoState(2) as unknown as Record<string, unknown>;
  if (gameType === 'kaudi_ludo') return createInitialKaudiLudoState(2) as unknown as Record<string, unknown>;
  if (gameType === 'bagh_chal') return createInitialBaghChalState() as unknown as Record<string, unknown>;
  if (gameType === 'tayal_chal') return createInitialTayalChalState(1, getServerNowMs()) as unknown as Record<string, unknown>;
  return createInitialCarromState(2) as unknown as Record<string, unknown>;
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
  selectedGame?: GameType | null;
  activeRoom?: GameRoom | null;
  onStartAiGame: (gameType: GameType) => void;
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
  selectedGame = null,
  activeRoom = null,
  onStartAiGame,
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
  const [searchResult, setSearchResult] = useState<UserProfile | null>(null);
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviting, setInviting] = useState(false);
  const [nowTick, setNowTick] = useState(() => getServerNowMs());

  const [friends, setFriends] = useState<UserProfile[]>([]);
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
  const [showMusicBar, setShowMusicBar] = useState(false);
  const chatMenuRef = useRef<HTMLDivElement | null>(null);
  const chatMenuPortalRef = useRef<HTMLDivElement | null>(null);
  const [deletingChat, setDeletingChat] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [chatHistoryEpoch, setChatHistoryEpoch] = useState(0);
  const [showKhelgharGamePicker, setShowKhelgharGamePicker] = useState(false);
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
  const [gProfileComplete, setGProfileComplete] = useState(true);
  const [gSending, setGSending] = useState(false);
  const [gVoiceOpen, setGVoiceOpen] = useState(false);
  const [gSpeakingId, setGSpeakingId] = useState<string | null>(null);
  useEffect(() => {
    if (!isOpen || tab !== 'chat' || activeFriend?.uid !== KHELGHAR_CONTACT.uid) {
      stopGSpeech();
      setGSpeakingId(null);
      setGVoiceOpen(false);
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

  // Keep latest message visible when soft keyboard opens on Android/iOS
  useEffect(() => {
    if (tab !== 'chat') return;
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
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
          params.delete('incomingCall');
          params.delete('openChat');
          params.delete('callId');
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
      return;
    }
    const loadFriends = () => {
      getFriendsProfiles(friendRequests, currentUser.uid)
        .then((list) => {
          setFriends(list);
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
        .catch(() => {});
    };
    loadFriends();
    if (!isOpen || tab === 'chat') return;
    const poll = setInterval(loadFriends, 12_000);
    return () => clearInterval(poll);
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
    if (!currentUser || !activeFriend || tab !== 'chat') return;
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
            setTimeout(() => {
              const feed = feedRef.current;
              if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'auto' });
            }, 60);
          }
        })
        .catch((error) => {
          if (live) setInviteError(error instanceof Error ? error.message : 'G को इतिहास लोड भएन।');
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
    const unsub = subscribeChatMessages(chatId, currentUser.uid, (msgs) => {
      setMessages(msgs);
      setTimeout(() => {
        const feed = feedRef.current;
        if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
      }, 60);
    });
    return () => unsub();
  }, [currentUser, activeFriend, tab, chatHistoryEpoch, childMode, gMode]);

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
    const text = chatText;
    if (activeFriend.uid === KHELGHAR_CONTACT.uid) {
      await sendMessageToG(text);
      return;
    }
    setChatText('');
    try {
      await sendChatMessage({
        sender: currentUser,
        recipientUid: activeFriend.uid,
        text,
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
    try {
      await sendPrivateChatFile({ sender: currentUser, recipientUid: activeFriend.uid, file });
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'फाइल पठाउन सकिएन।');
    } finally {
      setSendingFile(false);
    }
  };

  const cancelVoiceRecording = () => {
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
    recorderRef.current?.stop();
  };

  const handleSendVoicePreview = async () => {
    if (!voicePreview || !currentUser || !activeFriend || sendingFile) return;
    setSendingFile(true);
    setInviteError('');
    try {
      await sendPrivateChatFile({ sender: currentUser, recipientUid: activeFriend.uid, file: voicePreview });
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
      if (!freshFriend || !isUserOnline(freshFriend)) {
        setInviteError(`${activeFriend.displayName} अहिले अनलाइन हुनुहुन्न (Offline)।`);
        setShowInvitePicker(false);
        setFriends((prev) => (freshFriend ? prev.map((f) => (f.uid === freshFriend.uid ? freshFriend : f)) : prev));
        return;
      }

      setShowInvitePicker(false);
      const gameMeta = GAMES_CATALOG.find((g) => g.id === gameType)!;
      if (invitingIntoWaitingGroup && activeRoom) {
        if (activeRoom.players.length >= activeRoom.maxPlayers) {
          setInviteError('Group Room का सबै सिट भरिएका छन्।');
          return;
        }
        const expiresAtMs = getServerNowMs() + 45_000;
        const updated = await updateGameRoom(activeRoom, {
          gameState: {
            ...activeRoom.gameState,
            _invite: {
              toUid: freshFriend.uid,
              toName: freshFriend.displayName,
              fromUid: currentUser.uid,
              fromName: currentUser.displayName,
              expiresAtMs,
              preserveRoom: true,
            },
          },
        });
        await sendChatMessage({
          sender: currentUser,
          recipientUid: freshFriend.uid,
          text: `👥 ${gameMeta.titleNe} Group Room मा आउन निमन्त्रणा (Room: ${activeRoom.roomCode})`,
          inviteRoomId: activeRoom.id,
          inviteGameType: 'CHALLENGE',
        });
        onStartOutgoingChallenge(updated, freshFriend, true);
        setInviteError('');
        setStatusMsg(`${freshFriend.displayName} लाई Group Room मा बोलाइयो।`);
        return;
      }
      const baseState = buildInitialGameState(gameType);
      const room = await createGameRoom({
        host: currentUser,
        gameType,
        maxPlayers: 2,
        isPublic: false,
        initialGameState: baseState,
      });
      const inviteExpiresAtMs = getServerNowMs() + 45_000;
      const invitedRoom = await updateGameRoom(room, {
        gameState: {
          ...room.gameState,
          _invite: {
            toUid: freshFriend.uid,
            toName: freshFriend.displayName,
            fromUid: currentUser.uid,
            fromName: currentUser.displayName,
            expiresAtMs: inviteExpiresAtMs,
          },
        },
      });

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

      await sendChatMessage({
        sender: currentUser,
        recipientUid: freshFriend.uid,
        text: `🎮 ${gameMeta.titleNe} खेल्न अनुरोध पठाइयो (Room: ${invitedRoom.roomCode})`,
        inviteRoomId: invitedRoom.id,
        inviteGameType: 'CHALLENGE',
      });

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
      if (!fresh || !isUserOnline(fresh)) throw new Error('यो साथी अहिले अफलाइन हुनुहुन्छ।');
      const expiresAtMs = getServerNowMs() + 45_000;
      const updated = await updateGameRoom(activeRoom, {
        gameState: {
          ...activeRoom.gameState,
          _invite: {
            toUid: fresh.uid,
            toName: fresh.displayName,
            fromUid: currentUser.uid,
            fromName: currentUser.displayName,
            expiresAtMs,
            preserveRoom: true,
          },
        },
      });
      const game = GAMES_CATALOG.find((g) => g.id === activeRoom.gameType);
      await sendChatMessage({
        sender: currentUser,
        recipientUid: fresh.uid,
        text: `👥 ${game?.titleNe || 'गेम'} Group Room मा आउन निमन्त्रणा (Room: ${activeRoom.roomCode})`,
        inviteRoomId: activeRoom.id,
        inviteGameType: 'CHALLENGE',
      });
      onStartOutgoingChallenge(updated, fresh, true);
      setStatusMsg(`${fresh.displayName} लाई निमन्त्रणा पठाइयो।`);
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

  void handleAddKhelgharToCurrentGroup;

  return (
    <>
      {currentUser &&
        !childMode &&
        callableContacts.map((friend) => (
          <PrivateCall key={'global-call-' + friend.uid} currentUser={currentUser} friend={friend} backgroundOnly />
        ))}

      {isOpen && (
        <div className="gchautari-social-overlay fixed inset-0 z-50 flex w-screen max-w-full justify-end overflow-hidden bg-[#0E141B]">
          {!currentUser && (
            <main className="absolute inset-0 z-[100] flex min-h-0 flex-col overflow-y-auto bg-[#0E141B] text-white">
              <header className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#141E2B] px-4 py-3.5 shadow-lg">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/25 via-cyan-500/20 to-violet-500/30 text-xl font-black text-emerald-100 shadow-lg">
                    G
                  </div>
                  <div className="min-w-0">
                    <h1 className="truncate text-base font-black tracking-wide">G CHAUTARI</h1>
                    <p className="text-[10px] tracking-wider text-emerald-200/70">CONNECT · TALK · SHARE</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="shrink-0 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg"
                >
                  Login / Sign Up
                </button>
              </header>
              <section className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 py-8">
                <div className="mb-8 text-center">
                  <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center rounded-[2rem] border border-emerald-300/25 bg-gradient-to-br from-emerald-400/20 via-cyan-500/20 to-violet-500/25 text-5xl font-black text-emerald-100 shadow-2xl">
                    G
                  </div>
                  <p className="mb-2 text-xs font-semibold tracking-[0.24em] text-emerald-200/75">WELCOME TO</p>
                  <h2 className="text-3xl font-black tracking-tight text-white">G Chautari</h2>
                  <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-300">
                    साथीहरूसँग च्याट गर्नुहोस्, आवाज/भिडियो कल गर्नुहोस् र आफ्नो AI साथी G सँग गफ गर्नुहोस्।
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-2xl border border-sky-300/15 bg-sky-500/10 px-2 py-4 text-center">
                    <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-600 text-white shadow-lg">
                      <MessageSquare className="h-6 w-6" />
                    </span>
                    <strong className="block text-sm">Chat</strong>
                    <span className="mt-1 block text-[10px] text-sky-100/70">Private & Group</span>
                  </div>
                  <div className="rounded-2xl border border-emerald-300/15 bg-emerald-500/10 px-2 py-4 text-center">
                    <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg">
                      <Phone className="h-6 w-6" />
                    </span>
                    <strong className="block text-sm">Call</strong>
                    <span className="mt-1 block text-[10px] text-emerald-100/70">Voice & Video</span>
                  </div>
                  <div className="rounded-2xl border border-violet-300/15 bg-violet-500/10 px-2 py-4 text-center">
                    <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600 text-white shadow-lg">
                      <Bot className="h-6 w-6" />
                    </span>
                    <strong className="block text-sm">G</strong>
                    <span className="mt-1 block text-[10px] text-violet-100/70">AI Companion</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="mt-8 w-full rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 py-4 text-sm font-bold text-white shadow-xl"
                >
                  सुरु गर्नुहोस् · Login / Create Account
                </button>
              </section>
            </main>
          )}

          {showDeleteConfirm &&
            createPortal(
              <div
                className="fixed inset-0 z-[11000] flex items-center justify-center bg-black/75 p-4"
                role="dialog"
                aria-modal="true"
                aria-label="च्याट इतिहास मेटाउने पुष्टि"
              >
                <div className="w-full max-w-sm rounded-2xl border border-rose-300/30 bg-[#17212D] p-4 shadow-2xl">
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

          <div className="gchautari-social-panel flex h-[100dvh] min-h-0 w-full min-w-0 max-w-none flex-col overflow-hidden bg-[#0E141B]">
            {/* Messenger / WhatsApp Header */}
            <header className="relative flex w-full min-w-0 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#141E2B]/95 px-3 py-2.5 backdrop-blur-xl">
              <div className="flex min-w-0 items-center gap-2">
                {tab === 'chat' && !childMode && (
                  <button
                    type="button"
                    onClick={() => setTab('friends')}
                    aria-label="साथी सूचीमा फर्कनुहोस्"
                    className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-200 active:bg-white/10"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                )}
                {tab !== 'chat' ? (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/25 via-cyan-500/20 to-violet-500/25 text-lg font-black text-emerald-100">
                    G
                  </div>
                ) : activeFriend ? (
                  <div className="relative shrink-0">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold text-white ring-1 ring-white/15"
                      style={{
                        backgroundColor:
                          activeFriend.uid === KHELGHAR_CONTACT.uid ? '#7C3AED' : activeFriend.avatarColor || '#059669',
                      }}
                    >
                      {activeFriend.uid === KHELGHAR_CONTACT.uid
                        ? 'G'
                        : activeFriend.displayName.slice(0, 1).toUpperCase()}
                    </div>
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
                      className={`truncate text-[11px] font-medium ${
                        activeFriend.uid === KHELGHAR_CONTACT.uid
                          ? 'text-violet-300'
                          : isUserOnline(activeFriend, nowTick)
                            ? 'text-emerald-300'
                            : 'text-slate-400'
                      }`}
                    >
                      {activeFriend.uid === KHELGHAR_CONTACT.uid
                        ? childMode || gMode === 'child'
                          ? 'बच्चा मोड · सधैँ उपलब्ध'
                          : 'AI साथी · सधैँ उपलब्ध'
                        : isUserOnline(activeFriend, nowTick)
                          ? 'Online'
                          : 'Offline'}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {tab !== 'chat' && currentUser && (
                  <NotificationsCenter
                    currentUser={currentUser}
                    onOpenNotification={async (item: AppNotification) => {
                      if (item.type === 'friend_request') {
                        setTab('friends');
                        setStatusMsg('नयाँ साथी अनुरोध आएको छ।');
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
                )}
                {tab !== 'chat' && (
                  <button
                    type="button"
                    onClick={onOpenProfile}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-slate-100 active:bg-white/15"
                    aria-label="Profile and settings"
                    title="Profile & Settings"
                  >
                    {currentUser ? (
                      <span className="text-sm font-bold">{currentUser.displayName.slice(0, 1).toUpperCase()}</span>
                    ) : (
                      <User className="h-5 w-5" />
                    )}
                  </button>
                )}

                {tab === 'chat' && activeFriend && activeFriend.uid === KHELGHAR_CONTACT.uid && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        stopGSpeech();
                        setGSpeakingId(null);
                        setGVoiceOpen((open) => !open);
                      }}
                      className={`flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                        gVoiceOpen
                          ? 'border-emerald-300/50 bg-emerald-600 text-white'
                          : 'border-violet-300/25 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30'
                      }`}
                      aria-label="G सँग Voice Chat"
                      title="Voice Chat"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      <span>Voice</span>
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
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('khelghar:start-call', { detail: { friendUid: activeFriend.uid, mode: 'audio' } })
                        )
                      }
                      className="flex h-10 w-10 items-center justify-center rounded-full text-emerald-300 hover:bg-emerald-500/15 active:bg-emerald-500/25"
                      aria-label="आवाज कल गर्नुहोस्"
                      title="आवाज कल"
                    >
                      <Phone className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent('khelghar:start-call', { detail: { friendUid: activeFriend.uid, mode: 'video' } })
                        )
                      }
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
                            className="fixed right-3 top-[4.25rem] z-[10000] w-52 rounded-2xl border border-white/15 bg-[#1B2532] p-1.5 shadow-2xl"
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
                            <button
                              type="button"
                              disabled={deletingChat}
                              onClick={() => {
                                setShowChatMenu(false);
                                setShowDeleteConfirm(true);
                              }}
                              className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-rose-200 hover:bg-rose-500/15 disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" />
                              {deletingChat ? 'हटाउँदै…' : 'च्याट हिस्ट्री मेटाउनुहोस्'}
                            </button>
                          </div>,
                          document.body
                        )}
                    </div>
                  </div>
                )}
              </div>
            </header>

            {/* Chats / Group Rooms Segmented Switch */}
            {currentUser && tab !== 'chat' && (
              <div className="grid grid-cols-2 gap-2 border-b border-white/[0.06] bg-[#121A24] px-3 py-2">
                <button
                  type="button"
                  onClick={() => setTab('friends')}
                  className={`flex h-10 items-center justify-center gap-2 rounded-xl text-xs font-semibold transition ${
                    tab === 'friends'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Chats</span>
                  {incomingRequests.length > 0 && (
                    <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {incomingRequests.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onOpenMultiplayer}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl bg-white/[0.04] text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08]"
                >
                  <Users className="h-4 w-4 text-emerald-300" />
                  <span>Group Rooms</span>
                </button>
              </div>
            )}

            {/* Main Drawer Body */}
            <div
              className={
                tab === 'chat'
                  ? 'flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden px-2.5 pb-2.5 pt-2'
                  : 'min-h-0 w-full min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 py-3'
              }
            >
              {!currentUser ? null : tab === 'friends' ? (
                <>
                  {/* Unified Messenger Search Bar: filters local chats + searches @username */}
                  <form onSubmit={handleSearch} className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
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
                        className="h-11 w-full rounded-full border border-white/[0.08] bg-[#1A2431] pl-10 pr-9 text-sm text-white placeholder:text-slate-400 focus:border-emerald-400/50 focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setSearchResult(null);
                            setSearchError('');
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:text-white"
                          aria-label="खोज खाली गर्नुहोस्"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {searchQuery.trim() && (
                      <button
                        type="submit"
                        disabled={searching}
                        className="h-11 shrink-0 rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {searching ? '…' : 'खोज्नुहोस्'}
                      </button>
                    )}
                  </form>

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
                        <div
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                          style={{ backgroundColor: searchResult.avatarColor }}
                        >
                          {searchResult.displayName.slice(0, 1).toUpperCase()}
                        </div>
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
                          setActiveFriend(KHELGHAR_CONTACT);
                          setMessages([]);
                          setInviteError('');
                          setShowKhelgharGamePicker(false);
                          setTab('chat');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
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

                    {friends.length === 0 ? (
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
                              setActiveFriend(fr);
                              setInviteError('');
                              setTab('chat');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveFriend(fr);
                                setInviteError('');
                                setTab('chat');
                              }
                            }}
                            className="flex min-h-[68px] cursor-pointer items-center justify-between gap-3 rounded-2xl px-2.5 py-2.5 transition hover:bg-white/[0.04] active:bg-white/[0.07]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-3">
                              <div className="relative shrink-0">
                                <div
                                  className="flex h-12 w-12 items-center justify-center rounded-full text-base font-bold text-white ring-1 ring-white/10"
                                  style={{ backgroundColor: fr.avatarColor }}
                                >
                                  {fr.displayName.slice(0, 1).toUpperCase()}
                                </div>
                                <span
                                  className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0E141B] ${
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
                                    <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                                      {timeLabel}
                                    </span>
                                  )}
                                </div>
                                <p className="truncate text-[13px] text-slate-400">{preview}</p>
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
                <div className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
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
                                className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/65 p-4"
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
                                <div className="relative z-[1] max-h-[75dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-emerald-300/25 bg-[#101B2A] p-3.5 shadow-2xl">
                                  <div className="mb-3 flex items-center justify-between">
                                    <span className="text-sm font-bold text-white">खेल छान्नुहोस्</span>
                                    <button
                                      type="button"
                                      onClick={() => setShowInvitePicker(false)}
                                      className="rounded-lg px-3 py-1.5 text-xs text-white/75 hover:bg-white/10"
                                    >
                                      बन्द ✕
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-2 gap-2">
                                    {GAMES_CATALOG.filter((g) => g.id !== 'yatra').map((g) => (
                                      <button
                                        key={g.id}
                                        type="button"
                                        disabled={inviting}
                                        onClick={() => handleInviteFriendToGame(g.id)}
                                        className="min-h-16 rounded-xl border border-white/10 bg-[#1B2A3C] p-3 text-left text-xs text-white transition hover:border-emerald-400/40 disabled:opacity-50"
                                      >
                                        <div className="font-semibold">{g.titleNe}</div>
                                        <div className="text-[10px] text-slate-400">{g.titleEn}</div>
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
                          <PrivateRoomMusic
                            key={[currentUser.uid, activeFriend.uid].sort().join('_')}
                            chatId={[currentUser.uid, activeFriend.uid].sort().join('_')}
                            currentUserUid={currentUser.uid}
                          />
                        </div>
                      )}

                      {activeFriend.uid === KHELGHAR_CONTACT.uid && (
                        <div className="mb-2 space-y-2">
                          <GOnboarding
                            onComplete={setGProfileComplete}
                            onChildModeChange={(active) => {
                              setChildMode(active);
                            }}
                          />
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
                            disabled={hasUnresolvedRoom || !gProfileComplete || (childMode && childGameLocked)}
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
                            <div className="relative z-20 grid grid-cols-2 gap-2 rounded-xl border border-violet-300/30 bg-[#171B31] p-2 shadow-xl">
                              {GAMES_CATALOG.map((game) => (
                                <button
                                  key={game.id}
                                  type="button"
                                  disabled={hasUnresolvedRoom || !gProfileComplete || (childMode && childGameLocked)}
                                  onClick={() => {
                                    onStartAiGame(game.id);
                                    onClose();
                                  }}
                                  className="rounded-lg border border-violet-500/25 bg-sky-600/15 p-2.5 text-left text-xs text-violet-50 disabled:opacity-40"
                                >
                                  {game.titleNe}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Conversation Feed */}
                      <div
                        ref={feedRef}
                        className="min-h-0 w-full min-w-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden overscroll-contain px-0.5 py-1"
                      >
                        {messages.length === 0 && !gSending ? (
                          activeFriend.uid === KHELGHAR_CONTACT.uid ? (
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
                            const isGameSignal = Boolean(m.inviteGameType);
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
                              Boolean(m.inviteRoomId) && !isSystemLog && m.inviteGameType !== 'CHALLENGE';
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
                                sourceText.match(/(?:क्यारम|Carrom|लुडो|Ludo|कौडी|बाघचाल)/i)?.[0] ||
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

                            return (
                              <React.Fragment key={m.id}>
                                {showDayDivider && (
                                  <div className="my-2 flex justify-center">
                                    <span className="rounded-full bg-[#17212D]/90 px-3 py-1 text-[11px] font-medium text-slate-300">
                                      {dayLabel}
                                    </span>
                                  </div>
                                )}
                                <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                                  <div
                                    className={`max-w-[82%] space-y-1.5 rounded-2xl px-3.5 py-2 text-[14.5px] leading-snug shadow-sm ${
                                      isMe
                                        ? 'rounded-br-sm bg-[#0B5D4E] text-[#F1FBF7]'
                                        : isGMessage
                                          ? 'rounded-bl-sm border border-violet-300/20 bg-gradient-to-br from-[#23203D] to-[#1A2538] text-[#F5EFE6]'
                                          : 'rounded-bl-sm border border-white/[0.06] bg-[#1B2532] text-[#EDF2F7]'
                                    }`}
                                  >
                                    {isGameSignal ? (
                                      <div className="flex items-center gap-2">
                                        <span className="text-base">🎮</span>
                                        <span className="font-semibold">{shortSignal.game}</span>
                                        <span className="text-xs opacity-90">· {shortSignal.label}</span>
                                      </div>
                                    ) : m.payloadKind === 'file' || m.payloadKind === 'voice' ? (
                                      <PrivateAttachment item={m} />
                                    ) : isGMessage ? (
                                      <div className="space-y-1.5">
                                        <FormattedGText text={m.text} />
                                        <div className="flex justify-end">
                                          <button
                                            type="button"
                                            onClick={() => {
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
                                            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[10px] text-violet-200/80 hover:bg-white/10 hover:text-white"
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
                                      <p className="whitespace-pre-wrap break-words">{m.text}</p>
                                    )}

                                    {suggestedGame && (
                                      <button
                                        type="button"
                                        disabled={hasUnresolvedRoom || !gProfileComplete || (childMode && childGameLocked)}
                                        onClick={() => {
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
                                        onClick={() => handleJoinInviteFromChat(m.inviteRoomId)}
                                        className="w-full cursor-pointer rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                                      >
                                        रुम {m.inviteRoomId} मा जोडिनुहोस् →
                                      </button>
                                    )}

                                    {/* WhatsApp-style inline timestamp & delivery ticks */}
                                    <div className="flex items-center justify-end gap-1.5 pt-0.5 text-[10px] leading-none opacity-80">
                                      {timeStr && <span className="tabular-nums">{timeStr}</span>}
                                      {isMe && !isGameSignal && activeFriend.uid !== KHELGHAR_CONTACT.uid && m.deliveryStatus && (
                                        m.deliveryStatus === 'failed' ? (
                                          <button
                                            type="button"
                                            onClick={() => {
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
                                        ) : m.deliveryStatus === 'delivered' ? (
                                          <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="प्राप्त भयो" />
                                        ) : m.deliveryStatus === 'stored' ? (
                                          <Check className="h-3.5 w-3.5 text-emerald-200" aria-label="पठाइयो" />
                                        ) : (
                                          <Clock className="h-3 w-3 text-white/75" aria-label="पठाउँदै" />
                                        )
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </React.Fragment>
                            );
                          })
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
                                disabled={sendingFile}
                                onClick={() => fileInputRef.current?.click()}
                                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1A2431] text-slate-200 hover:bg-white/15 disabled:opacity-50"
                                aria-label="फोटो वा फाइल पठाउनुहोस्"
                                title="फोटो वा फाइल पठाउनुहोस्"
                              >
                                <Paperclip className="h-5 w-5" />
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
                              onChange={(e) => setChatText(e.target.value)}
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
          </div>
        </div>
      )}
    </>
  );
};
