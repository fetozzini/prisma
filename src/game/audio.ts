// Zero-latency AudioBuffer player backed by pre-generated 16-bit 44.1kHz PCM WAV files in public/sfx/

const SFX_NAMES = [
  'pickup',
  'place',
  'invalid',
  'clear_1',
  'clear_2',
  'clear_3',
  'clear_4',
  'gem',
  'power',
  'record',
  'gameover',
] as const;

type SfxName = (typeof SFX_NAMES)[number];

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rawBuffers = new Map<SfxName, ArrayBuffer>();
  private decodedBuffers = new Map<SfxName, AudioBuffer>();
  private decodingPromise: Promise<void> | null = null;
  private enabled = true;
  private warmed = false;

  constructor(initialEnabled = true) {
    this.enabled = initialEnabled;
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      void this.preloadAll();
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private getBaseUrl(): string {
    const base = import.meta.env?.BASE_URL ?? './';
    return base.endsWith('/') ? base : `${base}/`;
  }

  private async preloadAll(): Promise<void> {
    const base = this.getBaseUrl();
    await Promise.all(
      SFX_NAMES.map(async (name) => {
        try {
          const res = await fetch(`${base}sfx/${name}.wav`);
          if (!res.ok) return;
          const ab = await res.arrayBuffer();
          this.rawBuffers.set(name, ab);
          if (this.ctx && !this.decodedBuffers.has(name)) {
            const decoded = await this.ctx.decodeAudioData(ab.slice(0));
            this.decodedBuffers.set(name, decoded);
          }
        } catch {
          // Silent fallback if offline before cache populated
        }
      }),
    );
  }

  private decodeLoadedBuffers(): void {
    const ctx = this.ctx;
    if (!ctx || this.decodingPromise) return;
    const entries = Array.from(this.rawBuffers.entries()).filter(
      ([name]) => !this.decodedBuffers.has(name),
    );
    if (entries.length === 0) return;
    this.decodingPromise = Promise.all(
      entries.map(async ([name, ab]) => {
        try {
          const decoded = await ctx.decodeAudioData(ab.slice(0));
          this.decodedBuffers.set(name, decoded);
        } catch {
          // Ignore individual decode errors
        }
      }),
    ).then(() => {
      this.decodingPromise = null;
    });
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
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    if (!this.warmed && this.ctx) {
      this.warmed = true;
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // Ignore silent warm-up failures
      }
    }

    this.decodeLoadedBuffers();
  }

  private playBuffer(name: SfxName, rate = 1, volume = 1, delaySec = 0): boolean {
    if (!this.enabled) return false;
    if (!this.ctx || !this.masterGain) this.unlock();
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || ctx.state !== 'running') return false;

    const buffer = this.decodedBuffers.get(name);
    if (!buffer) {
      this.decodeLoadedBuffers();
      return false;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;

    const gain = ctx.createGain();
    gain.gain.value = volume;

    src.connect(gain);
    gain.connect(master);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
    };
    src.start(ctx.currentTime + delaySec);
    return true;
  }

  private playFallbackTone(freq: number, dur = 0.055, vol = 0.14): void {
    if (!this.enabled || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + dur + 0.008);
  }

  playPickup(): void {
    const rate = 0.98 + Math.random() * 0.04;
    if (!this.playBuffer('pickup', rate, 0.8)) {
      this.playFallbackTone(440, 0.045, 0.1);
    }
  }

  playPlace(): void {
    // ±3% playbackRate variation so repeated drops never feel robotic
    const rate = 0.97 + Math.random() * 0.06;
    if (!this.playBuffer('place', rate, 0.92)) {
      this.playFallbackTone(190, 0.055, 0.16);
    }
  }

  playHold(): void {
    if (!this.playBuffer('pickup', 0.9, 0.72, 0)) {
      this.playFallbackTone(349, 0.05, 0.1);
      return;
    }
    this.playBuffer('pickup', 1.12, 0.72, 0.04);
  }

  playInvalid(): void {
    const rate = 0.98 + Math.random() * 0.04;
    if (!this.playBuffer('invalid', rate, 0.85)) {
      this.playFallbackTone(150, 0.08, 0.12);
    }
  }

  playClear(linesCleared: number, combo: number): void {
    const tier = Math.min(4, Math.max(1, linesCleared)) as 1 | 2 | 3 | 4;
    const key = `clear_${tier}` as SfxName;
    const semitones = Math.min(10, Math.max(0, combo - 1));
    const rate = Math.pow(2, semitones / 12);
    if (!this.playBuffer(key, rate, 0.95)) {
      this.playFallbackTone(523.25 * rate, 0.12, 0.14);
    }
  }

  playGemCollect(): void {
    const rate = 0.98 + Math.random() * 0.05;
    if (!this.playBuffer('gem', rate, 0.88)) {
      this.playFallbackTone(1318.5, 0.1, 0.12);
    }
  }

  playPowerReady(): void {
    this.playBuffer('power', 1.16, 0.65);
  }

  playRotate(): void {
    if (!this.playBuffer('power', 1.08, 0.82)) {
      this.playFallbackTone(520, 0.06, 0.12);
    }
  }

  playPulse(): void {
    if (!this.playBuffer('power', 0.95, 0.95)) {
      this.playFallbackTone(240, 0.14, 0.18);
    }
  }

  playSecondChance(): void {
    if (!this.playBuffer('power', 1.0, 1.0)) {
      this.playFallbackTone(330, 0.18, 0.18);
    }
  }

  playNewRecord(): void {
    if (!this.playBuffer('record', 1.0, 0.9)) {
      this.playFallbackTone(784, 0.14, 0.14);
    }
  }

  playDailyComplete(): void {
    if (!this.playBuffer('record', 1.06, 0.95)) {
      this.playFallbackTone(880, 0.16, 0.15);
    }
  }

  playZenRelief(): void {
    this.playBuffer('clear_2', 0.88, 0.82);
  }

  playGameOverCascade(): void {
    if (!this.playBuffer('gameover', 1.0, 0.9)) {
      this.playFallbackTone(220, 0.18, 0.12);
    }
  }

  playGameOver(): void {
    this.playGameOverCascade();
  }
}
