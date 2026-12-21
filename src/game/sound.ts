// Web Audio API synthesizer for responsive Candy Crush audio feedback

class CandySoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  constructor() {
    try {
      if (typeof localStorage !== 'undefined') {
        this.muted = localStorage.getItem('chautari_muted') === '1';
      }
    } catch {
      this.muted = false;
    }
  }

  private ensureContext(): AudioContext | null {
    try {
      if (typeof localStorage !== 'undefined') {
        this.muted = localStorage.getItem('chautari_muted') === '1';
      }
    } catch {
      // ignore storage errors
    }
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.14,
    delay = 0,
    endFreq?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public swap() {
    this.playTone(360, 0.09, 'triangle', 0.11, 0, 540);
  }

  public invalid() {
    this.playTone(230, 0.12, 'sawtooth', 0.07, 0, 160);
    this.playTone(170, 0.14, 'sawtooth', 0.06, 0.08, 120);
  }

  public match(cascade = 1) {
    // Major pentatonic ascending scale for cascading combos (C5 -> D5 -> E5 -> G5 -> A5 -> C6 -> D6 -> E6)
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];
    const base = scale[Math.min(scale.length - 1, Math.max(0, cascade - 1))];
    this.playTone(base, 0.16, 'triangle', 0.15, 0, base * 1.15);
    this.playTone(base * 1.5, 0.14, 'sine', 0.08, 0.04);
  }

  public createSpecial() {
    this.playTone(587.33, 0.12, 'sine', 0.12, 0);
    this.playTone(880, 0.18, 'triangle', 0.14, 0.06, 1174.66);
  }

  public striped() {
    this.playTone(900, 0.22, 'sawtooth', 0.1, 0, 260);
    this.playTone(1240, 0.18, 'sine', 0.12, 0.02, 480);
  }

  public bomb() {
    this.playTone(150, 0.28, 'triangle', 0.22, 0, 48);
    this.playTone(240, 0.18, 'sawtooth', 0.1, 0.02, 70);
  }

  public colorBomb() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.2, 'sine', 0.1, idx * 0.045, n * 1.06);
    });
  }

  public jellyCrack() {
    this.playTone(740, 0.08, 'sine', 0.1, 0, 1100);
  }

  public sugarCrush() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((n, i) => {
      this.playTone(n, 0.24, 'triangle', 0.13, i * 0.07);
    });
  }

  public win() {
    const fanfare = [
      { f: 523.25, d: 0.16, t: 0 },
      { f: 659.25, d: 0.16, t: 0.11 },
      { f: 783.99, d: 0.16, t: 0.22 },
      { f: 1046.5, d: 0.45, t: 0.34 },
      { f: 1318.51, d: 0.42, t: 0.36 },
    ];
    fanfare.forEach((n) => this.playTone(n.f, n.d, 'triangle', 0.14, n.t));
  }

  public lose() {
    this.playTone(392, 0.18, 'triangle', 0.12, 0, 349.23);
    this.playTone(349.23, 0.22, 'triangle', 0.12, 0.16, 293.66);
    this.playTone(293.66, 0.38, 'sine', 0.12, 0.34, 246.94);
  }
}

export const soundFX = new CandySoundEngine();
