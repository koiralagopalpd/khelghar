import { isHapticsEnabled } from './gameSettings';

export type HapticStyle = 'light' | 'medium' | 'heavy' | 'success';

type HapticBridgeWindow = Window & {
  GChautariAndroid?: {
    hapticImpact?: (style: string) => void;
  };
};

export function triggerHaptic(style: HapticStyle = 'light'): void {
  if (typeof window === 'undefined') return;
  if (!isHapticsEnabled()) return;
  try {
    const nativeBridge = (window as HapticBridgeWindow).GChautariAndroid;
    if (nativeBridge && typeof nativeBridge.hapticImpact === 'function') {
      nativeBridge.hapticImpact(style);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const duration = style === 'heavy' ? 22 : style === 'success' ? 16 : style === 'medium' ? 12 : 7;
      navigator.vibrate(duration);
    }
  } catch {
    // Ignore unsupported haptic hardware or blocked vibration calls.
  }
}
