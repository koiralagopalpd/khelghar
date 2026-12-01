import React, { useEffect, useState } from 'react';
import { Copy, Globe, Lock, Play, Users, X } from 'lucide-react';
import { FriendRequest, GAMES_CATALOG, GameRoom, GameType, RoomControlMeta, UserProfile } from '../types/game';
import {
  createGameRoom,
  joinGameRoomByCode,
  leaveGameRoom,
  startGameRoom,
  getFriendsProfiles,
  getUserProfile,
  getServerNowMs,
  isUserOnline,
  sendChatMessage,
  updateGameRoom,
} from '../lib/cloudflareService';
import { createInitialPasaLudoState } from './games/PasaLudoGame';
import { createInitialKaudiLudoState } from './games/KaudiLudoGame';
import { createInitialBaghChalState } from './games/BaghChalGame';
import { createInitialCarromState } from './games/CarromGame';
import { createInitialTayalChalState } from './games/TayalChalGame';


const GROUP_GAMES_CATALOG = GAMES_CATALOG.filter((game) => game.playerCounts.some((count) => count > 2));

export function buildRoomInitialState(gameType: GameType, maxPlayers: number): Record<string, unknown> {
  if (gameType === 'pasa_ludo') {
    return createInitialPasaLudoState(maxPlayers) as unknown as Record<string, unknown>;
  }
  if (gameType === 'kaudi_ludo') {
    return createInitialKaudiLudoState(maxPlayers) as unknown as Record<string, unknown>;
  }
  if (gameType === 'bagh_chal') {
    return createInitialBaghChalState() as unknown as Record<string, unknown>;
  }
  if (gameType === 'tayal_chal') {
    return createInitialTayalChalState(1, getServerNowMs()) as unknown as Record<string, unknown>;
  }
  return createInitialCarromState(maxPlayers) as unknown as Record<string, unknown>;
}

interface Props {
  initialGameType?: GameType | null;
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  friendRequests: FriendRequest[];
  onStartOutgoingChallenge: (room: GameRoom, targetFriend: UserProfile) => void;
  hasPendingInvite?: boolean;
  activeRoom: GameRoom | null;
  publicRooms: GameRoom[];
  pausedRooms?: GameRoom[];
  hasUnresolvedRoom?: boolean;
  onRequireLogin: () => void;
  onRoomJoined: (room: GameRoom | null) => void;
  onReopenRoom?: (room: GameRoom) => void;
  onDismissRoom?: (room: GameRoom) => void;
}

export const GameLobbyModal: React.FC<Props> = ({
  initialGameType = null,
  isOpen,
  onClose,
  currentUser,
  friendRequests,
  onStartOutgoingChallenge,
  hasPendingInvite = false,
  activeRoom,
  publicRooms,
  pausedRooms = [],
  hasUnresolvedRoom = false,
  onRequireLogin,
  onRoomJoined,
  onReopenRoom,
  onDismissRoom,
}) => {
  const [selectedGame, setSelectedGame] = useState<GameType>(() => {
    const requested = GAMES_CATALOG.find((game) => game.id === initialGameType);
    return requested?.playerCounts.some((count) => count > 2)
      ? (initialGameType as GameType)
      : (GROUP_GAMES_CATALOG[0]?.id ?? 'pasa_ludo');
  });

  useEffect(() => {
    if (isOpen && initialGameType) {
      const requested = GAMES_CATALOG.find((game) => game.id === initialGameType);
      setSelectedGame(requested?.playerCounts.some((count) => count > 2)
        ? initialGameType
        : (GROUP_GAMES_CATALOG[0]?.id ?? 'pasa_ludo'));
    }
  }, [isOpen, initialGameType]);
  const [maxPlayers, setMaxPlayers] = useState(2);
  const [isPublic, setIsPublic] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [inviteBusyUid, setInviteBusyUid] = useState('');
  const [inviteStatus, setInviteStatus] = useState('');

  useEffect(() => {
    if (!isOpen || !currentUser) {
      setFriends([]);
      return;
    }
    let live = true;
    const refresh = async () => {
      try {
        const base = await getFriendsProfiles(friendRequests, currentUser.uid);
        const fresh = await Promise.all(base.map((f) => getUserProfile(f.uid)));
        if (live) setFriends(fresh.filter((f): f is UserProfile => !!f));
      } catch {}
    };
    void refresh();
    const timer = setInterval(refresh, 12_000);
    return () => { live = false; clearInterval(timer); };
  }, [isOpen, currentUser, friendRequests]);

  const handleInviteOnlineFriend = async (friend: UserProfile) => {
    if (!currentUser || !activeRoom || activeRoom.status !== 'waiting' || !activeRoom.playerUids.includes(currentUser.uid)) return;
    if (activeRoom.players.length >= activeRoom.maxPlayers) {
      setInviteStatus('रुममा सबै खेलाडी भरिइसकेका छन्।');
      return;
    }
    setInviteBusyUid(friend.uid);
    setInviteStatus('');
    try {
      const freshFriend = await getUserProfile(friend.uid);
      if (!freshFriend || !isUserOnline(freshFriend)) {
        setInviteStatus(`${friend.displayName} अहिले अफलाइन हुनुहुन्छ।`);
        return;
      }
      const expiresAtMs = getServerNowMs() + 45_000;
      const gameMeta = GAMES_CATALOG.find((g) => g.id === activeRoom.gameType);
      const nextRoom = await updateGameRoom(activeRoom, {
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
        text: `🎮 ${gameMeta?.titleNe || 'गेम'} खेल्न अनुरोध पठाइयो (Room: ${activeRoom.roomCode})`,
        inviteRoomId: activeRoom.id,
        inviteGameType: 'CHALLENGE',
      });
      onStartOutgoingChallenge(nextRoom, freshFriend);
      setInviteStatus(`${freshFriend.displayName} लाई निमन्त्रणा पठाइयो।`);
    } catch (err) {
      setInviteStatus(err instanceof Error ? err.message : 'अनुरोध पठाउन सकिएन।');
    } finally {
      setInviteBusyUid('');
    }
  };

  if (!isOpen) return null;

  const selectedGameMeta = GAMES_CATALOG.find((game) => game.id === selectedGame);
  const supportedPlayerCounts = (selectedGameMeta?.playerCounts ?? []).filter((count) => count > 2);

  const handleCreate = async () => {
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    if (hasUnresolvedRoom) {
      setError('तपाईंको एउटा खेल अझै चालु वा रोकिएको छ — पहिले त्यसलाई पूरा वा खारेज गर्नुहोस्।');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const playersCount = supportedPlayerCounts.includes(maxPlayers) ? maxPlayers : supportedPlayerCounts[0];
      const room = await createGameRoom({
        host: currentUser,
        gameType: selectedGame,
        maxPlayers: playersCount,
        isPublic,
        initialGameState: buildRoomInitialState(selectedGame, playersCount),
      });
      onRoomJoined(room);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'रुम बनाउन सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinCode = async (code: string) => {
    if (!currentUser) {
      onRequireLogin();
      return;
    }
    if (hasUnresolvedRoom) {
      setError('तपाईंको एउटा खेल अझै चालु वा रोकिएको छ — पहिले त्यसलाई पूरा वा खारेज गर्नुहोस्।');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const room = await joinGameRoomByCode(code, currentUser);
      onRoomJoined(room);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'रुममा जोडिन सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleStartMatch = async () => {
    if (!activeRoom) return;
    setLoading(true);
    try {
      const initial = buildRoomInitialState(activeRoom.gameType, activeRoom.players.length);
      await startGameRoom(activeRoom.id, initial);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'खेल सुरु गर्न सकिएन।');
    } finally {
      setLoading(false);
    }
  };

  const handleLeave = async () => {
    if (!activeRoom || !currentUser) return;
    await leaveGameRoom(activeRoom, currentUser.uid);
    onRoomJoined(null);
  };

  const handleCopyCode = () => {
    if (!activeRoom) return;
    navigator.clipboard?.writeText(activeRoom.roomCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className={activeRoom?.status === 'waiting' ? 'fixed inset-0 z-40 pointer-events-none flex items-start justify-end p-2 pt-20' : 'fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4'}>
      <div className={activeRoom?.status === 'waiting' ? 'pointer-events-auto w-full max-w-[min(22rem,88vw)] bg-[#1E1712]/95 border border-amber-500/40 rounded-2xl p-3 space-y-3 shadow-2xl max-h-[72vh] overflow-y-auto backdrop-blur-md' : 'pointer-events-auto w-full max-w-xl bg-[#1E1712] border border-amber-500/30 rounded-2xl p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto'}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-amber-100">
            Group Chat Room
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-[#A89682] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
            {error}
          </div>
        )}

        {activeRoom && activeRoom.status === 'waiting' ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-black/35 border border-amber-500/30 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs text-[#A89682]">
                  {GAMES_CATALOG.find((g) => g.id === activeRoom.gameType)?.titleNe} · प्रतीक्षालय
                </div>
                <div className="font-mono-tabular text-2xl font-bold text-amber-300 tracking-wider">
                  {activeRoom.roomCode}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyCode}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F5EFE6] flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? 'कपी भयो!' : 'कोड कपी'}</span>
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#CBBBA6]">
                जोडिएका खेलाडीहरू ({activeRoom.players.length}/{activeRoom.maxPlayers})
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {activeRoom.players.map((p) => (
                  <div
                    key={p.uid}
                    className="p-3 rounded-xl bg-black/25 border border-white/10 flex items-center gap-2.5"
                  >
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {p.displayName.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#F5EFE6] truncate">
                        {p.displayName}
                      </div>
                      <div className="text-[11px] font-mono text-amber-300">
                        @{p.username} {p.uid === activeRoom.hostUid ? '· Host' : ''}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {activeRoom.playerUids.includes(currentUser?.uid || '') && activeRoom.players.length < activeRoom.maxPlayers && (
              <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-500/25 space-y-2">
                <div className="text-xs font-semibold text-emerald-200">अनलाइन साथीलाई खेलमा बोलाउनुहोस्</div>
                {hasPendingInvite && <p className="text-[11px] text-amber-200">एउटा निमन्त्रणा जवाफको प्रतीक्षामा छ…</p>}
                {inviteStatus && <p className="text-[11px] text-amber-200">{inviteStatus}</p>}
                {friends.filter((f) => isUserOnline(f) && !activeRoom.playerUids.includes(f.uid)).length === 0 ? (
                  <p className="text-[11px] text-[#A89682]">अहिले कुनै साथी अनलाइन छैन।</p>
                ) : (
                  <div className="space-y-1.5">
                    {friends.filter((f) => isUserOnline(f) && !activeRoom.playerUids.includes(f.uid)).map((friend) => (
                      <div key={friend.uid} className="flex items-center justify-between gap-2 rounded-lg bg-black/25 px-2.5 py-2">
                        <span className="text-xs text-[#F5EFE6] truncate">🟢 {friend.displayName}</span>
                        <button type="button" disabled={!!inviteBusyUid || hasPendingInvite} onClick={() => handleInviteOnlineFriend(friend)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold shrink-0">
                          {inviteBusyUid === friend.uid ? 'पठाउँदै...' : 'बोलाउनुहोस्'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={handleLeave}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-rose-500/20 text-xs font-medium text-rose-200 cursor-pointer"
              >
                रुम छोड्नुहोस्
              </button>

              {activeRoom.hostUid === currentUser?.uid ? (
                <button
                  type="button"
                  disabled={activeRoom.players.length < activeRoom.maxPlayers || loading}
                  onClick={handleStartMatch}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>
                    {activeRoom.players.length < activeRoom.maxPlayers
                      ? `खाली सिट बाँकी: ${activeRoom.maxPlayers - activeRoom.players.length}`
                      : 'खेल सुरु गर्नुहोस्'}
                  </span>
                </button>
              ) : (
                <span className="text-xs text-amber-200">Host ले खेल सुरु गर्ने प्रतीक्षामा...</span>
              )}
            </div>
          </div>
        ) : (
          <>
            {pausedRooms.length > 0 && (
              <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/35 space-y-2.5">
                <h3 className="text-xs font-semibold text-amber-200">
                  चालु तथा रोकिएका खेलहरू ({pausedRooms.length})
                </h3>
                <div className="space-y-2">
                  {pausedRooms.map((rm) => {
                    const meta = GAMES_CATALOG.find((g) => g.id === rm.gameType);
                    const ctrl = (rm.gameState as Record<string, unknown> | undefined)?._roomControl as
                      | RoomControlMeta
                      | undefined;
                    const isPaused = rm.status === 'playing' && ctrl?.phase === 'paused';
                    const isReopenPending = rm.status === 'playing' && ctrl?.phase === 'reopen_pending';
                    const others = rm.players
                      .filter((p) => p.uid !== currentUser?.uid)
                      .map((p) => p.displayName)
                      .join(', ');
                    return (
                      <div
                        key={rm.id}
                        className="p-2.5 rounded-xl bg-black/35 border border-white/10 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F5EFE6] truncate">
                            {meta?.titleNe} · {others || rm.roomCode}
                          </div>
                          <div className="text-[11px] font-mono text-[#A89682]">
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
                          {isPaused && onReopenRoom && (
                            <button
                              type="button"
                              onClick={() => onReopenRoom(rm)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              फेरि खेल्नुहोस् (Replay)
                            </button>
                          )}
                          {!isPaused && !isReopenPending && (
                            <button
                              type="button"
                              onClick={() => onRoomJoined(rm)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              खोल्नुहोस्
                            </button>
                          )}
                          {onDismissRoom && (
                            <button
                              type="button"
                              onClick={() => onDismissRoom(rm)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600/25 hover:bg-rose-600/40 text-rose-200 text-xs font-medium cursor-pointer"
                            >
                              खारेज
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {hasUnresolvedRoom && (
              <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/50 text-xs text-amber-100 leading-relaxed">
                तपाईंको एउटा खेल अझै चालु वा रोकिएको छ। पहिले ड्यासबोर्ड वा माथिको सूचीबाट त्यसलाई पूरा (Replay) वा खारेज (Dismiss) गरेपछि मात्र अर्को खेल खोल्न मिल्नेछ।
              </div>
            )}

            {/* Create Room Section */}
            <div className="p-4 rounded-xl bg-black/25 border border-white/10 space-y-4">
              <h3 className="text-sm font-semibold text-amber-200">नयाँ रुम बनाउनुहोस्</h3>

              <div className="grid grid-cols-2 gap-2">
                {GROUP_GAMES_CATALOG.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setSelectedGame(g.id);
                      setMaxPlayers(g.playerCounts.find((count) => count > 2) ?? 3);
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      selectedGame === g.id
                        ? 'bg-amber-600/20 border-amber-400 text-amber-100'
                        : 'bg-black/20 border-white/10 text-[#CBBBA6] hover:bg-white/5'
                    }`}
                  >
                    <div className="text-sm font-semibold">{g.titleNe}</div>
                    <div className="text-[11px] opacity-75">{g.playersLabel}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                {supportedPlayerCounts.length > 1 && (
                  <div className="flex items-center gap-2 text-xs">
                    <Users className="w-4 h-4 text-[#A89682]" />
                    <span className="text-[#CBBBA6]">खेलाडी:</span>
                    {supportedPlayerCounts.map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setMaxPlayers(cnt)}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                          maxPlayers === cnt ? 'bg-amber-600 text-white' : 'bg-white/5 text-[#CBBBA6]'
                        }`}
                      >
                        {cnt}P
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2 text-xs ml-auto">
                  <button
                    type="button"
                    onClick={() => setIsPublic(true)}
                    className={`px-3 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer ${
                      isPublic ? 'bg-amber-600 text-white' : 'bg-white/5 text-[#CBBBA6]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" /> Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPublic(false)}
                    className={`px-3 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer ${
                      !isPublic ? 'bg-amber-600 text-white' : 'bg-white/5 text-[#CBBBA6]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" /> Private
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCreate}
                disabled={loading || hasUnresolvedRoom}
                className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {loading ? 'रुम बन्दैछ...' : 'रुम सिर्जना गर्नुहोस्'}
              </button>
            </div>

            {/* Join by Code */}
            <div className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Room Code लेख्नुहोस् (जस्तै: KHEL42)"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-black/35 border border-white/15 text-sm font-mono uppercase text-[#F5EFE6] focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                disabled={loading || !joinCode.trim() || hasUnresolvedRoom}
                onClick={() => handleJoinCode(joinCode)}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                कोडबाट जोडिनुहोस्
              </button>
            </div>

            {/* Public Waiting Rooms */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[#CBBBA6]">
                खुला प्रतीक्षारत रुमहरू ({publicRooms.length})
              </h3>
              {publicRooms.length === 0 ? (
                <p className="text-xs text-[#8C7A68] py-2">
                  अहिले कुनै खुला रुम छैन। माथिबाट नयाँ रुम बनाउनुहोस्!
                </p>
              ) : (
                <div className="space-y-2">
                  {publicRooms.map((rm) => {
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
                            Code: {rm.roomCode} · {rm.players.length}/{rm.maxPlayers} खेलाडी
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleJoinCode(rm.roomCode)}
                          className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                        >
                          जोडिनुहोस्
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
