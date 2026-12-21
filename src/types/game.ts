export type GameType =
  | 'pasa_ludo'
  | 'snake_ladder'
  | 'bagh_chal'
  | 'carrom'
  | 'tayal_chal'
  | 'call_break'
  | 'quiz'
  | 'yatra'
  | 'changa_chet'
  | 'dandi_biyo'
  | 'gatti'
  | 'twenty_nine'
  | 'baghchal_puzzle'
  | 'checkers'
  | 'akshar_khel'
  | 'hisab_daud'
  | 'nepal_khoj'
  | 'rang_aakar';

export type GameCategory = 'nepali' | 'board_cards' | 'kids';

export type PlayMode = 'ai' | 'online';

export interface UserProfile {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  lastSeenAt?: unknown;
  totalScore: number;
  wins: number;
  losses: number;
  gamesPlayed: number;
  ludoWins: number;
  kaudiWins?: number;
  baghChalWins: number;
  carromWins: number;
  callBreakWins?: number;
  quizWins?: number;
  isPublicProfile: boolean;
  birthday?: string;
  isAdmin?: boolean;
  remoteHelpAllowed?: boolean;
  selectedWallpaperId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppFeatures {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  minApkVersionCode: number;
  callsEnabled: boolean;
  videoCallsEnabled: boolean;
  screenShareEnabled: boolean;
  remoteHelpEnabled: boolean;
  locationShareEnabled: boolean;
  scheduledMessagesEnabled: boolean;
  gAiEnabled: boolean;
  gamesEnabled: boolean;
  registrationEnabled: boolean;
  defaultMaxGroupsPerUser?: number;
  dailyWallpaperLimit?: number;
}

export interface SocialGroupRoom {
  id: string;
  name: string;
  hostUid: string;
  hostName?: string;
  maxMembers: number;
  activeGameRoomId: string;
  keyVersion?: number;
  memberCount?: number;
  pendingInviteCount?: number;
  createdAt: number;
  updatedAt: number;
}

export interface GroupRoomMember {
  uid: string;
  role: 'host' | 'cohost' | 'member';
  micOn: boolean;
  joinedAt: number;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  lastSeenAt?: number;
  e2eePublicJwk?: { kty: 'EC'; crv: 'P-256'; x: string; y: string } | null;
  e2eeFingerprint?: string;
}

export interface GroupRoomKeyEnvelope {
  keyVersion: number;
  senderUid: string;
  senderPublicJwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string };
  wrappedKey: string;
  iv: string;
}

export interface GroupRoomInvite {
  id: string;
  groupId: string;
  fromUid: string;
  toUid: string;
  status?: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired';
  expiresAt: number;
  createdAt: number;
  groupName?: string;
  fromName?: string;
  fromUsername?: string;
  toUsername?: string;
  toDisplayName?: string;
  toAvatarColor?: string;
  toAvatarUrl?: string;
  memberCount?: number;
  maxMembers?: number;
}

export interface GroupRoomMsg {
  id: string;
  groupId: string;
  senderUid: string;
  senderName: string;
  text: string;
  kind: 'text' | 'quick' | 'system';
  mediaKey?: string;
  createdAt: number;
}

export interface GroupRoomReaction {
  msgId: string;
  uid: string;
  emoji: string;
}

export interface GroupLeaderboardEntry {
  uid: string;
  role: 'host' | 'cohost' | 'member';
  displayName: string;
  username: string;
  avatarColor: string;
  avatarUrl?: string;
  weeklyPoints: number;
  weeklyWins: number;
  weeklyGames: number;
}

export interface GroupQuotaInfo {
  defaultMaxGroups: number;
  maxGroups: number;
  customMaxGroups: number | null;
  createdCount: number;
  requestedExtraGroups: number;
  requestNote: string;
  requestStatus: 'none' | 'pending' | 'approved' | 'rejected';
  requestedAt: number | null;
}

export interface AdminGroupQuotaItem {
  uid: string;
  email: string;
  username: string | null;
  displayName: string;
  avatarColor: string;
  customMaxGroups: number | null;
  requestedExtraGroups: number;
  requestNote: string;
  requestStatus: 'none' | 'pending' | 'approved' | 'rejected';
  requestedAt: number | null;
  createdCount: number;
}

export interface WallpaperPreset {
  id: string;
  name: string;
  imageKey?: string;
  imageUrl: string;
  bgCss: string;
  accentColor: string;
  bubbleMe: string;
  bubblePeer: string;
  isActive?: boolean;
  sortOrder: number;
  createdAt?: number;
}

export interface WallpaperQuota {
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
}

export interface AppConfigResponse {
  features: AppFeatures;
  wallpapers: WallpaperPreset[];
  selectedWallpaper: WallpaperPreset | null;
  roomWallpapers?: Record<string, string>;
  wallpaperQuota?: WallpaperQuota;
  serverNow: number;
}

export interface SavedMessageItem {
  id: string;
  chatId: string;
  sourceSenderName: string;
  content: string;
  payloadKind: string;
  meta?: Record<string, unknown>;
  createdAt: number;
}

export interface ScheduledMessageItem {
  id: string;
  recipientUid: string;
  recipientName: string;
  chatId: string;
  text: string;
  sendAt: number;
  status: 'pending' | 'sending' | 'sent' | 'cancelled' | 'failed';
  errorMsg?: string;
  sentAt?: number | null;
  createdAt: number;
  e2eeMeta?: string | null;
  e2eeCiphertext?: string | null;
}

export interface FriendEventItem {
  id: string;
  friendUid: string;
  friendName: string;
  title: string;
  eventType: 'birthday' | 'anniversary' | 'meeting' | 'reminder';
  eventDate: string;
  remindAt: number;
  repeatYearly: boolean;
  notes: string;
  notifiedAt?: number | null;
  createdAt: number;
}

export interface FriendBirthdayItem {
  uid: string;
  username: string;
  displayName: string;
  birthday: string;
}

export interface LocationSharePayload {
  locationId: string;
  lat: number;
  lng: number;
  accuracy: number;
  label?: string;
  isLive: boolean;
  expiresAt: number;
  stopped: boolean;
  updatedAt: number;
  mapsUrl: string;
}

export interface StatusViewerItem {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  viewedAt: number;
}

export interface StatusItem {
  id: string;
  uid: string;
  authorName?: string;
  authorUsername?: string;
  authorAvatarColor?: string;
  authorAvatarUrl?: string;
  kind: 'text' | 'image';
  text: string;
  bgCss: string;
  mediaUrl: string;
  caption?: string;
  createdAt: number;
  expiresAt: number;
  viewedByMe: boolean;
  viewCount: number;
  viewers?: StatusViewerItem[];
}

export interface StatusAuthorGroup {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  isMe: boolean;
  hasUnseen: boolean;
  latestCreatedAt: number;
  items: StatusItem[];
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromDisplayName: string;
  toUid: string;
  toUsername: string;
  toDisplayName: string;
  participants: string[];
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatThread {
  id: string;
  participants: string[];
  lastMessage: string;
  lastSenderUid: string;
  lastMessageAt?: unknown;
  unreadCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatReplyPreview {
  id: string;
  text: string;
  senderName: string;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderName: string;
  participants: string[];
  text: string;
  inviteRoomId: string;
  inviteGameType: string;
  createdAt?: unknown;
  payloadKind?: 'text' | 'file' | 'voice';
  fileName?: string;
  contentType?: string;
  deliveryStatus?: 'sending' | 'failed' | 'stored' | 'delivered' | 'seen';
  deliveryError?: string;
  blob?: Blob;
  replyTo?: ChatReplyPreview;
  deleted?: boolean;
  suggestedGameType?: GameType;
}

export interface RoomPlayer {
  uid: string;
  username: string;
  displayName: string;
  avatarColor: string;
  seatIndex: number;
}

export interface RoomInviteMeta {
  toUid: string;
  toName: string;
  fromUid: string;
  fromName: string;
  expiresAtMs: number;
}

export interface RoomControlMeta {
  phase: 'active' | 'exit_pending' | 'paused' | 'reopen_pending' | 'dismissed';
  exitAction?: 'pause' | 'dismiss';
  exitRequestedByUid?: string;
  exitRequestedByName?: string;
  exitExpiresAtMs?: number;
  pausedByUid?: string;
  pausedAtMs?: number;
  reopenRequestedByUid?: string;
  reopenRequestedByName?: string;
  reopenExpiresAtMs?: number;
}

export interface GameRoom {
  id: string;
  roomCode: string;
  gameType: GameType;
  hostUid: string;
  hostName: string;
  status: 'waiting' | 'playing' | 'finished';
  maxPlayers: number;
  playerUids: string[];
  players: RoomPlayer[];
  currentTurnSeat: number;
  winnerUid: string;
  winnerName: string;
  isPublic: boolean;
  moveCount: number;
  gameState: Record<string, unknown>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GameMeta {
  id: GameType;
  titleNe: string;
  titleEn: string;
  subtitle: string;
  playersLabel: string;
  /** Exact player counts supported by this game's current engine. */
  playerCounts: number[];
  category: GameCategory;
  image: string;
  accentColor: string;
}

export const GAMES_CATALOG: GameMeta[] = [
  {
    id: 'pasa_ludo',
    titleNe: 'लुडो',
    titleEn: 'Ludo',
    subtitle: 'परम्परागत ४-रङको डाइस लुडो · छक्का र गोटी पिट्ने नियम',
    playersLabel: '२–४ खेलाडी',
    playerCounts: [2, 3, 4],
    category: 'board_cards',
    image: '/src/assets/images/card_pasa_ludo_1795956146066.jpg',
    accentColor: '#E11D48',
  },
  {
    id: 'snake_ladder',
    titleNe: 'सर्प र सिँढी',
    titleEn: 'Snakes & Ladders',
    subtitle: 'बालमैत्री नेपाली बोर्ड गेम · पासा, सिँढी र रमाइलो सर्प',
    playersLabel: '२ खेलाडी',
    playerCounts: [2],
    category: 'board_cards',
    image: '/assets/snake-ladder-card.svg',
    accentColor: '#F59E0B',
  },
  {
    id: 'bagh_chal',
    titleNe: 'बाघचाल',
    titleEn: 'Bagh-Chal',
    subtitle: '४ बाघ विरुद्ध २० बाख्रा · नेपालको मौलिक रणनीतिक खेल',
    playersLabel: '२ खेलाडी',
    playerCounts: [2],
    category: 'nepali',
    image: '/src/assets/images/card_bagh_chal_1795956147272.jpg',
    accentColor: '#EA580C',
  },
  {
    id: 'carrom',
    titleNe: 'क्याराम बोर्ड',
    titleEn: 'Carrom Board',
    subtitle: 'रानी (Queen) र स्ट्राइकर भौतिकशास्त्र · सटीक निशाना',
    playersLabel: '२–४ खेलाडी',
    playerCounts: [2, 4],
    category: 'board_cards',
    image: '/src/assets/images/card_carrom_board_1795956148508.jpg',
    accentColor: '#10B981',
  },
  {
    id: 'tayal_chal',
    titleNe: 'टायलचाल',
    titleEn: 'Tayal-Chal',
    subtitle: 'नेपाली कला र संस्कृतिका टायल मिलाउनुहोस् · १५ सेकेन्डको पालो',
    playersLabel: '२ खेलाडी',
    playerCounts: [2],
    category: 'nepali',
    image: '/assets/tayalchal-card.svg',
    accentColor: '#D4A64A',
  },
  {
    id: 'call_break',
    titleNe: 'कॉल ब्रेक',
    titleEn: 'Call Break',
    subtitle: 'नेपाली ४-खेलाडी लोकप्रिय तास · हुकुम (Spade) र बोलको रणनीति',
    playersLabel: '४ खेलाडी',
    playerCounts: [4],
    category: 'board_cards',
    image: '/assets/callbreak-card.svg',
    accentColor: '#059669',
  },
  {
    id: 'quiz',
    titleNe: 'हाजिरी जवाफ',
    titleEn: 'Nepali Quiz',
    subtitle: 'नेपाल र विश्व सामान्य ज्ञान · १५ सेकेन्डमा छिटो उत्तर प्रतिस्पर्धा',
    playersLabel: '१–४ खेलाडी',
    playerCounts: [1, 2, 3, 4],
    category: 'kids',
    image: '/assets/quiz-card.svg',
    accentColor: '#38BDF8',
  },
  {
    id: 'yatra',
    titleNe: 'यात्रा',
    titleEn: 'Nepal Journey',
    subtitle: 'आफ्नो जिल्लाबाट काठमाडौंसम्म वास्तविक सडक नक्सामा Candy Match यात्रा',
    playersLabel: 'एकल खेल',
    playerCounts: [1],
    category: 'nepali',
    image: '/assets/yatra-card.svg',
    accentColor: '#16A34A',
  },
  {
    id: 'changa_chet',
    titleNe: 'चङ्गा चेट',
    titleEn: 'Kite Battle',
    subtitle: 'दशैँ छतमा हावा र लट्टाइको तान-छोड भिडन्त · विपक्षीको धागो काट्नुहोस्',
    playersLabel: '२ खेलाडी',
    playerCounts: [2],
    category: 'nepali',
    image: '/assets/changachet-card.svg',
    accentColor: '#0284C7',
  },
  {
    id: 'dandi_biyo',
    titleNe: 'डन्डी बियो',
    titleEn: 'Dandi Biyo',
    subtitle: 'गाउँको चौतारीमा डन्डीले बियो उफारेर टाढा हान्ने परम्परागत खेल',
    playersLabel: '२ खेलाडी',
    playerCounts: [2],
    category: 'nepali',
    image: '/assets/dandibiyo-card.svg',
    accentColor: '#D97706',
  },
  {
    id: 'gatti',
    titleNe: 'गट्टी (५ ढुङ्गा)',
    titleEn: 'Gatti Five Stones',
    subtitle: 'माउ ढुङ्गा आकाशमा फालेर भुइँका गट्टी समेट्ने बाल्यकालको रमाइलो खेल',
    playersLabel: '२ खेलाडी',
    playerCounts: [2],
    category: 'nepali',
    image: '/assets/gatti-card.svg',
    accentColor: '#EA580C',
  },
  {
    id: 'twenty_nine',
    titleNe: '२९ तास (29)',
    titleEn: '29 Card Game',
    subtitle: '४ खेलाडी जोडी तास · J(३), 9(२) र लुकेको ट्रम्पको गम्भीर चाल',
    playersLabel: '४ खेलाडी',
    playerCounts: [4],
    category: 'board_cards',
    image: '/assets/twentynine-card.svg',
    accentColor: '#2563EB',
  },
  {
    id: 'baghchal_puzzle',
    titleNe: 'बाघचाल पजल',
    titleEn: 'Bagh-Chal Puzzles',
    subtitle: '१२ दिमागी चुनौती · सीमित चालमा बाघ थुन्नुहोस् वा बाख्रा शिकार गर्नुहोस्',
    playersLabel: 'एकल खेल',
    playerCounts: [1],
    category: 'nepali',
    image: '/assets/baghchal-puzzle-card.svg',
    accentColor: '#B45309',
  },
  {
    id: 'checkers',
    titleNe: 'चेकर्स',
    titleEn: 'Checkers',
    subtitle: '८×८ बोर्डमा फड्को, दोहोरो शिकार र राजा (King) बनाउने क्लासिक रणनीति',
    playersLabel: '२ खेलाडी',
    playerCounts: [2],
    category: 'board_cards',
    image: '/assets/checkers-card.svg',
    accentColor: '#DC2626',
  },
  {
    id: 'akshar_khel',
    titleNe: 'अक्षर खेल',
    titleEn: 'Nepali Alphabet Fun',
    subtitle: 'केटाकेटीका लागि चित्र, स्वर/व्यञ्जन क–ज्ञ र रमाइलो शब्द निर्माण',
    playersLabel: '१–२ खेलाडी',
    playerCounts: [1, 2],
    category: 'kids',
    image: '/assets/akshar-khel-card.svg',
    accentColor: '#E11D48',
  },
  {
    id: 'hisab_daud',
    titleNe: 'हिसाब दौड',
    titleEn: 'Kids Math Sprint',
    subtitle: 'चित्र गन्ती, जोड-घटाउ र गुणन मिलाउँदै सगरमाथा पुग्ने रमाइलो दौड',
    playersLabel: '१–२ खेलाडी',
    playerCounts: [1, 2],
    category: 'kids',
    image: '/assets/hisab-daud-card.svg',
    accentColor: '#2563EB',
  },
  {
    id: 'nepal_khoj',
    titleNe: 'नेपाल खोज',
    titleEn: 'Nepal Explorer Memory',
    subtitle: 'डाँफे, लालीगुराँस, हिमाल र चाडपर्व जोडा मिलाउने स्मरण र ज्ञान खेल',
    playersLabel: '१–२ खेलाडी',
    playerCounts: [1, 2],
    category: 'kids',
    image: '/assets/nepal-khoj-card.svg',
    accentColor: '#0D9488',
  },
  {
    id: 'rang_aakar',
    titleNe: 'रङ र आकार',
    titleEn: 'Colors & Shapes Lab',
    subtitle: 'साना नानीबाबुका लागि रङ मिसावट, ज्यामितीय आकार र क्रम चिन्ने खेल',
    playersLabel: 'एकल खेल',
    playerCounts: [1],
    category: 'kids',
    image: '/assets/rang-aakar-card.svg',
    accentColor: '#9333EA',
  },
];
