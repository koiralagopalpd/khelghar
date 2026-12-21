import { emitGameSettingsChanged } from './gameSettings';

class SoundFX {
  private ctx: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      this.muted = localStorage.getItem('chautari_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  isMuted() {
    return this.muted;
  }

  setMuted(val: boolean) {
    this.muted = val;
    try {
      localStorage.setItem('chautari_muted', val ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    emitGameSettingsChanged();
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private tone(freq: number, duration: number, type: OscillatorType = 'triangle', gainPeak = 0.14, delay = 0) {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playDiceRoll() {
    for (let i = 0; i < 4; i++) {
      this.tone(240 + Math.random() * 180, 0.05, 'square', 0.05, i * 0.055);
    }
  }

  playCowrieClatter() {
    const freqs = [1100, 1420, 960, 1680];
    freqs.forEach((f, idx) => {
      this.tone(f, 0.055, 'sine', 0.08, idx * 0.045);
    });
  }

  playStep() {
    this.tone(420, 0.065, 'triangle', 0.11);
  }

  playPlace() {
    this.tone(330, 0.08, 'sine', 0.13);
    this.tone(495, 0.07, 'triangle', 0.08, 0.03);
  }

  playCapture() {
    this.tone(520, 0.09, 'sawtooth', 0.09, 0);
    this.tone(290, 0.16, 'triangle', 0.13, 0.06);
  }

  playClack(intensity = 1) {
    const clamped = Math.max(0.2, Math.min(1.5, intensity));
    this.tone(680 + clamped * 220, 0.045, 'triangle', 0.11 * clamped);
  }

  playPocket() {
    this.tone(280, 0.09, 'sine', 0.16, 0);
    this.tone(560, 0.14, 'sine', 0.12, 0.05);
  }

  playFoul() {
    this.tone(190, 0.18, 'sawtooth', 0.09, 0);
    this.tone(145, 0.22, 'sawtooth', 0.08, 0.1);
  }

  playWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.tone(n, 0.24, 'triangle', 0.14, idx * 0.11);
    });
  }
}

export const soundFX = new SoundFX();
