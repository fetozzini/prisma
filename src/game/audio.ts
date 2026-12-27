// Procedural Web Audio API synthesizer — soft marimba/kalimba palette (no external files)

const PENTATONIC_HZ = [
  261.63, // C4
  293.66, // D4
  329.63, // E4
  392.0,  // G4
  440.0,  // A4
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  constructor(initialEnabled = true) {
    this.enabled = initialEnabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private getContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private playMarimbaNote(
    freq: number,
    delay: number,
    duration: number,
    volume: number,
    overtoneRatio = 3.0,
    filterCutoff = 1800,
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(400, filterCutoff * 0.45), now + duration);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(volume, now + 0.008);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    // Fundamental sine (warm woody body)
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    // Fast-decay wooden overtone (kalimba/marimba transient)
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * overtoneRatio, now);
    const overtoneGain = ctx.createGain();
    overtoneGain.gain.setValueAtTime(0.28, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, now + Math.min(0.06, duration * 0.35));

    osc1.connect(filter);
    osc2.connect(overtoneGain);
    overtoneGain.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.02);
    osc2.stop(now + duration + 0.02);
  }

  playPickup(): void {
    this.playMarimbaNote(392.0, 0, 0.09, 0.11, 2.5, 1600);
  }

  playPlace(): void {
    this.playMarimbaNote(196.0, 0, 0.08, 0.16, 2.0, 950);
    this.playMarimbaNote(293.66, 0.015, 0.07, 0.06, 2.2, 1200);
  }

  playHold(): void {
    this.playMarimbaNote(329.63, 0, 0.12, 0.12, 2.5, 1500);
    this.playMarimbaNote(440.0, 0.055, 0.14, 0.1, 2.5, 1700);
  }

  playInvalid(): void {
    this.playMarimbaNote(185.0, 0, 0.12, 0.11, 1.5, 650);
    this.playMarimbaNote(155.56, 0.06, 0.14, 0.09, 1.5, 550);
  }

  playClear(linesCleared: number, combo: number): void {
    const baseIdx = Math.min(PENTATONIC_HZ.length - 4, Math.max(0, combo - 1));
    const noteCount = Math.min(4, Math.max(2, linesCleared + 1));
    for (let i = 0; i < noteCount; i++) {
      const hz = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, baseIdx + i)];
      this.playMarimbaNote(hz, i * 0.052, 0.34, 0.14, 3.0, 2200);
    }
    if (linesCleared >= 3) {
      const topHz = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, baseIdx + 3)] * 1.25;
      this.playMarimbaNote(topHz, noteCount * 0.052, 0.45, 0.1, 2.5, 2800);
    }
  }

  playPowerReady(): void {
    this.playMarimbaNote(523.25, 0, 0.22, 0.11, 2.0, 2600);
    this.playMarimbaNote(659.25, 0.07, 0.24, 0.11, 2.0, 2600);
    this.playMarimbaNote(783.99, 0.14, 0.36, 0.13, 2.0, 3000);
  }

  playRotate(): void {
    this.playMarimbaNote(440.0, 0, 0.1, 0.12, 2.5, 2100);
    this.playMarimbaNote(587.33, 0.045, 0.15, 0.12, 2.5, 2300);
  }

  playPulse(): void {
    this.playMarimbaNote(130.81, 0, 0.32, 0.2, 2.0, 1100);
    this.playMarimbaNote(261.63, 0.02, 0.26, 0.13, 3.0, 1900);
    this.playMarimbaNote(523.25, 0.05, 0.28, 0.1, 2.0, 2500);
  }

  playZenRelief(): void {
    this.playMarimbaNote(261.63, 0, 0.55, 0.11, 2.0, 1500);
    this.playMarimbaNote(329.63, 0.09, 0.55, 0.11, 2.0, 1600);
    this.playMarimbaNote(392.0, 0.18, 0.65, 0.12, 2.0, 1800);
    this.playMarimbaNote(523.25, 0.28, 0.75, 0.1, 2.0, 2000);
  }

  playGameOver(): void {
    this.playMarimbaNote(329.63, 0, 0.28, 0.13, 2.0, 1200);
    this.playMarimbaNote(261.63, 0.14, 0.32, 0.12, 2.0, 1000);
    this.playMarimbaNote(196.0, 0.28, 0.45, 0.12, 1.5, 800);
  }
}
