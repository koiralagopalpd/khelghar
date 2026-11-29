import { GameType, PlayMode } from '../types/game';

const SESSION_KEY = 'chautari_active_session_v1';
const AI_STATE_PREFIX = 'chautari_ai_state_v1_';

export interface SavedSession {
  activeGame: GameType | null;
  playMode: PlayMode;
  activeRoomId: string | null;
}

export function saveActiveSession(session: SavedSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

export function loadActiveSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSession>;
    return {
      activeGame: parsed.activeGame ?? null,
      playMode: parsed.playMode === 'online' ? 'online' : 'ai',
      activeRoomId: typeof parsed.activeRoomId === 'string' ? parsed.activeRoomId : null,
    };
  } catch {
    return null;
  }
}

export function clearActiveSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export function saveAiGameState<T>(gameType: GameType, state: T): void {
  try {
    localStorage.setItem(`${AI_STATE_PREFIX}${gameType}`, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function loadAiGameState<T>(gameType: GameType): T | null {
  try {
    const raw = localStorage.getItem(`${AI_STATE_PREFIX}${gameType}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
