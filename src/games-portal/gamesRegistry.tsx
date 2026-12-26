import React, { lazy } from 'react';
import type { GameType } from '../games/catalog';

export interface StandaloneGameProps {
  onExit: () => void;
}

type GameComponent = React.ComponentType<StandaloneGameProps>;

/**
 * Lazy-loaded standalone single-player / vs-computer registry.
 * Each game is split into its own chunk so visitors only download the game they open.
 */
export const STANDALONE_GAME_COMPONENTS: Record<GameType, React.LazyExoticComponent<GameComponent>> = {
  pasa_ludo: lazy(async () => {
    const { PasaLudoGame } = await import('../components/games/PasaLudoGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <PasaLudoGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  snake_ladder: lazy(async () => {
    const { SnakeLadderGame } = await import('../components/games/SnakeLadderGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <SnakeLadderGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  bagh_chal: lazy(async () => {
    const { BaghChalGame } = await import('../components/games/BaghChalGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <BaghChalGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  carrom: lazy(async () => {
    const { CarromGame } = await import('../components/games/CarromGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <CarromGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  tayal_chal: lazy(async () => {
    const { TayalChalGame } = await import('../components/games/TayalChalGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <TayalChalGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  call_break: lazy(async () => {
    const { CallBreakGame } = await import('../components/games/CallBreakGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <CallBreakGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  quiz: lazy(async () => {
    const { QuizGame } = await import('../components/games/QuizGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <QuizGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  yatra: lazy(async () => {
    const { JourneyGame } = await import('../components/games/JourneyGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => <JourneyGame onExit={onExit} />,
    };
  }),
  twenty_nine: lazy(async () => {
    const { TwentyNineGame } = await import('../components/games/TwentyNineGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <TwentyNineGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  baghchal_puzzle: lazy(async () => {
    const { BaghChalPuzzleGame } = await import('../components/games/BaghChalPuzzleGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <BaghChalPuzzleGame currentUser={null} onExit={onExit} />
      ),
    };
  }),
  checkers: lazy(async () => {
    const { CheckersGame } = await import('../components/games/CheckersGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <CheckersGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  akshar_khel: lazy(async () => {
    const { AksharKhelGame } = await import('../components/games/AksharKhelGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <AksharKhelGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  hisab_daud: lazy(async () => {
    const { HisabDaudGame } = await import('../components/games/HisabDaudGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <HisabDaudGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
  nepal_khoj: lazy(async () => {
    const { NepalKhojGame } = await import('../components/games/NepalKhojGame');
    return {
      default: ({ onExit }: StandaloneGameProps) => (
        <NepalKhojGame mode="ai" room={null} currentUser={null} onExit={onExit} />
      ),
    };
  }),
};
