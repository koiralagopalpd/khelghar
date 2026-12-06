import { createPortal } from 'react-dom';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Gamepad2,
  MessageSquare,
  MoreVertical,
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


const KHELGHAR_CONTACT: UserProfile = { uid: 'khelghar-ai', username: 'g', usernameLower: 'g', displayName: 'G', avatarColor: '#7C3AED', totalScore: 0, wins: 0, losses: 0, gamesPlayed: 0, ludoWins: 0, kaudiWins: 0, baghChalWins: 0, carromWins: 0, isPublicProfile: false };

const G_STARTER_PROMPTS = [
  'रमाइलो नेपाली कथा सुनाऊ',
  'English बोल्न अभ्यास गरौँ',
  'आज बाघचाल खेलौँ',
  'पढाइमा सहयोग चाहियो',
];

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
  return url ? <audio controls src={url} className="flex-1 min-w-0 h-10" /> : null;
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
  if (type.startsWith('image/')) return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={item.fileName || 'फोटो'} className="max-w-full max-h-56 rounded-lg object-contain" /></a>;
  if (type.startsWith('video/')) return <video src={url} controls playsInline className="max-w-full max-h-56 rounded-lg" />;
  if (type.startsWith('audio/')) return <audio src={url} controls className="max-w-full" />;
  return <a href={url} download={item.fileName || 'khelghar-file'} className="text-xs underline break-all">⬇️ {item.fileName || 'फाइल डाउनलोड गर्नुहोस्'}</a>;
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
    } catch { return 'friends'; }
  });
  useEffect(() => { if (!currentUser) setTab('friends'); }, [currentUser]);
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
      return sessionStorage.getItem('gchautari.childSession') ? KHELGHAR_CONTACT : saved ? JSON.parse(saved) as UserProfile : null;
    } catch { return null; }
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [sendingFile, setSendingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [voicePreview, setVoicePreview] = useState<File | null>(null);
  const [showInvitePicker, setShowInvitePicker] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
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
  const [gVoiceAutoSignal, setGVoiceAutoSignal] = useState(0);
  const [gSpeakerOn, setGSpeakerOn] = useState(true);
  const [gSpeakingId, setGSpeakingId] = useState<string | null>(null);
  const [voiceLangState, setVoiceLangState] = useState<'ne-NP' | 'en-US'>('ne-NP');
  const gVoiceOpenRef = useRef(false);
  const gSpeakerOnRef = useRef(true);
  useEffect(() => { gVoiceOpenRef.current = gVoiceOpen; }, [gVoiceOpen]);
  useEffect(() => { gSpeakerOnRef.current = gSpeakerOn; }, [gSpeakerOn]);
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
        const response = await fetch('/api/family', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'child_tick', childToken, gameActive }) });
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
    const onVisible = () => { if (document.visibilityState === 'visible') void tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [childMode, selectedGame, activeRoom?.status]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try { localStorage.setItem('khelghar.social.tab', tab); } catch {}
  }, [tab]);
  useEffect(() => {
    if (selectedGame || (isOpen && activeRoom?.status === 'waiting' && activeRoom.maxPlayers > 2)) setTab('friends');
  }, [selectedGame, isOpen, activeRoom?.id, activeRoom?.status, activeRoom?.maxPlayers]);

  useEffect(() => {
    if (!isOpen || !currentUser) return;
    const params = new URLSearchParams(window.location.search);
    const incomingChat = params.get("incomingCall") || params.get("openChat");
    if (!incomingChat) return;
    const parts = incomingChat.split("_");
    const friendUid = parts.find((uid) => uid && uid !== currentUser.uid);
    if (!friendUid) return;
    let live = true;
    setTab("chat");
    void getUserProfile(friendUid).then((profile) => {
      if (live && profile) {
        setActiveFriend(profile);
        params.delete("incomingCall");
        params.delete("openChat");
        params.delete("callId");
        const query = params.toString();
        window.history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
      }
    }).catch(() => {});
    return () => { live = false; };
  }, [isOpen, currentUser?.uid]);

  useEffect(() => {
    try {
      if (activeFriend) localStorage.setItem('khelghar.social.friend', JSON.stringify(activeFriend));
      else localStorage.removeItem('khelghar.social.friend');
    } catch {}
  }, [activeFriend]);

  const incomingRequests = useMemo(
    () =>
      friendRequests.filter(
        (r) => currentUser && r.toUid === currentUser.uid && r.status === 'pending'
      ),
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

  const outgoingRequests = useMemo(
    () =>
      friendRequests.filter(
        (r) => currentUser && r.fromUid === currentUser.uid && r.status === 'pending'
      ),
    [friendRequests, currentUser]
  );

  // Load & periodically refresh accepted friends profiles (for real-time Online/Offline status)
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
            // Keep the persisted friend while the accepted-friends list is still loading
            // or temporarily incomplete after a page refresh.
            return list.find((f) => f.uid === wantedUid) ?? prev ?? (() => {
              try {
                const raw = localStorage.getItem('khelghar.social.friend');
                return raw ? JSON.parse(raw) as UserProfile : null;
              } catch { return null; }
            })();
          });
          setNowTick(getServerNowMs());
        })
        .catch(() => {});
    };
    loadFriends();
    // Friend-profile polling is useful on the friends list, but repeatedly
    // replacing profile objects while a chat is open causes needless chat
    // rerenders that look like a visible heartbeat/refresh. App presence and
    // call-inbox heartbeats continue independently in App/PrivateCall.
    if (!isOpen || tab === 'chat') return;
    const poll = setInterval(loadFriends, 12_000);
    return () => clearInterval(poll);
  }, [friendRequests, currentUser, isOpen, tab]);

  // Close the chat options menu whenever the user taps outside it.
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

  // Android/browser Back from an individual chat returns to the friends list.
  useEffect(() => {
    const handleSocialBack = () => {
      if (tab !== 'chat') return;
      if (childMode) {
        // Keep child mode isolated; Back opens the parent-PIN exit prompt.
        window.dispatchEvent(new Event('gchautari-child-back'));
        return;
      }
      setTab('friends');
      setShowInvitePicker(false);
      setShowDeleteConfirm(false);
      setInviteError('');
    };
    window.addEventListener('khelghar-social-back', handleSocialBack);
    return () => window.removeEventListener('khelghar-social-back', handleSocialBack);
  }, [tab, childMode]);

  // G AI chat history is loaded from the authenticated Cloudflare API.
  useEffect(() => {
    if (!currentUser || !activeFriend || tab !== 'chat') return;
    if (activeFriend.uid === KHELGHAR_CONTACT.uid) {
      let live = true;
      const childToken = sessionStorage.getItem('gchautari.childSession') || '';
      const activeMode = childMode ? 'child' : gMode;
      fetch('/api/g/chat?mode=' + encodeURIComponent(activeMode), {
        credentials: 'include',
        headers: childToken ? { 'x-child-session': childToken } : {},
      })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'G को च्याट इतिहास लोड भएन।');
          if (live) setMessages(Array.isArray(data.items) ? data.items : []);
        })
        .catch((error) => { if (live) setInviteError(error instanceof Error ? error.message : 'G को इतिहास लोड भएन।'); });
      return () => { live = false; };
    }
    const [a, b] =
      currentUser.uid < activeFriend.uid
        ? [currentUser.uid, activeFriend.uid]
        : [activeFriend.uid, currentUser.uid];
    const chatId = `${a}_${b}`;
    const unsub = subscribeChatMessages(chatId, currentUser.uid, (msgs) => {
      setMessages(msgs);
      setTimeout(() => {
        const feed = messagesEndRef.current?.parentElement;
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
      setChatHistoryEpoch(value => value + 1);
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
        setSearchError('यो username भएको खेलाडी फेला परेन।');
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
    setMessages((previous) => [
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
    ].slice(-80));
    setTimeout(() => {
      const feed = messagesEndRef.current?.parentElement;
      if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
    }, 40);
    try {
      const childToken = sessionStorage.getItem('gchautari.childSession') || '';
      const activeMode = childMode ? 'child' : gMode;
      const response = await fetch('/api/g/chat', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', ...(childToken ? { 'x-child-session': childToken } : {}) },
        body: JSON.stringify({ text, mode: activeMode }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `G सन्देश पठाउन सकिएन (HTTP ${response.status})।`);
      if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('G बाट उत्तर आएन। फेरि प्रयास गर्नुहोस्।');
      const suggestedGameType = GAMES_CATALOG.some((g) => g.id === data.suggestedGame)
        ? (data.suggestedGame as GameType)
        : undefined;
      const replyId = crypto.randomUUID();
      setMessages((previous) => [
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
      ].slice(-80));
      setTimeout(() => {
        const feed = messagesEndRef.current?.parentElement;
        if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
      }, 60);
      if (gVoiceOpenRef.current && gSpeakerOnRef.current) {
        setGSpeakingId(replyId);
        speakGText(data.reply, () => {
          setGSpeakingId((cur) => (cur === replyId ? null : cur));
          if (gVoiceOpenRef.current) {
            setGVoiceAutoSignal((v) => v + 1);
          }
        });
      }
    } catch (err) {
      setMessages((previous) => previous.filter((m) => m.id !== tempUserId));
      setChatText(text);
      setInviteError(err instanceof Error ? err.message : 'G सँग कुरा गर्न सकिएन।');
    } finally {
      setGSending(false);
    }
  };

  const sendAudioToG = async (blob: Blob) => {
    if (!currentUser || !blob.size || gSending) return;
    setGSending(true);
    setInviteError('');
    try {
      const audioBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('आवाज पढ्न सकिएन।'));
        reader.readAsDataURL(blob);
      });
      const childToken = sessionStorage.getItem('gchautari.childSession') || '';
      const activeMode = childMode ? 'child' : gMode;
      const response = await fetch('/api/g/voice', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', ...(childToken ? { 'x-child-session': childToken } : {}) },
        body: JSON.stringify({ audioBase64, mimeType: blob.type || 'audio/webm', mode: activeMode }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `आवाज सन्देश पठाउन सकिएन (HTTP ${response.status})।`);
      if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('G बाट उत्तर आएन।');
      const suggestedGameType = GAMES_CATALOG.some((g) => g.id === data.suggestedGame)
        ? (data.suggestedGame as GameType)
        : undefined;
      const replyId = crypto.randomUUID();
      const now = Date.now();
      setMessages((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          senderUid: currentUser.uid,
          senderName: currentUser.displayName || 'तपाईं',
          participants: [currentUser.uid, KHELGHAR_CONTACT.uid],
          text: String(data.transcript || 'आवाज सन्देश'),
          createdAt: now,
          inviteRoomId: '',
          inviteGameType: '',
        },
        {
          id: replyId,
          senderUid: 'khelghar-ai',
          senderName: 'G',
          participants: [currentUser.uid, KHELGHAR_CONTACT.uid],
          text: data.reply,
          createdAt: now + 1,
          inviteRoomId: '',
          inviteGameType: '',
          ...(suggestedGameType ? { suggestedGameType } : {}),
        },
      ].slice(-80));
      setTimeout(() => {
        const feed = messagesEndRef.current?.parentElement;
        if (feed) feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
      }, 60);
      if (gVoiceOpenRef.current && gSpeakerOnRef.current) {
        setGSpeakingId(replyId);
        speakGText(data.reply, () => {
          setGSpeakingId((cur) => (cur === replyId ? null : cur));
          if (gVoiceOpenRef.current) {
            setGVoiceAutoSignal((v) => v + 1);
          }
        });
      }
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'आवाज सन्देश पठाउन सकिएन।');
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
    if (file.size > 50 * 1024 * 1024) { setInviteError('फाइलको अधिकतम आकार ५० MB हो।'); return; }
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

  const handleVoiceMessage = async () => {
    if (!isRecordingVoice) {
      if (!currentUser || !activeFriend || sendingFile) return;
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('यो ब्राउजरमा Voice Message सुविधा उपलब्ध छैन।');
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
        const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        voiceChunksRef.current = [];
        recorderStreamRef.current = stream;
        recorderRef.current = recorder;
        recorder.ondataavailable = (event) => { if (event.data.size) voiceChunksRef.current.push(event.data); };
        recorder.onstop = async () => {
          const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          stream.getTracks().forEach((track) => track.stop());
          recorderStreamRef.current = null;
          recorderRef.current = null;
          setIsRecordingVoice(false);
          if (!blob.size || !currentUser || !activeFriend) return;
          const extension = blob.type.includes('mp4') ? 'm4a' : 'webm';
          const voiceFile = new File([blob], 'voice-message-' + Date.now() + '.' + extension, { type: blob.type || 'audio/webm' });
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
    const invitingIntoWaitingGroup = activeRoom?.status === 'waiting' && activeRoom.playerUids.includes(currentUser?.uid || '');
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
        setFriends((prev) =>
          freshFriend ? prev.map((f) => (f.uid === freshFriend.uid ? freshFriend : f)) : prev
        );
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
      // Create the room first; start the 45-second response window only after
      // the room is available in both D1 and the Durable Object.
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
        localStorage.setItem('khelghar.outgoingChallenge', JSON.stringify({
          roomId: invitedRoom.id,
          gameType,
          targetUser: freshFriend,
          expiresAtMs: inviteExpiresAtMs,
        }));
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
      try { localStorage.removeItem('khelghar.outgoingChallenge'); } catch {}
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

  return (
    <>
      {currentUser && !childMode && friends.map((friend) => <PrivateCall key={"global-call-" + friend.uid} currentUser={currentUser} friend={friend} backgroundOnly />)}
      {isOpen && <div className="fixed inset-0 z-50 w-screen max-w-full overflow-hidden bg-[#10141D] flex justify-end">
      {!currentUser && (
        <main className="absolute inset-0 z-[100] flex min-h-0 flex-col overflow-y-auto bg-[#10141D] text-white">
          <header className="flex items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-[#172B3B] via-[#18212D] to-[#24233B] px-4 py-4 shadow-lg">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-cyan-200/20 bg-gradient-to-br from-cyan-400/25 via-blue-500/20 to-violet-500/30 text-xl font-black text-cyan-100 shadow-lg">G</div>
              <div className="min-w-0"><h1 className="truncate text-base font-black tracking-wide">G CHAUTARI</h1><p className="text-[10px] tracking-wider text-cyan-100/65">CONNECT · TALK · SHARE</p></div>
            </div>
            <button type="button" onClick={onRequireLogin} className="shrink-0 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-blue-950/30">Login / Sign Up</button>
          </header>
          <section className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 py-8">
            <div className="mb-8 text-center">
              <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center rounded-[2rem] border border-cyan-200/20 bg-gradient-to-br from-cyan-400/20 via-blue-500/20 to-violet-500/25 text-5xl font-black text-cyan-100 shadow-2xl shadow-blue-950/30">G</div>
              <p className="mb-2 text-xs font-semibold tracking-[0.24em] text-cyan-200/70">WELCOME TO</p>
              <h2 className="text-3xl font-black tracking-tight text-white">G Chautari</h2>
              <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-300">Stay connected with friends, make voice and video calls, and talk with your AI companion G.</p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-2xl border border-sky-300/15 bg-gradient-to-br from-sky-500/20 to-blue-700/20 px-2 py-4 text-center">
                <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500 text-white shadow-lg"><MessageSquare className="h-6 w-6"/></span><strong className="block text-sm">Chat</strong><span className="mt-1 block text-[10px] text-sky-100/70">Private & Group</span>
              </div>
              <div className="rounded-2xl border border-emerald-300/15 bg-gradient-to-br from-emerald-500/20 to-green-700/20 px-2 py-4 text-center">
                <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg"><Phone className="h-6 w-6"/></span><strong className="block text-sm">Call</strong><span className="mt-1 block text-[10px] text-emerald-100/70">Voice & Video</span>
              </div>
              <div className="rounded-2xl border border-violet-300/15 bg-gradient-to-br from-violet-500/20 to-purple-700/20 px-2 py-4 text-center">
                <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600 text-white shadow-lg"><Bot className="h-6 w-6"/></span><strong className="block text-sm">G</strong><span className="mt-1 block text-[10px] text-violet-100/70">AI Companion</span>
              </div>
            </div>
            <button type="button" onClick={onRequireLogin} className="mt-8 w-full rounded-2xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-600 py-4 text-sm font-bold text-white shadow-xl shadow-blue-950/30">Get Started · Login / Create Account</button>
            <p className="mt-4 text-center text-[11px] text-slate-500">Sign in to access your private and group spaces.</p>
          </section>
        </main>
      )}

      {showDeleteConfirm && createPortal(
        <div className="fixed inset-0 z-[11000] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="च्याट इतिहास मेटाउने पुष्टि">
          <div className="w-full max-w-sm rounded-2xl border border-rose-300/30 bg-[#17212D] p-4 shadow-2xl">
            <h3 className="text-sm font-bold text-white">च्याट हिस्ट्री मेटाउने?</h3>
            <p className="mt-2 text-xs leading-5 text-white/70">यो च्याटको इतिहास तपाईंको खाताबाट मात्र हट्छ। अर्को व्यक्तिको च्याटमा असर पर्दैन।</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" disabled={deletingChat} onClick={() => setShowDeleteConfirm(false)} className="rounded-xl bg-white/10 px-3 py-2.5 text-xs font-semibold text-white">रद्द गर्नुहोस्</button>
              <button type="button" disabled={deletingChat} onClick={() => { setShowDeleteConfirm(false); void handleDeleteChatHistory(); }} className="rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{deletingChat ? 'हटाउँदै…' : 'मेटाउनुहोस्'}</button>
            </div>
          </div>
        </div>, document.body
      )}
      <div className="w-full min-w-0 max-w-none h-[100dvh] min-h-0 overflow-x-hidden overflow-y-hidden bg-[#10141D] flex flex-col">
        {/* Drawer Header */}
        <div className="relative w-full min-w-0 shrink-0 px-4 py-3.5 border-b border-white/[0.08] bg-gradient-to-r from-[#172B3B] via-[#18212D] to-[#24233B] backdrop-blur-xl shadow-lg shadow-black/20 flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            {tab === 'chat' && !childMode && (
              <button
                type="button"
                onClick={() => setTab('friends')}
                aria-label="साथी सूचीमा फर्कनुहोस्"
                className="shrink-0 rounded-lg p-1.5 text-amber-200 hover:bg-white/10"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            {tab !== 'chat' && (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-200/20 bg-gradient-to-br from-cyan-400/25 via-blue-500/20 to-violet-500/30 text-lg font-black text-cyan-100 shadow-lg shadow-cyan-950/30">G</div>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold tracking-wide text-white leading-tight truncate">
                {tab === 'chat' && activeFriend ? activeFriend.displayName : 'G CHAUTARI'}
              </h2>
              {tab !== 'chat' && <p className="mt-0.5 text-[10px] tracking-wide text-cyan-100/60">YOUR CHAUTARI · CHAT · CALL · G</p>}
              {tab === 'chat' && activeFriend && (
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span
                    aria-label={activeFriend.uid === KHELGHAR_CONTACT.uid || isUserOnline(activeFriend, nowTick) ? 'अनलाइन' : 'अफलाइन'}
                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${activeFriend.uid === KHELGHAR_CONTACT.uid || isUserOnline(activeFriend, nowTick) ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.65)]' : 'bg-zinc-500'}`}
                  />
                  <span className={`text-[10px] font-medium truncate ${activeFriend.uid === KHELGHAR_CONTACT.uid || isUserOnline(activeFriend, nowTick) ? 'text-emerald-300' : 'text-zinc-400'}`}>
                    {activeFriend.uid === KHELGHAR_CONTACT.uid || isUserOnline(activeFriend, nowTick) ? 'Online' : 'Offline'}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {tab !== 'chat' && currentUser && (
              <NotificationsCenter currentUser={currentUser} onOpenNotification={async (item: AppNotification) => {
                if (item.type === 'friend_request') { setTab('friends'); setStatusMsg('नयाँ साथी अनुरोध आएको छ। Friend Requests मा हेर्नुहोस्।'); return; }
                const uid = item.actorUid;
                if (uid) {
                  const friend = await getUserProfile(uid).catch(() => null);
                  if (friend) { setActiveFriend(friend); setTab('chat'); }
                }
              }} />
            )}
            {tab !== 'chat' && (
              <button type="button" onClick={onOpenProfile} className="rounded-xl border border-cyan-300/20 bg-gradient-to-br from-cyan-400/15 to-violet-400/15 p-2.5 text-cyan-100 shadow-lg shadow-cyan-950/20 hover:border-cyan-200/40 hover:bg-cyan-300/20 transition-all" aria-label="Profile and settings" title="Profile and settings">
                <User className="h-5 w-5" />
              </button>
            )}
            {tab === 'chat' && activeFriend && activeFriend.uid === KHELGHAR_CONTACT.uid && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (gVoiceOpen) {
                      stopGSpeech();
                      setGSpeakingId(null);
                      setGVoiceOpen(false);
                    } else {
                      setGVoiceOpen(true);
                      setGVoiceAutoSignal((v) => v + 1);
                    }
                  }}
                  className={`flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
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
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 disabled:opacity-40"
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
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('khelghar:start-call', { detail: { friendUid: activeFriend.uid, mode: 'audio' } }))} className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-700/80 text-white" aria-label="आवाज कल गर्नुहोस्" title="आवाज कल"><Phone className="h-4 w-4" /></button>
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('khelghar:start-call', { detail: { friendUid: activeFriend.uid, mode: 'video' } }))} className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-700/80 text-white" aria-label="भिडियो कल गर्नुहोस्" title="भिडियो कल"><Video className="h-4 w-4" /></button>
              </div>
            )}
            {tab === 'chat' && activeFriend && activeFriend.uid !== KHELGHAR_CONTACT.uid && (
              <div ref={chatMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowChatMenu(value => !value)}
                  className="rounded-lg p-2 text-[#D8C6AE] hover:bg-white/10"
                  aria-label="च्याट विकल्प"
                  aria-expanded={showChatMenu}
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
                {showChatMenu && createPortal(
                  <div ref={chatMenuPortalRef} className="fixed right-3 top-[4.5rem] z-[10000] w-52 rounded-xl border border-white/15 bg-[#253342] p-1.5 shadow-2xl">
                    <button
                      type="button"
                      disabled={inviting || (hasUnresolvedRoom && !(activeRoom?.status === 'waiting' && activeRoom.playerUids.includes(currentUser?.uid || '')))}
                      onClick={() => {
                        setShowChatMenu(false);
                        setInviteError('');
                        if (selectedGame) void handleInviteFriendToGame(selectedGame);
                        else setShowInvitePicker(value => !value);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-emerald-200 hover:bg-emerald-500/15 disabled:opacity-50"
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
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-rose-200 hover:bg-rose-500/15 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      {deletingChat ? 'हटाउँदै…' : 'च्याट हिस्ट्री मेटाउनुहोस्'}
                    </button>
                  </div>,
                  document.body
                )}
              </div>
            )}

          </div>
        </div>

        {/* Main navigation is shown only outside a private chat. */}
        {currentUser && tab !== 'chat' && (
        <div className="px-4 pt-3 pb-3 border-b border-white/[0.08] bg-gradient-to-r from-[#172B3B] to-[#20283A] flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('friends')}
            aria-label="साथीहरू"
            title="साथीहरू"
            className={`flex-1 py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              tab === 'friends' ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-lg shadow-amber-950/30' : 'bg-white/[0.05] text-[#CBBBA6] hover:bg-white/10'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            <span className="text-[10px]">Private Chat Rooms</span>
            <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[9px]">{friends.length + 1}</span>
            {incomingRequests.length > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded bg-rose-500 text-white text-[10px]">
                {incomingRequests.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onOpenMultiplayer}
            aria-label="Group Rooms"
            title="Group Rooms"
            className="flex-1 min-w-0 py-2.5 px-1 rounded-xl text-[11px] font-semibold flex items-center justify-center cursor-pointer whitespace-nowrap bg-emerald-500/10 text-emerald-200 border border-emerald-400/20 hover:bg-emerald-500/20 transition-colors"
          >
            <Users className="w-5 h-5 shrink-0" />
            <span>Group Chat Rooms</span>
          </button>
        </div>
        )}

        {/* Body */}
        <div className={tab === 'chat'
          ? 'flex-1 min-w-0 min-h-0 w-full overflow-hidden p-2.5 flex flex-col'
          : 'flex-1 min-w-0 min-h-0 w-full overflow-x-hidden overflow-y-auto p-3 space-y-4'}>
          {!currentUser ? (
            <div className="flex-1 min-h-0 overflow-y-auto bg-gradient-to-b from-[#101E35] via-[#111B2B] to-[#17162F] px-5 py-7">
              <div className="mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center text-center">
                <div className="mb-5 flex h-24 w-24 items-center justify-center rounded-[2rem] border border-cyan-200/30 bg-gradient-to-br from-cyan-400/25 via-blue-500/25 to-violet-500/35 text-5xl font-black text-white shadow-2xl shadow-blue-950/40">G</div>
                <p className="text-[11px] font-bold tracking-[0.28em] text-cyan-200/75">WELCOME TO</p>
                <h1 className="mt-2 text-3xl font-black tracking-tight text-white">G Chautari</h1>
                <p className="mt-3 max-w-xs text-sm leading-6 text-slate-300">साथीहरूसँग जोडिनुहोस्, कुरा गर्नुहोस् र आफ्नो AI साथी G सँग भेट्नुहोस्।</p>
                <div className="mt-8 grid w-full grid-cols-3 gap-2">
                  <div className="rounded-2xl border border-sky-300/15 bg-sky-400/10 px-2 py-4"><MessageSquare className="mx-auto h-6 w-6 text-sky-300"/><span className="mt-2 block text-xs font-semibold text-white">Chat</span></div>
                  <div className="rounded-2xl border border-emerald-300/15 bg-emerald-400/10 px-2 py-4"><Phone className="mx-auto h-6 w-6 text-emerald-300"/><span className="mt-2 block text-xs font-semibold text-white">Call</span></div>
                  <div className="rounded-2xl border border-violet-300/15 bg-violet-400/10 px-2 py-4"><Bot className="mx-auto h-6 w-6 text-violet-300"/><span className="mt-2 block text-xs font-semibold text-white">G AI</span></div>
                </div>
                <button type="button" onClick={onRequireLogin} className="mt-8 w-full rounded-2xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-4 text-sm font-bold text-white shadow-xl shadow-blue-950/30 active:scale-[0.99]">Login / Sign Up</button>
                <p className="mt-3 text-[11px] text-slate-400">Private र Group Chat मा प्रवेश गर्न Login गर्नुहोस्।</p>
              </div>
            </div>
          ) : tab === 'friends' ? (
            <>
              {/* Search by exact @username */}
              <form onSubmit={handleSearch} className="space-y-2 rounded-2xl border border-cyan-300/10 bg-gradient-to-br from-[#1A2A3A] to-[#1B2032] p-3 shadow-lg shadow-black/10">
                <label className="block text-xs font-medium text-[#CBBBA6]">
                  साथी खोज्नुहोस् (@username)
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#A89682] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="username लेख्नुहोस्..."
                      className="w-full pl-9 pr-3 py-3 rounded-2xl bg-[#202B38] border border-white/[0.08] text-sm text-[#F5EFE6] placeholder:text-[#817987] focus:outline-none focus:border-amber-400/60 focus:ring-2 focus:ring-amber-500/10 transition"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searching || !searchQuery.trim()}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    {searching ? '...' : 'खोज्नुहोस्'}
                  </button>
                </div>
              </form>

              {searchError && <p className="text-xs text-rose-300">{searchError}</p>}
              {inviteError && <p className="text-xs text-rose-300">{inviteError}</p>}
              {statusMsg && <p className="text-xs text-emerald-300">{statusMsg}</p>}
              {activeRoom?.status === 'waiting' && (
                <p className="rounded-lg border border-emerald-500/25 bg-emerald-950/25 p-2 text-[11px] text-emerald-200">
                  🎮 Group Room · {activeRoom.players.length}/{activeRoom.maxPlayers} सिट भरिएका छन्। अनलाइन साथीलाई बोलाउनुहोस्।
                </p>
              )}

              {searchResult && (
                <div className="p-3.5 rounded-xl bg-[#0C131C] border border-amber-500/30 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0"
                      style={{ backgroundColor: searchResult.avatarColor }}
                    >
                      {searchResult.displayName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F5EFE6] truncate">
                        {searchResult.displayName}
                      </div>
                      <div className="text-xs font-mono text-amber-300">@{searchResult.username}</div>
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
                        className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium flex items-center gap-1 shrink-0 cursor-pointer disabled:bg-white/10 disabled:text-slate-400 disabled:cursor-not-allowed"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>{isSelf ? 'तपाईं' : isFriend ? 'पहिले नै साथी' : isPending ? 'अनुरोध पठाइयो' : 'अनुरोध'}</span>
                      </button>
                    );
                  })()}
                </div>
              )}

              {/* Incoming Friend Requests */}
              {incomingRequests.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-amber-200">
                    आएका फ्रेन्ड रिक्वेस्ट ({incomingRequests.length})
                  </h3>
                  {incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-xl bg-black/30 border border-amber-500/30 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#F5EFE6] truncate">
                          {req.fromDisplayName}
                        </div>
                        <div className="text-xs font-mono text-[#A89682]">@{req.fromUsername}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => respondFriendRequest(req.id, 'accepted')}
                          className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                          title="स्वीकार गर्नुहोस्"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => respondFriendRequest(req.id, 'declined')}
                          className="p-2 rounded-lg bg-white/10 hover:bg-rose-500/30 text-rose-200 cursor-pointer"
                          title="अस्वीकार गर्नुहोस्"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Outgoing Pending */}
              {outgoingRequests.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#A89682]">
                    पठाइएका रिक्वेस्ट ({outgoingRequests.length})
                  </h3>
                  {outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-2.5 rounded-xl bg-[#17212D] border border-white/10 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-[#CBBBA6] truncate">
                        {req.toDisplayName} (@{req.toUsername})
                      </span>
                      <button
                        type="button"
                        onClick={() => removeFriendRequest(req.id)}
                        className="text-rose-300 hover:underline cursor-pointer shrink-0"
                      >
                        रद्द
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* G appears as a normal friend; games are started from inside its Private Room. */}
              <div role="button" tabIndex={0} onClick={() => { setActiveFriend(KHELGHAR_CONTACT); setMessages([]); setInviteError(''); setShowKhelgharGamePicker(false); setTab('chat'); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveFriend(KHELGHAR_CONTACT); setMessages([]); setInviteError(''); setShowKhelgharGamePicker(false); setTab('chat'); } }} className="rounded-2xl border border-violet-300/20 bg-gradient-to-r from-[#252345] via-[#1C2940] to-[#172C3C] p-3.5 flex items-center gap-3 cursor-pointer shadow-lg shadow-violet-950/20 hover:border-violet-200/40 hover:brightness-110 transition-all focus:outline-none focus:ring-2 focus:ring-violet-400/60">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-500 to-cyan-500 flex items-center justify-center text-lg font-black text-white shadow-md">G</div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-sky-100">G</span>
                    <span className="text-[10px] text-emerald-300">सधैँ उपलब्ध</span>
                  </div>
                  <div className="text-[10px] text-sky-200/70">तपाईंको खेल्ने साथी</div>
                </div>
              </div>

              {/* Accepted Friends List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-bold tracking-wide text-slate-100">RECENT CHATS</h3>
                  <span className="rounded-full border border-cyan-300/15 bg-cyan-300/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-100">{friends.length + 1}</span>
                </div>
                {friends.length === 0 ? (
                  <p className="text-xs text-[#8C7A68] py-3">
                    माथि username खोजेर साथी थप्नुहोस्।
                  </p>
                ) : (
                  orderedFriends.map((fr) => {
                    const online = isUserOnline(fr, nowTick);
                    const chatId = [currentUser?.uid || '', fr.uid].sort().join('_');
                    const latestThread = chatThreads.find((thread) => thread.id === chatId);
                    const preview = latestThread?.lastMessage
                      ? (latestThread.lastSenderUid === currentUser?.uid ? 'You: ' : '') + latestThread.lastMessage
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
                        className="w-full text-left p-3.5 rounded-2xl bg-gradient-to-r from-[#1D2B3B] via-[#202A3A] to-[#202238] border border-white/[0.08] flex items-center justify-between gap-3 cursor-pointer hover:border-cyan-300/25 hover:from-[#263A4F] hover:to-[#292844] active:bg-white/15 transition-all shadow-md shadow-black/10 focus:outline-none focus:ring-2 focus:ring-cyan-400/40"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="relative shrink-0">
                            <div
                              className="w-10 h-10 rounded-2xl flex items-center justify-center text-white text-sm font-bold shadow-md ring-1 ring-white/15"
                              style={{ backgroundColor: fr.avatarColor }}
                            >
                              {fr.displayName.slice(0, 1).toUpperCase()}
                            </div>
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#19130F] ${
                                online ? 'bg-emerald-400' : 'bg-zinc-500'
                              }`}
                              title={online ? 'अनलाइन' : 'अफलाइन'}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-sm font-medium text-[#F5EFE6] truncate">
                                {fr.displayName}
                              </span>
                              <span
                                className={`text-[10px] font-medium shrink-0 ${
                                  online ? 'text-emerald-300' : 'text-[#8C7A68]'
                                }`}
                              >
                                {online ? 'अनलाइन' : 'अफलाइन'}
                              </span>
                            </div>
                            <div className="text-xs text-[#9BA9B8] truncate">{preview}</div>
                          </div>
                        </div>
                        {activeRoom?.status === 'waiting' && online && !activeRoom.playerUids.includes(fr.uid) && (
                          <button type="button" disabled={inviting || activeRoom.players.length >= activeRoom.maxPlayers}
                            onClick={(event) => { event.stopPropagation(); void handleInviteFriendToCurrentGroup(fr); }}
                            className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-2 text-[10px] font-bold text-white disabled:opacity-40">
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
            <div className="flex flex-col flex-1 min-w-0 min-h-0 w-full h-full overflow-hidden">
              {!activeFriend ? (
                <div className="p-4 rounded-xl bg-black/25 border border-white/10 text-xs text-[#A89682]">
                  साथी छानेर Private Room खोल्नुहोस्।
                </div>
              ) : (
                <>

                  {/* Direct Game Challenge feedback and game picker */}
                  {activeFriend && activeFriend.uid !== KHELGHAR_CONTACT.uid && (
                    <div className="relative z-[100] isolate mb-2 space-y-2">
                      {inviteError && (
                        <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
                          {inviteError}
                        </div>
                      )}
                      {statusMsg && (
                        <div className="px-2 py-1 text-[10px] text-emerald-300">{statusMsg}</div>
                      )}

                      {showInvitePicker && createPortal(
                        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true" aria-label="खेल छान्नुहोस्">
                          <button type="button" aria-label="बन्द गर्नुहोस्" className="absolute inset-0 h-full w-full cursor-default" onClick={() => setShowInvitePicker(false)} />
                          <div className="relative z-[1] max-h-[75dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-cyan-300/30 bg-[#101B2A] p-3 shadow-2xl shadow-black/70">
                            <div className="mb-3 flex items-center justify-between">
                              <span className="text-sm font-bold text-cyan-100">खेल छान्नुहोस्</span>
                              <button type="button" onClick={() => setShowInvitePicker(false)} className="rounded-lg px-3 py-1.5 text-xs text-white/75 hover:bg-white/10">बन्द ✕</button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              {GAMES_CATALOG.filter((g) => g.id !== 'yatra').map((g) => (
                                <button
                                  key={g.id}
                                  type="button"
                                  disabled={inviting}
                                  onClick={() => handleInviteFriendToGame(g.id)}
                                  className="min-h-16 rounded-xl border border-white/10 bg-gradient-to-br from-[#263B50] to-[#252342] p-3 text-left text-xs text-[#F5EFE6] shadow-md transition-all hover:border-cyan-300/40 hover:from-[#304C65] disabled:opacity-50"
                                >
                                  <div className="font-semibold">{g.titleNe}</div>
                                  <div className="text-[10px] text-[#A89682]">{g.titleEn}</div>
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
                    <PrivateRoomMusic key={[currentUser.uid, activeFriend.uid].sort().join('_')} chatId={[currentUser.uid, activeFriend.uid].sort().join('_')} currentUserUid={currentUser.uid} />
                  )}

                  {/* Messages Feed */}
                  {activeFriend.uid === KHELGHAR_CONTACT.uid && (
                    <div className="mb-2 space-y-2">
                      <GOnboarding
                        onComplete={setGProfileComplete}
                        onChildModeChange={(active) => {
                          setChildMode(active);
                        }}
                      />
                      {inviteError && <div role="alert" aria-live="polite" className="rounded-xl border border-rose-400/40 bg-rose-500/15 p-2.5 text-xs leading-relaxed text-rose-200">{inviteError}</div>}
                      <button type="button" disabled={hasUnresolvedRoom || !gProfileComplete || (childMode && childGameLocked)} onClick={() => {
                        if (selectedGame) { onStartAiGame(selectedGame); onClose(); }
                        else setShowKhelgharGamePicker((value) => !value);
                      }} className="w-full rounded-xl border border-violet-400/30 bg-sky-600/25 px-3 py-2 text-xs font-semibold text-violet-100 disabled:opacity-40">
                        {childMode && childGameLocked ? '🔒 आजको गेम समय सकियो — G सँग सिक्न भने पाइन्छ' : '🎮 G सँग खेल्नुहोस्'}
                      </button>
                      {showKhelgharGamePicker && (
                        <div className="relative z-20 grid grid-cols-2 gap-2 rounded-xl border border-violet-300/30 bg-[#171B31] p-2 shadow-xl">
                          {GAMES_CATALOG.map((game) => (
                            <button key={game.id} type="button" disabled={hasUnresolvedRoom || !gProfileComplete || (childMode && childGameLocked)}
                              onClick={() => { onStartAiGame(game.id); onClose(); }}
                              className="rounded-lg border border-violet-500/25 bg-sky-600/15 p-2.5 text-left text-xs text-violet-50 disabled:opacity-40">
                              {game.titleNe}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex-1 min-w-0 min-h-0 w-full overflow-x-hidden overflow-y-auto overscroll-contain space-y-2.5 pr-1">
                    {messages.length === 0 && !gSending ? (
                      activeFriend.uid === KHELGHAR_CONTACT.uid ? (
                        <div className="mx-auto max-w-sm py-6 text-center space-y-4">
                          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-300/30 bg-gradient-to-br from-violet-500/30 to-cyan-500/25 text-2xl font-black text-white shadow-lg">G</div>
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
                                className="rounded-xl border border-violet-300/25 bg-violet-500/15 px-3 py-1.5 text-xs text-violet-100 hover:bg-violet-500/25 transition-colors cursor-pointer disabled:opacity-40"
                              >
                                {prompt}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="text-center text-xs text-[#8C7A68] py-8">
                          कुराकानी सुरु गर्नुहोस्।
                        </div>
                      )
                    ) : (
                      messages.map((m) => {
                        const isMe = m.senderUid === currentUser?.uid;
                        const isGameSignal = Boolean(m.inviteGameType);
                        const isGMessage = activeFriend.uid === KHELGHAR_CONTACT.uid && !isMe;
                        const suggestedGame = isGMessage && m.suggestedGameType
                          ? GAMES_CATALOG.find((g) => g.id === m.suggestedGameType)
                          : undefined;
                        const isSystemLog = [
                          'REJECT', 'TIMEOUT', 'PLAYED', 'PAUSE', 'DISMISS',
                          'REOPEN', 'EXIT_REQ', 'REOPEN_REQ', 'REOPEN_REJECT',
                          'REOPEN_TIMEOUT', 'CANCEL_EXIT', 'INGAME',
                        ].includes(m.inviteGameType);
                        const showJoinBtn =
                          Boolean(m.inviteRoomId) &&
                          !isSystemLog &&
                          m.inviteGameType !== 'CHALLENGE';
                        const shortSignal = (() => {
                          const raw = String(m.text || '');
                          const relatedChallenge = m.inviteRoomId
                            ? messages.find((x) => x.inviteRoomId === m.inviteRoomId && x.inviteGameType === 'CHALLENGE')
                            : undefined;
                          const sourceText = relatedChallenge?.text || raw;
                          const game = sourceText.match(/🎮\\s*(.*?)\\s*(?:खेल्न अनुरोध पठाइयो|खेल्न अनुरोध|ले खेल)/)?.[1]
                            || sourceText.match(/(?:क्यारम|Carrom|लुडो|Ludo|कौडी|बाघचाल)/i)?.[0]
                            || 'खेल';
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

                        return (
                          <div
                            key={m.id}
                            className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                          >
                            <div
                              className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-sm space-y-1.5 ${
                                isMe
                                  ? 'bg-amber-600 text-white rounded-br-sm'
                                  : isGMessage
                                    ? 'bg-gradient-to-br from-[#23203D] to-[#1A2538] border border-violet-300/25 text-[#F5EFE6] rounded-bl-sm'
                                    : 'bg-[#2A2018] border border-sky-400/25 text-[#F5EFE6] rounded-bl-sm'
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
                                          speakGText(m.text, () => setGSpeakingId((cur) => (cur === m.id ? null : cur)));
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md bg-white/5 px-2 py-0.5 text-[10px] text-violet-200/80 hover:bg-white/10 hover:text-white cursor-pointer"
                                      aria-label={gSpeakingId === m.id ? 'आवाज रोक्नुहोस्' : 'सुन्नुहोस्'}
                                    >
                                      {gSpeakingId === m.id ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                                      <span>{gSpeakingId === m.id ? 'रोक्नुहोस्' : 'सुन्नुहोस्'}</span>
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <p className="break-words">{m.text}</p>
                              )}
                              {suggestedGame && (
                                <button
                                  type="button"
                                  disabled={hasUnresolvedRoom || !gProfileComplete || (childMode && childGameLocked)}
                                  onClick={() => {
                                    onStartAiGame(suggestedGame.id);
                                    onClose();
                                  }}
                                  className="mt-1 w-full rounded-xl border border-violet-300/35 bg-gradient-to-r from-violet-600/80 to-blue-600/80 px-3 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-40 cursor-pointer"
                                >
                                  🎮 {suggestedGame.titleNe} सुरु गर्नुहोस् →
                                </button>
                              )}
                              {showJoinBtn && (
                                <button
                                  type="button"
                                  onClick={() => handleJoinInviteFromChat(m.inviteRoomId)}
                                  className="w-full py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                                >
                                  रुम {m.inviteRoomId} मा जोडिनुहोस् →
                                </button>
                              )}
                              {isMe && !isGameSignal && activeFriend.uid !== KHELGHAR_CONTACT.uid && m.deliveryStatus && (
                                <div className="flex items-center justify-end gap-2 pt-0.5 text-[10px] leading-none">
                                  {m.deliveryStatus === 'failed' ? (
                                    <>
                                      <span className="inline-flex items-center gap-1 text-rose-200 font-medium">
                                        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                                        पठाइएन
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!currentUser || !activeFriend) return;
                                          setInviteError('');
                                          void retryPrivateChatMessage(m.id, currentUser, activeFriend.uid).catch((err) => {
                                            setInviteError(err instanceof Error ? err.message : 'पुनः पठाउन सकिएन।');
                                          });
                                        }}
                                        className="underline font-semibold text-white hover:text-rose-100 cursor-pointer"
                                      >
                                        पुनः पठाउनुहोस्
                                      </button>
                                    </>
                                  ) : m.deliveryStatus === 'delivered' ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-200">
                                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                                      प्राप्त भयो
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-white/85">
                                      <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
                                      {m.deliveryStatus === 'stored' ? 'सर्भरमा सुरक्षित' : 'पठाउँदै…'}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                    {activeFriend.uid === KHELGHAR_CONTACT.uid && gSending && (
                      <div className="flex flex-col items-start">
                        <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm border border-violet-300/25 bg-gradient-to-br from-[#23203D] to-[#1A2538] px-3.5 py-2.5 text-xs text-violet-100">
                          <span className="flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-violet-300 animate-bounce" />
                            <span className="h-1.5 w-1.5 rounded-full bg-violet-300 animate-bounce [animation-delay:150ms]" />
                            <span className="h-1.5 w-1.5 rounded-full bg-violet-300 animate-bounce [animation-delay:300ms]" />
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
                      busy={gSending}
                      isSpeaking={gSpeakingId !== null}
                      speakerOn={gSpeakerOn}
                      voiceLang={voiceLangState}
                      autoListenSignal={gVoiceAutoSignal}
                      onChangeVoiceLang={setVoiceLangState}
                      onToggleSpeaker={() => {
                        setGSpeakerOn((prev) => {
                          if (prev) {
                            stopGSpeech();
                            setGSpeakingId(null);
                          }
                          return !prev;
                        });
                      }}
                      onStopSpeaking={() => {
                        stopGSpeech();
                        setGSpeakingId(null);
                      }}
                      onSendTranscript={async (spokenText) => {
                        await sendMessageToG(spokenText);
                      }}
                      onSendAudioBlob={sendAudioToG}
                      onClose={() => {
                        stopGSpeech();
                        setGSpeakingId(null);
                        setGVoiceOpen(false);
                      }}
                    />
                  )}

                  {/* Message Input */}
                  <form onSubmit={handleSendChat} className="w-full min-w-0 shrink-0 mt-2 pt-2 border-t border-white/10 flex gap-2 items-center">
                    <input ref={fileInputRef} type="file" accept="image/*,video/*,audio/*,.pdf,.txt,.doc,.docx,.zip" className="hidden" onChange={handleSendChatFile} />
                    {voicePreview ? (
                      <>
                        <VoicePreviewPlayer file={voicePreview} />
                        <button type="button" disabled={sendingFile} onClick={() => setVoicePreview(null)} className="p-2.5 rounded-xl bg-white/10 text-[#F5EFE6] disabled:opacity-50" aria-label="रेकर्डिङ हटाउनुहोस्" title="रद्द गर्नुहोस्">
                          <X className="w-4 h-4" />
                        </button>
                        <button type="button" disabled={sendingFile} onClick={() => void handleSendVoicePreview()} className="p-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50" aria-label="Voice Message पठाउनुहोस्" title="Send">
                          {sendingFile ? '…' : <Send className="w-4 h-4" />}
                        </button>
                      </>
                    ) : (
                      <>
                        {activeFriend.uid !== KHELGHAR_CONTACT.uid && <button type="button" disabled={sendingFile || isRecordingVoice} onClick={() => fileInputRef.current?.click()} className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-[#F5EFE6] disabled:opacity-50" aria-label="फोटो वा फाइल पठाउनुहोस्" title="फोटो वा फाइल पठाउनुहोस्">
                          <Paperclip className="w-4 h-4" />
                        </button>}
                        {activeFriend.uid === KHELGHAR_CONTACT.uid ? (
                          <button
                            type="button"
                            disabled={gSending}
                            onClick={() => {
                              setGVoiceOpen(true);
                              setGVoiceAutoSignal((v) => v + 1);
                            }}
                            className={`p-2.5 rounded-xl text-white disabled:opacity-50 ${
                              gVoiceOpen ? 'bg-violet-600' : 'bg-white/10 hover:bg-white/15'
                            }`}
                            aria-label="G सँग आवाजमा कुरा गर्नुहोस्"
                            title="आवाजमा कुरा गर्नुहोस्"
                          >
                            <Mic className="w-4 h-4" />
                          </button>
                        ) : (
                          <button type="button" disabled={sendingFile} onClick={() => void handleVoiceMessage()} className={`p-2.5 rounded-xl text-white disabled:opacity-50 ${isRecordingVoice ? 'bg-rose-600 animate-pulse' : 'bg-white/10 hover:bg-white/15'}`} aria-label={isRecordingVoice ? 'रेकर्डिङ रोक्नुहोस्' : 'Voice Message रेकर्ड गर्नुहोस्'} title={isRecordingVoice ? 'रेकर्डिङ रोक्नुहोस्' : 'Voice Message'}>
                            {isRecordingVoice ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                          </button>
                        )}
                        <input
                          type="text"
                          value={chatText}
                          disabled={gSending}
                          maxLength={activeFriend.uid === KHELGHAR_CONTACT.uid ? 3500 : 500}
                          onChange={(e) => setChatText(e.target.value)}
                          placeholder={activeFriend.uid === KHELGHAR_CONTACT.uid ? 'G सँग कुरा गर्नुहोस्…' : 'सन्देश लेख्नुहोस्...'}
                          className="flex-1 min-w-0 w-0 px-3 py-2 rounded-xl bg-black/35 border border-white/15 text-sm text-[#F5EFE6] focus:outline-none focus:border-amber-400"
                        />
                        <button
                          type="submit"
                          disabled={gSending || !chatText.trim()}
                          className="p-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white cursor-pointer disabled:opacity-50"
                        >
                          {gSending ? <span className="text-xs">…</span> : <Send className="w-4 h-4" />}
                        </button>
                      </>
                    )}
                  </form>
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
      </div>}
    </>
  );
};
