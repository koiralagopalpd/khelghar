import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import {
  Bot,
  Gamepad2,
  Globe,
  MessageSquare,
  Trophy,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { auth } from './lib/firebase';
import {
  getRoomById,
  subscribeFriendRequests,
  subscribeLeaderboard,
  subscribeMyActiveRooms,
  subscribePublicWaitingRooms,
  subscribeRoom,
  subscribeUserProfile,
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

function GameShell() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [friendRequests, setFriendRequests] = useState<FriendRequest[]>([]);
  const [leaderboard, setLeaderboard] = useState<UserProfile[]>([]);
  const [publicRooms, setPublicRooms] = useState<GameRoom[]>([]);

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
        setActiveRoom(null);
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

    // Restore saved online room on refresh/resume
    if (pendingRoomId) {
      getRoomById(pendingRoomId)
        .then((rm) => {
          setPendingRoomId(null);
          if (rm && rm.status !== 'finished' && rm.playerUids.includes(firebaseUser.uid)) {
            setActiveRoom(rm);
            if (rm.status === 'playing') {
              setPlayMode('online');
              setActiveGame(rm.gameType);
            } else {
              setShowLobbyModal(true);
            }
          }
        })
        .catch(() => setPendingRoomId(null));
    }

    const unsubMyActive = subscribeMyActiveRooms(firebaseUser.uid, (myRooms) => {
      const playing = myRooms.find((r) => r.status === 'playing');
      if (playing && !activeRoom) {
        setActiveRoom(playing);
        setPlayMode('online');
        setActiveGame(playing.gameType);
        setShowLobbyModal(false);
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

  // Active Multiplayer Room listener
  useEffect(() => {
    if (!activeRoom?.id || !firebaseUser) return;
    const unsub = subscribeRoom(activeRoom.id, (updated) => {
      if (!updated) {
        setActiveRoom(null);
        return;
      }
      setActiveRoom(updated);
      if (updated.status === 'playing' || updated.status === 'finished') {
        setShowLobbyModal(false);
        setPlayMode('online');
        setActiveGame(updated.gameType);
      }
    });
    return () => unsub();
  }, [activeRoom?.id, firebaseUser]);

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

  const handleEnterRoom = (room: GameRoom) => {
    setActiveRoom(room);
    if (room.status === 'playing') {
      setPlayMode('online');
      setActiveGame(room.gameType);
      setShowLobbyModal(false);
    } else {
      setShowLobbyModal(true);
    }
  };

  const handleExitGame = () => {
    setActiveGame(null);
    if (activeRoom?.status === 'finished' || activeRoom?.status === 'waiting') {
      setActiveRoom(null);
    }
    clearActiveSession();
  };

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

      {/* Main Viewport: Either Active Game Board OR Chautari Hub */}
      {activeGame ? (
        <main className="flex-1 min-h-0 flex items-center justify-center bg-[#120E0B] overflow-hidden">
          {activeGame === 'pasa_ludo' && (
            <PasaLudoGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
            />
          )}
          {activeGame === 'kaudi_ludo' && (
            <KaudiLudoGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
            />
          )}
          {activeGame === 'bagh_chal' && (
            <BaghChalGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
            />
          )}
          {activeGame === 'carrom' && (
            <CarromGame
              mode={playMode}
              room={activeRoom}
              currentUser={profile}
              onExit={handleExitGame}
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
                {/* Bespoke SVG Title Lockup */}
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
      />

      <GameLobbyModal
        isOpen={showLobbyModal}
        onClose={() => setShowLobbyModal(false)}
        currentUser={profile}
        activeRoom={activeRoom}
        publicRooms={publicRooms}
        onRequireLogin={() => {
          setShowLobbyModal(false);
          setShowAuthModal(true);
        }}
        onRoomJoined={(room) => {
          if (room) handleEnterRoom(room);
          else setActiveRoom(null);
        }}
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
