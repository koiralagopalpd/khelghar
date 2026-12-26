import type { GameRoom } from '../types/game';

/**
 * Zero-network offline stub for the standalone games.gopalkoirala.com.np portal.
 * All games run purely inside the visitor's browser with zero calls to G Chautari servers.
 */
export async function recordMatchResult(..._args: unknown[]): Promise<void> {
  // Intentionally a no-op: no server score recording on the standalone web portal.
}

export async function submitRoomMove(..._args: unknown[]): Promise<{ ok: boolean }> {
  return { ok: true };
}

export function getServerNowMs(): number {
  return Date.now();
}

export async function getRoomById(_roomId: string): Promise<GameRoom | null> {
  return null;
}
