// Pre-warmed low-latency procedural Web Audio synthesizer (zero external files)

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
  private masterFilter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private enabled = true;
  private warmed = false;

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
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      } catch {
        this.ctx = new AudioCtx();
      }
      // Persistent master signal chain — reused across every sound event
      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = 'lowpass';
      this.masterFilter.frequency.value = 2100;
      this.masterFilter.Q.value = 0.7;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;

      this.masterFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    // Play a 1-sample silent buffer once to wake iOS/Android hardware output immediately
    if (!this.warmed && this.ctx) {
      this.warmed = true;
      try {
        const buffer = this.ctx.createBuffer(1, 1, 22050);
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.ctx.destination);
        source.start(0);
      } catch {
        // Ignore silent warm-up failures
      }
    }
  }

  private playTone(
    freq: number,
    delay: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
    pitchEndFreq?: number,
  ): void {
    if (!this.enabled) return;
    if (!this.ctx || !this.masterFilter) {
      this.unlock();
    }
    const ctx = this.ctx;
    const target = this.masterFilter;
    if (!ctx || !target || ctx.state !== 'running') return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (pitchEndFreq !== undefined && pitchEndFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(pitchEndFreq, now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(target);

    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };

    osc.start(now);
    osc.stop(now + duration + 0.008);
  }

  playPickup(): void {
    this.playTone(392.0, 0, 0.045, 0.14, 'triangle', 493.88);
  }

  playPlace(): void {
    // Punchy low wood-thud drop
    this.playTone(230.0, 0, 0.055, 0.22, 'sine', 118.0);
  }

  playHold(): void {
    this.playTone(329.63, 0, 0.065, 0.14, 'sine');
    this.playTone(440.0, 0.04, 0.085, 0.12, 'triangle');
  }

  playInvalid(): void {
    this.playTone(180.0, 0, 0.075, 0.14, 'triangle', 142.0);
    this.playTone(145.0, 0.05, 0.09, 0.12, 'triangle', 120.0);
  }

  playClear(linesCleared: number, combo: number): void {
    const baseIdx = Math.min(PENTATONIC_HZ.length - 4, Math.max(0, combo - 1));
    const noteCount = Math.min(4, Math.max(2, linesCleared + 1));
    for (let i = 0; i < noteCount; i++) {
      const hz = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, baseIdx + i)];
      this.playTone(hz, i * 0.042, 0.18, 0.16, 'sine');
    }
    if (linesCleared >= 3) {
      const topHz = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, baseIdx + 3)] * 1.25;
      this.playTone(topHz, noteCount * 0.042, 0.22, 0.13, 'triangle');
    }
  }

  playPowerReady(): void {
    this.playTone(523.25, 0, 0.12, 0.13, 'sine');
    this.playTone(659.25, 0.05, 0.13, 0.13, 'sine');
    this.playTone(783.99, 0.1, 0.2, 0.15, 'triangle');
  }

  playRotate(): void {
    this.playTone(440.0, 0, 0.06, 0.14, 'triangle', 587.33);
  }

  playPulse(): void {
    this.playTone(190.0, 0, 0.19, 0.24, 'sine', 68.0);
    this.playTone(523.25, 0.025, 0.16, 0.12, 'triangle', 783.99);
  }

  playZenRelief(): void {
    this.playTone(261.63, 0, 0.22, 0.12, 'sine');
    this.playTone(329.63, 0.065, 0.22, 0.12, 'sine');
    this.playTone(392.0, 0.13, 0.24, 0.13, 'sine');
    this.playTone(523.25, 0.2, 0.3, 0.12, 'triangle');
  }

  playGameOver(): void {
    this.playTone(329.63, 0, 0.16, 0.14, 'sine', 293.66);
    this.playTone(261.63, 0.1, 0.18, 0.13, 'sine', 220.0);
    this.playTone(196.0, 0.2, 0.26, 0.14, 'triangle', 155.56);
  }
}
