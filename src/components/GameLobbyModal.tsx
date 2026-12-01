import React, { useEffect, useState } from 'react';
import { Copy, Play, Users, X } from 'lucide-react';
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
      const nextGame = requested?.playerCounts.some((count) => count > 2)
        ? initialGameType
        : (GROUP_GAMES_CATALOG[0]?.id ?? 'pasa_ludo');
      setSelectedGame(nextGame);
      const nextMeta = GAMES_CATALOG.find((game) => game.id === nextGame);
      setMaxPlayers(nextMeta?.playerCounts.find((count) => count > 2) ?? 3);
    }
  }, [isOpen, initialGameType]);
  const [maxPlayers, setMaxPlayers] = useState(() => GROUP_GAMES_CATALOG[0]?.playerCounts.find((count) => count > 2) ?? 3);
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

  const handleCreate = async (requestedCount = maxPlayers) => {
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
      const playersCount = supportedPlayerCounts.includes(requestedCount) ? requestedCount : supportedPlayerCounts[0];
      const room = await createGameRoom({
        host: currentUser,
        gameType: selectedGame,
        maxPlayers: playersCount,
        isPublic: false,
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
    <div className="fixed inset-0 z-[70] bg-[#120E0B]/95 flex items-center justify-center p-3">
      <div className="w-full max-w-md rounded-2xl border border-amber-500/30 bg-[#1E1712] p-3 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-amber-100">Group Chat Room</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-[#A89682] hover:bg-white/10" aria-label="बन्द गर्नुहोस्">
            <X className="w-4 h-4" />
          </button>
        </div>
        {error && <div className="mb-2 rounded-lg bg-rose-500/15 border border-rose-400/40 p-2 text-xs text-rose-200">{error}</div>}
        {hasUnresolvedRoom ? (
          <p className="py-6 text-center text-xs text-amber-200">पहिले चालु वा रोकिएको खेल खोल्नुहोस् वा खारेज गर्नुहोस्।</p>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-2">
              {GROUP_GAMES_CATALOG.map((game) => (
                <button key={game.id} type="button" onClick={() => {
                  setSelectedGame(game.id);
                  const first = game.playerCounts.find((count) => count > 2);
                  setMaxPlayers(first ?? 3);
                  setError('');
                }} className={`min-w-0 overflow-hidden rounded-lg border transition-colors ${selectedGame === game.id ? 'border-amber-400 bg-amber-500/15' : 'border-white/10 bg-black/25'}`}>
                  <img src={game.image} alt="" className="w-full h-14 object-cover" />
                  <span className="block truncate px-1 py-1 text-[10px] font-semibold text-[#F5EFE6]">{game.titleNe}</span>
                </button>
              ))}
            </div>
            {selectedGameMeta && (
              <div className="mt-3 border-t border-white/10 pt-3">
                <div className="mb-2 text-center text-xs text-[#CBBBA6]">{selectedGameMeta.titleNe} — खेलाडी संख्या छान्नुहोस्</div>
                <div className="flex justify-center gap-2">
                  {supportedPlayerCounts.map((count) => (
                    <button key={count} type="button" disabled={loading} onClick={() => {
                      setMaxPlayers(count);
                      void handleCreate(count);
                    }} className="min-w-16 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                      {count}P
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {loading && <p className="mt-3 text-center text-xs text-amber-200">गेम तयार हुँदैछ…</p>}
      </div>
    </div>
  );
};
