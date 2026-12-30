import fs from 'node:fs';
import path from 'node:path';

const SAMPLE_RATE = 44100;
const OUT_DIR = path.resolve(process.cwd(), 'public', 'sfx');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Deterministic PRNG for reproducible DSP noise bursts
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 0x100000000) * 2 - 1;
  };
}

function createBuffer(durationSec) {
  return new Float32Array(Math.max(1, Math.round(durationSec * SAMPLE_RATE)));
}

// 2nd-order RBJ biquad filter
function applyBiquad(buf, type, freq, q = 0.707) {
  const omega = (2 * Math.PI * Math.min(SAMPLE_RATE * 0.48, Math.max(20, freq))) / SAMPLE_RATE;
  const sin = Math.sin(omega);
  const cos = Math.cos(omega);
  const alpha = sin / (2 * Math.max(0.05, q));
  let b0, b1, b2;
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = (1 - cos) / 2;
  } else if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  } else {
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = (1 + cos) / 2;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const out = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = nb0 * x + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    out[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
  return out;
}

// 4-tap early-reflection wood-room reverb (warm, tight, never muddy)
function applyWoodReverb(buf, wet = 0.16) {
  const taps = [
    { ms: 13.7, gain: 0.42 },
    { ms: 26.3, gain: 0.28 },
    { ms: 41.9, gain: 0.18 },
    { ms: 63.1, gain: 0.11 },
  ];
  const reverb = new Float32Array(buf.length);
  for (const tap of taps) {
    const d = Math.round((tap.ms / 1000) * SAMPLE_RATE);
    for (let i = d; i < buf.length; i++) {
      reverb[i] += buf[i - d] * tap.gain;
    }
  }
  const damp = applyBiquad(reverb, 'lowpass', 2800, 0.7);
  const out = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    out[i] = buf[i] + damp[i] * wet;
  }
  return out;
}

// Warm marimba/kalimba bar note with anharmonic partials [1.0, 3.98, 9.2] and mallet transient
function addMarimbaNote(buf, startSec, freq, durSec, gain, rng, malletGain = 0.16, bright = 1.0) {
  const start = Math.round(startSec * SAMPLE_RATE);
  const len = Math.round(durSec * SAMPLE_RATE);
  const end = Math.min(buf.length, start + len);
  const attack = Math.max(1, Math.round(0.0028 * SAMPLE_RATE));

  const noise = new Float32Array(Math.min(len, Math.round(0.025 * SAMPLE_RATE)));
  for (let i = 0; i < noise.length; i++) {
    noise[i] = rng() * Math.exp(-i / (0.0045 * SAMPLE_RATE));
  }
  const mallet = applyBiquad(noise, 'bandpass', Math.min(4800, freq * 3.1 * bright), 1.6);

  const p1 = 2 * Math.PI * freq / SAMPLE_RATE;
  const p2 = 2 * Math.PI * (freq * 3.98) / SAMPLE_RATE;
  const p3 = 2 * Math.PI * (freq * 9.2) / SAMPLE_RATE;

  for (let i = start; i < end; i++) {
    const n = i - start;
    const t = n / SAMPLE_RATE;
    const envAtk = n < attack ? n / attack : 1.0;
    const env1 = Math.exp(-t / (durSec * 0.34));
    const env2 = Math.exp(-t / (durSec * 0.085));
    const env3 = Math.exp(-t / (durSec * 0.028));

    const body =
      Math.sin(p1 * n) * env1 * 1.0 +
      Math.sin(p2 * n) * env2 * 0.24 * bright +
      Math.sin(p3 * n) * env3 * 0.07 * bright;

    const click = n < mallet.length ? mallet[n] * malletGain : 0;
    buf[i] += (body * envAtk + click) * gain;
  }
}

function finalizeBuffer(buf, targetPeakDb = -1.5) {
  // Remove DC offset
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  const mean = sum / buf.length;
  for (let i = 0; i < buf.length; i++) buf[i] -= mean;

  // Smooth cosine tail fade (last 8ms) to prevent clicks
  const fadeLen = Math.min(Math.round(0.008 * SAMPLE_RATE), Math.floor(buf.length / 4));
  for (let i = 0; i < fadeLen; i++) {
    const t = i / fadeLen;
    buf[buf.length - 1 - i] *= 0.5 * (1 - Math.cos(Math.PI * t));
  }

  // Peak normalize safely <= -1.5 dBFS (no clipping)
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]);
    if (a > peak) peak = a;
  }
  const targetPeak = Math.pow(10, targetPeakDb / 20);
  const scale = peak > 1e-6 ? targetPeak / peak : 1;
  for (let i = 0; i < buf.length; i++) {
    buf[i] = Math.max(-0.99, Math.min(0.99, buf[i] * scale));
  }
  return buf;
}

function writeWav(filename, floatBuf) {
  const numSamples = floatBuf.length;
  const dataSize = numSamples * 2;
  const wav = Buffer.alloc(44 + dataSize);

  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16); // PCM chunk size
  wav.writeUInt16LE(1, 20); // PCM format
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  wav.writeUInt16LE(2, 32); // block align
  wav.writeUInt16LE(16, 34); // bits per sample
  wav.write('data', 36);
  wav.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(floatBuf[i] * 32767);
    wav.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), 44 + i * 2);
  }

  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, wav);
  console.log(`Generated public/sfx/${filename} (${wav.length} bytes, ${(numSamples / SAMPLE_RATE * 1000).toFixed(0)}ms)`);
}

// 1. pickup.wav (~75ms soft kalimba pluck + damped wood click)
{
  const rng = makeRng(101);
  let buf = createBuffer(0.08);
  addMarimbaNote(buf, 0, 523.25, 0.072, 0.85, rng, 0.22, 0.85);
  addMarimbaNote(buf, 0.008, 783.99, 0.055, 0.22, rng, 0.05, 0.7);
  buf = applyWoodReverb(buf, 0.08);
  writeWav('pickup.wav', finalizeBuffer(buf, -3.5));
}

// 2. place.wav (~115ms deep mechanical/wood "thock": 210 -> 92Hz body + 750Hz bandpass transient)
{
  const rng = makeRng(202);
  let buf = createBuffer(0.115);
  let phase = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const f = 92 + 118 * Math.exp(-t / 0.018);
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    const atk = Math.min(1, t / 0.0018);
    const bodyEnv = Math.exp(-t / 0.028);
    buf[i] += Math.sin(phase) * bodyEnv * atk * 1.0;
    // Slight wooden hollow overtone
    buf[i] += Math.sin(phase * 2.15) * Math.exp(-t / 0.014) * atk * 0.26;
  }
  const clickRaw = new Float32Array(Math.round(0.028 * SAMPLE_RATE));
  for (let i = 0; i < clickRaw.length; i++) {
    clickRaw[i] = rng() * Math.exp(-i / (0.0038 * SAMPLE_RATE));
  }
  const click = applyBiquad(clickRaw, 'bandpass', 750, 1.8);
  for (let i = 0; i < click.length; i++) {
    buf[i] += click[i] * 0.65;
  }
  buf = applyWoodReverb(buf, 0.11);
  writeWav('place.wav', finalizeBuffer(buf, -1.8));
}

// 3. invalid.wav (~160ms muffled double low wood knock 155 -> 128Hz)
{
  const rng = makeRng(303);
  let buf = createBuffer(0.165);
  const knocks = [
    { start: 0, f0: 162, f1: 122, gain: 0.9 },
    { start: 0.068, f0: 138, f1: 102, gain: 0.85 },
  ];
  for (const k of knocks) {
    const s = Math.round(k.start * SAMPLE_RATE);
    const len = Math.round(0.075 * SAMPLE_RATE);
    let ph = 0;
    for (let i = 0; i < len && s + i < buf.length; i++) {
      const t = i / SAMPLE_RATE;
      const f = k.f1 + (k.f0 - k.f1) * Math.exp(-t / 0.02);
      ph += (2 * Math.PI * f) / SAMPLE_RATE;
      const env = Math.min(1, t / 0.003) * Math.exp(-t / 0.024);
      buf[s + i] += Math.sin(ph) * env * k.gain;
    }
    const nRaw = new Float32Array(Math.round(0.014 * SAMPLE_RATE));
    for (let i = 0; i < nRaw.length; i++) nRaw[i] = rng() * Math.exp(-i / (0.003 * SAMPLE_RATE));
    const knockClick = applyBiquad(nRaw, 'lowpass', 520, 0.9);
    for (let i = 0; i < knockClick.length && s + i < buf.length; i++) {
      buf[s + i] += knockClick[i] * 0.45 * k.gain;
    }
  }
  buf = applyBiquad(buf, 'lowpass', 820, 0.7);
  writeWav('invalid.wav', finalizeBuffer(buf, -2.8));
}

// 4-7. clear_1..clear_4.wav (warm rosewood pentatonic marimba/kalimba chords)
const clearConfigs = [
  {
    name: 'clear_1.wav',
    dur: 0.36,
    notes: [
      { t: 0.0, f: 392.0, d: 0.28, g: 0.72 },
      { t: 0.048, f: 523.25, d: 0.3, g: 0.85 },
    ],
    bright: 0.95,
    wet: 0.17,
    seed: 401,
  },
  {
    name: 'clear_2.wav',
    dur: 0.44,
    notes: [
      { t: 0.0, f: 392.0, d: 0.32, g: 0.65 },
      { t: 0.042, f: 523.25, d: 0.34, g: 0.78 },
      { t: 0.088, f: 659.25, d: 0.35, g: 0.86 },
    ],
    bright: 1.05,
    wet: 0.2,
    seed: 402,
  },
  {
    name: 'clear_3.wav',
    dur: 0.52,
    notes: [
      { t: 0.0, f: 440.0, d: 0.38, g: 0.62 },
      { t: 0.038, f: 523.25, d: 0.4, g: 0.72 },
      { t: 0.078, f: 659.25, d: 0.42, g: 0.8 },
      { t: 0.122, f: 783.99, d: 0.4, g: 0.88 },
    ],
    bright: 1.15,
    wet: 0.23,
    seed: 403,
  },
  {
    name: 'clear_4.wav',
    dur: 0.62,
    notes: [
      { t: 0.0, f: 523.25, d: 0.44, g: 0.62 },
      { t: 0.034, f: 659.25, d: 0.46, g: 0.72 },
      { t: 0.07, f: 783.99, d: 0.48, g: 0.8 },
      { t: 0.108, f: 1046.5, d: 0.48, g: 0.88 },
      { t: 0.148, f: 1318.5, d: 0.45, g: 0.72 },
    ],
    bright: 1.25,
    wet: 0.26,
    seed: 404,
  },
];

for (const cfg of clearConfigs) {
  const rng = makeRng(cfg.seed);
  let buf = createBuffer(cfg.dur);
  for (const n of cfg.notes) {
    addMarimbaNote(buf, n.t, n.f, n.d, n.g, rng, 0.18, cfg.bright);
  }
  buf = applyWoodReverb(buf, cfg.wet);
  writeWav(cfg.name, finalizeBuffer(buf, -1.6));
}

// 8. gem.wav (~340ms crystalline bell/celesta triad E6 -> A6 -> C#7)
{
  let buf = createBuffer(0.35);
  const notes = [
    { t: 0.0, f: 1318.51, g: 0.6 },
    { t: 0.045, f: 1760.0, g: 0.72 },
    { t: 0.09, f: 2217.46, g: 0.8 },
  ];
  for (const n of notes) {
    const start = Math.round(n.t * SAMPLE_RATE);
    const len = buf.length - start;
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const atk = Math.min(1, t / 0.002);
      const env = Math.exp(-t / 0.11);
      const shimmer =
        Math.sin(2 * Math.PI * n.f * t) * 1.0 +
        Math.sin(2 * Math.PI * n.f * 2.01 * t) * Math.exp(-t / 0.045) * 0.28 +
        Math.sin(2 * Math.PI * n.f * 3.0 * t) * Math.exp(-t / 0.025) * 0.1;
      buf[start + i] += shimmer * atk * env * n.g;
    }
  }
  buf = applyWoodReverb(buf, 0.24);
  writeWav('gem.wav', finalizeBuffer(buf, -2.0));
}

// 9. power.wav (~380ms smooth futuristic resonant harmonic pulse sweep)
{
  const rng = makeRng(909);
  let buf = createBuffer(0.38);
  let p1 = 0;
  let p2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const u = t / 0.38;
    const f = 180 * Math.pow(3.4, u * 0.85);
    p1 += (2 * Math.PI * f) / SAMPLE_RATE;
    p2 += (2 * Math.PI * f * 1.5) / SAMPLE_RATE;
    const env = Math.sin(Math.PI * Math.min(1, u / 0.12)) * (u < 0.12 ? 1 : Math.exp(-(t - 0.045) / 0.11));
    const whoosh = rng() * 0.08 * Math.exp(-t / 0.09);
    buf[i] += (Math.sin(p1) * 0.72 + Math.sin(p2) * 0.3 + whoosh) * env;
  }
  buf = applyBiquad(buf, 'lowpass', 2400, 1.3);
  buf = applyWoodReverb(buf, 0.22);
  writeWav('power.wav', finalizeBuffer(buf, -1.8));
}

// 10. record.wav (~540ms elegant 3-note ascending fanfare G5 -> B5 -> D6)
{
  const rng = makeRng(1010);
  let buf = createBuffer(0.55);
  addMarimbaNote(buf, 0.0, 783.99, 0.34, 0.72, rng, 0.14, 1.15);
  addMarimbaNote(buf, 0.09, 987.77, 0.36, 0.78, rng, 0.14, 1.2);
  addMarimbaNote(buf, 0.18, 1174.66, 0.36, 0.9, rng, 0.16, 1.25);
  // Subtle harmonic fifth shimmer on final note
  addMarimbaNote(buf, 0.19, 1567.98, 0.34, 0.36, rng, 0.04, 1.1);
  buf = applyWoodReverb(buf, 0.24);
  writeWav('record.wav', finalizeBuffer(buf, -1.6));
}

// 11. gameover.wav (~680ms warm melancholic descending chord A4 -> F4 -> D4 -> C4)
{
  const rng = makeRng(1111);
  let buf = createBuffer(0.68);
  addMarimbaNote(buf, 0.0, 440.0, 0.48, 0.74, rng, 0.12, 0.7);
  addMarimbaNote(buf, 0.11, 349.23, 0.5, 0.76, rng, 0.11, 0.65);
  addMarimbaNote(buf, 0.22, 293.66, 0.46, 0.78, rng, 0.1, 0.6);
  addMarimbaNote(buf, 0.33, 261.63, 0.34, 0.82, rng, 0.09, 0.55);
  buf = applyBiquad(buf, 'lowpass', 1800, 0.7);
  buf = applyWoodReverb(buf, 0.26);
  writeWav('gameover.wav', finalizeBuffer(buf, -2.0));
}
