export type SoundName =
  | 'tap' | 'success' | 'sent' | 'received' | 'error' | 'commence' | 'unlock' | 'ping';

const MAX_MASTER = 0.22;
const DEFAULT_VOLUME = 0.65;
const MIN_GAP_MS = 80;
const KEY_MUTED = 'gm_sound_muted';
const KEY_VOLUME = 'gm_sound_volume';
const KEY_ENABLED = 'gm_sound';

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
const lastFiredAt: Record<string, number> = {};
let muted = false;
let volume = DEFAULT_VOLUME;
let listenersBound = false;

function loadPrefs(): void {
  try {
    if (localStorage.getItem(KEY_MUTED) === '1') muted = true;
    if (localStorage.getItem(KEY_ENABLED) === '0') muted = true;
    const v = parseFloat(localStorage.getItem(KEY_VOLUME) || '');
    if (!Number.isNaN(v) && v >= 0 && v <= 1) volume = v;
  } catch { /* ignore */ }
}
if (typeof window !== 'undefined') loadPrefs();

function ensureCtx(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext
    || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : MAX_MASTER * volume;
    masterGain.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  if (ctx && !listenersBound) {
    listenersBound = true;
    const unlock = () => {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
    };
    ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
      document.addEventListener(ev, unlock, { passive: true });
    });
  }
  return ctx;
}

function applyMasterGain(): void {
  if (!masterGain || !ctx) return;
  masterGain.gain.setTargetAtTime(muted ? 0 : MAX_MASTER * volume, ctx.currentTime, 0.02);
}

interface ToneOpts {
  freq: number; dur?: number; gain?: number; type?: OscillatorType;
  attack?: number; decay?: number; release?: number; delay?: number; slide?: number;
}

function tone(opts: ToneOpts): void {
  if (!ensureCtx() || !ctx || !masterGain || muted) return;
  const dur = opts.dur ?? 0.12;
  const gain = opts.gain ?? 0.5;
  const attack = opts.attack ?? 0.005;
  const decay = opts.decay ?? 0.04;
  const release = opts.release ?? (dur - attack - 0.01);
  const when = ctx.currentTime + (opts.delay || 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = opts.type || 'sine';
  osc.frequency.value = opts.freq;
  if (opts.slide) {
    osc.frequency.setValueAtTime(opts.freq, when);
    osc.frequency.linearRampToValueAtTime(opts.freq * opts.slide, when + dur);
  }
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(gain, when + attack);
  g.gain.linearRampToValueAtTime(gain * 0.7, when + attack + decay);
  g.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.02, attack + decay + release));
  osc.connect(g);
  g.connect(masterGain);
  osc.start(when);
  osc.stop(when + dur + 0.05);
}

const CUES: Record<SoundName, () => void> = {
  tap: () => tone({ freq: 784, dur: 0.07, gain: 0.32, type: 'triangle', attack: 0.002, decay: 0.02, release: 0.05 }),
  success: () => {
    tone({ freq: 494, dur: 0.10, gain: 0.45 });
    tone({ freq: 587, dur: 0.18, gain: 0.55, delay: 0.08 });
  },
  sent: () => tone({ freq: 587, dur: 0.08, gain: 0.4, attack: 0.002, decay: 0.02, release: 0.06 }),
  received: () => tone({ freq: 494, dur: 0.10, gain: 0.42, attack: 0.003, decay: 0.03, release: 0.07 }),
  ping: () => tone({ freq: 494, dur: 0.10, gain: 0.42, attack: 0.003, decay: 0.03, release: 0.07 }),
  error: () => {
    tone({ freq: 466, dur: 0.10, gain: 0.40 });
    tone({ freq: 392, dur: 0.18, gain: 0.45, delay: 0.07 });
  },
  commence: () => {
    tone({ freq: 392, dur: 0.18, gain: 0.42 });
    tone({ freq: 494, dur: 0.18, gain: 0.46, delay: 0.14 });
    tone({ freq: 587, dur: 0.42, gain: 0.50, delay: 0.30, attack: 0.01, decay: 0.06, release: 0.30, slide: 1.005 });
  },
  unlock: () => {
    tone({ freq: 392, dur: 0.09, gain: 0.4 });
    tone({ freq: 587, dur: 0.16, gain: 0.45, delay: 0.07 });
  },
};

const ALIAS: Record<string, SoundName | null> = {
  click: null, swoosh: null, pop: null, ok: 'success', bad: 'error',
};

export function playSound(name: SoundName | string): void {
  if (typeof window === 'undefined' || muted) return;
  let cue: SoundName | null | undefined = CUES[name as SoundName] ? (name as SoundName) : undefined;
  if (Object.prototype.hasOwnProperty.call(ALIAS, name)) cue = ALIAS[name];
  if (!cue) return;
  const now = Date.now();
  if (now - (lastFiredAt[cue] || 0) < MIN_GAP_MS) return;
  lastFiredAt[cue] = now;
  try { CUES[cue](); } catch { /* ignore */ }
}

export function getSoundEnabled(): boolean { return !muted; }
export const isSoundEnabled = getSoundEnabled;
export const soundEnabled = getSoundEnabled;

export function setSoundEnabled(enabled: boolean): void {
  muted = !enabled;
  try {
    localStorage.setItem(KEY_ENABLED, enabled ? '1' : '0');
    localStorage.setItem(KEY_MUTED, muted ? '1' : '0');
  } catch { /* ignore */ }
  applyMasterGain();
}

export function setMuted(on: boolean): void { setSoundEnabled(!on); }
export function isMuted(): boolean { return muted; }

export function setVolume(v: number): void {
  volume = Math.max(0, Math.min(1, Number(v) || 0));
  try { localStorage.setItem(KEY_VOLUME, String(volume)); } catch { /* ignore */ }
  applyMasterGain();
}
export function getVolume(): number { return volume; }
