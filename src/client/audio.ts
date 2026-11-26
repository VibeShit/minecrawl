// Tiny WebAudio synth for sound effects. No audio files.
import type { Sfx } from '../shared/protocol';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = localStorage.getItem('mc-muted') === '1';
let lastPlayed: Partial<Record<Sfx, number>> = {};

export function isMuted(): boolean {
  return muted;
}
export function toggleMute(): boolean {
  muted = !muted;
  localStorage.setItem('mc-muted', muted ? '1' : '0');
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

export function unlockAudio(): void {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
  if (!ctx || !master) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, freq: number, q = 1, delay = 0, slide?: number): void {
  if (!ctx || !master || !noiseBuf) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(freq, t);
  if (slide) f.frequency.exponentialRampToValueAtTime(slide, t + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.02);
}

/** Play a sound; `vol` scales with distance from the listener. */
export function play(s: Sfx, vol = 1): void {
  if (!ctx || muted || vol <= 0.02) return;
  const now = performance.now();
  if ((lastPlayed[s] ?? 0) > now - 40) return;
  lastPlayed[s] = now;
  const v = Math.min(1, vol);
  switch (s) {
    case 'dig':
      noise(0.08, 0.35 * v, 1800, 1);
      tone(220, 0.06, 'square', 0.05 * v, 140);
      break;
    case 'cascade':
      noise(0.18, 0.3 * v, 2400, 1, 0, 600);
      for (let k = 0; k < 4; k++) tone(520 + k * 140, 0.08, 'triangle', 0.08 * v, undefined, k * 0.035);
      break;
    case 'flag':
      tone(660, 0.07, 'square', 0.08 * v, 880);
      break;
    case 'unflag':
      tone(660, 0.07, 'square', 0.06 * v, 440);
      break;
    case 'boom':
      noise(0.7, 0.9 * v, 1200, 0.7, 0, 60);
      tone(110, 0.5, 'sine', 0.5 * v, 30);
      break;
    case 'hit':
      noise(0.06, 0.4 * v, 3000, 2);
      tone(300, 0.07, 'square', 0.1 * v, 120);
      break;
    case 'hurt':
      tone(240, 0.22, 'sawtooth', 0.22 * v, 80);
      noise(0.12, 0.3 * v, 1500);
      break;
    case 'coin':
      tone(988, 0.06, 'square', 0.07 * v);
      tone(1319, 0.14, 'square', 0.07 * v, undefined, 0.06);
      break;
    case 'pickup':
      for (let k = 0; k < 3; k++) tone(523 * Math.pow(1.26, k), 0.1, 'triangle', 0.12 * v, undefined, k * 0.06);
      break;
    case 'kill':
      tone(400, 0.18, 'square', 0.1 * v, 60);
      noise(0.15, 0.3 * v, 900);
      break;
    case 'ability':
      tone(330, 0.35, 'sine', 0.18 * v, 990);
      tone(495, 0.35, 'triangle', 0.08 * v, 1480);
      break;
    case 'heal':
      for (let k = 0; k < 4; k++) tone(660 * Math.pow(1.12, k), 0.18, 'sine', 0.1 * v, undefined, k * 0.07);
      break;
    case 'down':
      tone(440, 0.8, 'sawtooth', 0.18 * v, 55);
      break;
    case 'revive':
      for (let k = 0; k < 5; k++) tone(392 * Math.pow(1.19, k), 0.16, 'triangle', 0.12 * v, undefined, k * 0.07);
      break;
    case 'stairs':
      for (let k = 0; k < 3; k++) tone(784 / Math.pow(1.19, k), 0.2, 'triangle', 0.12 * v, undefined, k * 0.12);
      break;
    case 'roar':
      noise(1.1, 0.6 * v, 500, 4, 0, 120);
      tone(80, 1, 'sawtooth', 0.3 * v, 45);
      break;
    case 'shrine':
      tone(523, 0.5, 'sine', 0.12 * v);
      tone(784, 0.5, 'sine', 0.1 * v, undefined, 0.08);
      tone(1046, 0.6, 'sine', 0.08 * v, undefined, 0.16);
      break;
    case 'event':
      tone(196, 0.5, 'triangle', 0.2 * v);
      tone(147, 0.7, 'triangle', 0.2 * v, undefined, 0.2);
      break;
    case 'throw':
      noise(0.2, 0.2 * v, 3000, 1, 0, 600);
      break;
    case 'shoot':
      tone(900, 0.12, 'square', 0.06 * v, 300);
      break;
    case 'buy':
      tone(1046, 0.08, 'square', 0.08 * v);
      tone(1568, 0.16, 'square', 0.08 * v, undefined, 0.08);
      break;
    case 'error':
      tone(150, 0.12, 'square', 0.08 * v);
      break;
    case 'wake':
      tone(600, 0.12, 'square', 0.07 * v, 900);
      break;
  }
}

// ---------- ambient soundtrack: a per-act drone with sparse pentatonic plinks ----------
let ambient: { nodes: AudioScheduledSourceNode[]; gain: GainNode; timer: number } | null = null;
const ROOTS = [110, 98, 82.4];

export function startAmbient(act: number): void {
  stopAmbient();
  if (!ctx || !master) return;
  const c = ctx;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, c.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.05, c.currentTime + 3);
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  gain.connect(master);
  filter.connect(gain);
  const root = ROOTS[act] ?? 110;
  const nodes: AudioScheduledSourceNode[] = [];
  for (const [mul, det] of [[1, -6], [1, 5], [1.5, 0], [0.5, 2]] as const) {
    const o = c.createOscillator();
    o.type = mul === 0.5 ? 'sine' : 'sawtooth';
    o.frequency.value = root * mul;
    o.detune.value = det;
    const g = c.createGain();
    g.gain.value = mul === 0.5 ? 0.9 : 0.22;
    o.connect(g).connect(filter);
    o.start();
    nodes.push(o);
  }
  const lfo = c.createOscillator();
  const lfoGain = c.createGain();
  lfo.frequency.value = 0.07;
  lfoGain.gain.value = 180;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();
  nodes.push(lfo);
  const scale = [1, 1.125, 1.25, 1.5, 1.667, 2, 2.25, 2.5];
  const plink = () => {
    if (!ambient || muted) return;
    const f = root * 4 * scale[Math.floor(Math.random() * scale.length)];
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.03, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
    o.connect(g).connect(master!);
    o.start(t);
    o.stop(t + 2.6);
  };
  const timer = window.setInterval(() => Math.random() < 0.55 && plink(), 2200);
  ambient = { nodes, gain, timer };
}

export function ambientOn(): boolean {
  return !!ambient;
}

export function stopAmbient(): void {
  if (!ambient || !ctx) return;
  const a = ambient;
  ambient = null;
  clearInterval(a.timer);
  a.gain.gain.cancelScheduledValues(ctx.currentTime);
  a.gain.gain.setValueAtTime(Math.max(0.0001, a.gain.gain.value), ctx.currentTime);
  a.gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.2);
  setTimeout(() => a.nodes.forEach((n) => n.stop()), 1300);
}
