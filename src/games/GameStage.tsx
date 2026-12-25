import { lazy, Suspense } from 'react';
import { GameRoom, GameType, PlayMode, UserProfile } from '../types/game';
import { GameChatBubblesBar } from '../components/GameChatBubblesBar';

const SnakeLadderGame = lazy(() =>
  import('../components/games/SnakeLadderGame').then((m) => ({ default: m.SnakeLadderGame }))
);
const PasaLudoGame = lazy(() =>
  import('../components/games/PasaLudoGame').then((m) => ({ default: m.PasaLudoGame }))
);
const BaghChalGame = lazy(() =>
  import('../components/games/BaghChalGame').then((m) => ({ default: m.BaghChalGame }))
);
const CarromGame = lazy(() =>
  import('../components/games/CarromGame').then((m) => ({ default: m.CarromGame }))
);
const TayalChalGame = lazy(() =>
  import('../components/games/TayalChalGame').then((m) => ({ default: m.TayalChalGame }))
);
const CallBreakGame = lazy(() =>
  import('../components/games/CallBreakGame').then((m) => ({ default: m.CallBreakGame }))
);
const QuizGame = lazy(() =>
  import('../components/games/QuizGame').then((m) => ({ default: m.QuizGame }))
);
const JourneyGame = lazy(() =>
  import('../components/games/JourneyGame').then((m) => ({ default: m.JourneyGame }))
);
const TwentyNineGame = lazy(() =>
  import('../components/games/TwentyNineGame').then((m) => ({ default: m.TwentyNineGame }))
);
const BaghChalPuzzleGame = lazy(() =>
  import('../components/games/BaghChalPuzzleGame').then((m) => ({ default: m.BaghChalPuzzleGame }))
);
const CheckersGame = lazy(() =>
  import('../components/games/CheckersGame').then((m) => ({ default: m.CheckersGame }))
);
const AksharKhelGame = lazy(() =>
  import('../components/games/AksharKhelGame').then((m) => ({ default: m.AksharKhelGame }))
);
const HisabDaudGame = lazy(() =>
  import('../components/games/HisabDaudGame').then((m) => ({ default: m.HisabDaudGame }))
);
const NepalKhojGame = lazy(() =>
  import('../components/games/NepalKhojGame').then((m) => ({ default: m.NepalKhojGame }))
);

interface GameStageProps {
  activeGame: GameType;
  playMode: PlayMode;
  activeRoom: GameRoom | null;
  profile: UserProfile | null;
  chatBubbles: Record<string, string>;
  onExit: () => void;
  onSendInGameChat: (text: string) => void;
}

export function GameStage({
  activeGame,
  playMode,
  activeRoom,
  profile,
  chatBubbles,
  onExit,
  onSendInGameChat,
}: GameStageProps) {
  const renderGame = () => {
    switch (activeGame) {
      case 'pasa_ludo':
        return (
          <PasaLudoGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            chatBubbles={chatBubbles}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'snake_ladder':
        return (
          <SnakeLadderGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            chatBubbles={chatBubbles}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'bagh_chal':
        return (
          <BaghChalGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            chatBubbles={chatBubbles}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'carrom':
        return (
          <CarromGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            chatBubbles={chatBubbles}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'yatra':
        return <JourneyGame onExit={onExit} />;
      case 'tayal_chal':
        return (
          <TayalChalGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            chatBubbles={chatBubbles}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'call_break':
        return (
          <CallBreakGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'quiz':
        return (
          <QuizGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'twenty_nine':
        return (
          <TwentyNineGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'baghchal_puzzle':
        return <BaghChalPuzzleGame currentUser={profile} onExit={onExit} />;
      case 'checkers':
        return (
          <CheckersGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'akshar_khel':
        return (
          <AksharKhelGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'hisab_daud':
        return (
          <HisabDaudGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            onSendInGameChat={onSendInGameChat}
          />
        );
      case 'nepal_khoj':
        return (
          <NepalKhojGame
            mode={playMode}
            room={activeRoom}
            currentUser={profile}
            onExit={onExit}
            onSendInGameChat={onSendInGameChat}
          />
        );
      default: {
        const exhaustiveCheck: never = activeGame;
        return exhaustiveCheck;
      }
    }
  };

  const usesOverlayBubbles =
    playMode === 'online' &&
    ['tayal_chal', 'call_break', 'quiz', 'twenty_nine', 'checkers', 'akshar_khel', 'hisab_daud', 'nepal_khoj'].includes(
      activeGame
    );

  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center p-8 text-xs font-medium text-emerald-200">
          खेल लोड हुँदैछ...
        </div>
      }
    >
      {usesOverlayBubbles && <GameChatBubblesBar room={activeRoom} chatBubbles={chatBubbles} />}
      {renderGame()}
    </Suspense>
  );
}
