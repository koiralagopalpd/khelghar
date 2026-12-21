export const GAME_SETTINGS_EVENT = 'chautari:game-settings-changed';
const HAPTICS_KEY = 'chautari_haptics_enabled';
const PREF_PREFIX = 'chautari_game_pref_';

export function emitGameSettingsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(GAME_SETTINGS_EVENT));
  }
}

export function isHapticsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(HAPTICS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(HAPTICS_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  emitGameSettingsChanged();
}

export function getGamePref<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(`${PREF_PREFIX}${key}`);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setGamePref<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`${PREF_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
  emitGameSettingsChanged();
}
