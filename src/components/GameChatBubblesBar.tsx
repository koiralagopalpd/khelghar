import React from 'react';
import { GameRoom } from '../types/game';

interface GameChatBubblesBarProps {
  room: GameRoom | null;
  chatBubbles: Record<string, string>;
}

/**
 * Lightweight floating bubble bar used by GameStage for multiplayer games
 * that do not render seat-anchored chat bubbles internally.
 */
export const GameChatBubblesBar: React.FC<GameChatBubblesBarProps> = ({ room, chatBubbles }) => {
  const entries = Object.entries(chatBubbles).filter(([, text]) => Boolean(String(text || '').trim()));
  if (!entries.length) return null;

  const getSenderName = (uid: string): string => {
    const found = room?.players?.find((p) => p.uid === uid);
    return found?.displayName || 'साथी';
  };

  return (
    <div
      className="pointer-events-none fixed left-2 right-2 z-40 flex flex-col items-center gap-1.5"
      style={{ top: 'calc(var(--gchautari-safe-top, env(safe-area-inset-top, 0px)) + 4.4rem)' }}
      aria-live="polite"
    >
      {entries.slice(0, 3).map(([uid, text]) => (
        <div
          key={uid}
          className="max-w-[88vw] truncate rounded-full border border-emerald-300/35 bg-[#0F2420]/92 px-3 py-1 text-xs font-semibold text-emerald-50 shadow-lg backdrop-blur-md"
        >
          <span className="mr-1.5 text-emerald-300">{getSenderName(uid)}:</span>
          <span>{text}</span>
        </div>
      ))}
    </div>
  );
};
