// Sound: looping ambience beds mixed by where you are, one-shot effects, and background music.
// Clips in public/audio were generated with ElevenLabs (sound effects v3, music v2.5); a clip with no
// file there is synthesised in the browser instead (synth.js), so every sound always exists.
// Nothing plays until the first click, tap or key press — browsers require that — and everything
// here is optional: with no Web Audio, or a clip that fails to load, the app carries on silently.
import { LOOPS, SHOTS } from './mix.js';
import { synthClip } from './synth.js';

const BASE = `${import.meta.env?.BASE_URL ?? '/'}audio/`;
const state = {
  ctx: null, master: null, sfx: null, musicGain: null, musicEl: null, loops: {}, shots: {}, target: {}, loading: null,
  settings: { sound: true, music: true, volume: 0.7 }, unlocked: false, lastShot: {}, played: [], synth: [], musicLoop: null,
};

function ensure() {
  if (state.ctx || typeof window === 'undefined') return state.ctx;
  const AC = window.AudioContext ?? window.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC();
    state.ctx = ctx;
    state.master = ctx.createGain();
    // a gentle limiter last of all: several cues landing at once never clip
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    state.master.connect(limiter);
    limiter.connect(ctx.destination);
    state.limiter = limiter;
    state.sfx = ctx.createGain();
    state.sfx.connect(state.master);
    state.musicGain = ctx.createGain();
    state.musicGain.gain.value = 0;
    state.musicGain.connect(state.master);
    apply();
  } catch {
    state.ctx = null;
  }
  return state.ctx;
}

function apply() {
  const { ctx, settings } = state;
  if (!ctx) return;
  const t = ctx.currentTime;
  state.master.gain.setTargetAtTime(Math.max(0, Math.min(1, settings.volume)), t, 0.08);
  state.sfx.gain.setTargetAtTime(settings.sound ? settings.soundVolume ?? 1 : 0, t, 0.15);
  state.musicGain.gain.setTargetAtTime(settings.music && state.musicOn ? 0.32 * (settings.musicVolume ?? 1) : 0, t, 0.9);
  if (state.musicEl) {
    if (settings.music && state.musicOn && state.unlocked) state.musicEl.play().catch(() => {});
    else if (!settings.music || !state.musicOn) setTimeout(() => !(state.settings.music && state.musicOn) && state.musicEl?.pause(), 2500);
  }
}

async function load(name) {
  const res = await fetch(`${BASE}${name}.mp3`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return state.ctx.decodeAudioData(await res.arrayBuffer());
}

async function available() {
  // manifest.json lists the clips that exist, so a clip that has not been generated yet is skipped, not requested
  try {
    const res = await fetch(`${BASE}manifest.json`);
    const list = res.ok ? (await res.json()).clips : [];
    return new Set(Array.isArray(list) ? list : []);
  } catch {
    return new Set();
  }
}

function start() {
  if (state.loading || !state.ctx) return state.loading;
  state.loading = available().then((have) => {
    state.have = [...have];
    return begin(have);
  });
  return state.loading;
}

/** A clip as an AudioBuffer: the generated file when there is one, otherwise synthesised here. */
async function clip(name, have) {
  if (have.has(name)) {
    try {
      return await load(name);
    } catch {
      /* fall through to the synthesised version */
    }
  }
  await new Promise((r) => setTimeout(r, 0)); // one clip per task, so synthesis never holds up a frame for long
  const c = synthClip(name);
  if (!c) return null;
  const buf = state.ctx.createBuffer(c.channels.length, c.channels[0].length, c.sampleRate);
  c.channels.forEach((ch, k) => buf.copyToChannel(ch, k));
  state.synth.push(name);
  return buf;
}

function startLoop(name, buf, bus, level) {
  const { ctx } = state;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(bus);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(gain);
  src.start(0, name === 'music' ? 0 : Math.random() * buf.duration); // beds never start in step with each other
  gain.gain.setTargetAtTime(level, ctx.currentTime, 0.6);
  return { gain, src };
}

async function begin(have) {
  const { ctx } = state;
  state.synth = [];
  // effects first (they are wanted soonest), then the beds, then the music
  for (const name of SHOTS) {
    const buf = await clip(name, have);
    if (buf) state.shots[name] = buf;
  }
  for (const name of LOOPS) {
    const buf = await clip(name, have);
    if (buf) state.loops[name] = startLoop(name, buf, state.sfx, state.target[name] ?? 0);
  }
  if (have.has('music')) {
    try {
      const el = new Audio(`${BASE}music.mp3`);
      el.loop = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      ctx.createMediaElementSource(el).connect(state.musicGain);
      state.musicEl = el;
    } catch {
      state.musicEl = null;
    }
  } else {
    const buf = await clip('music', have);
    if (buf) state.musicLoop = startLoop('music', buf, state.musicGain, 1);
  }
  apply();
}

export const audio = {
  /** Call from a click, tap or key press. Safe to call every time. */
  unlock() {
    const ctx = ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    state.unlocked = true;
    start();
    apply();
  },
  configure({ sound = true, music = true, volume = 0.7, musicVolume = 1, soundVolume = 1 } = {}) {
    const level = (n) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1);
    state.settings = { sound: !!sound, music: !!music, volume: Number.isFinite(volume) ? volume : 0.7, musicVolume: level(musicVolume), soundVolume: level(soundVolume) };
    apply();
  },
  /** Loop volumes from ambientMix(); eased, never stepped. */
  setMix(mix) {
    state.target = { ...mix };
    if (!state.ctx) return;
    for (const name of LOOPS) state.loops[name]?.gain.gain.setTargetAtTime(mix[name] ?? 0, state.ctx.currentTime, 0.7);
  },
  music(on) {
    state.musicOn = !!on;
    apply();
  },
  /** A one-shot effect. `gap` is the shortest time, in seconds, before the same effect may sound again. */
  play(name, { volume = 1, gap = 0.05, rate = 1 } = {}) {
    state.played.push(name);
    if (state.played.length > 40) state.played.shift();
    const { ctx } = state;
    const buf = state.shots[name];
    if (!ctx || !buf || !state.unlocked || !state.settings.sound) return;
    if (ctx.currentTime - (state.lastShot[name] ?? -9) < gap) return;
    state.lastShot[name] = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(state.sfx);
    src.start();
  },
  /** For tests and the debug hook. */
  debug: () => ({
    available: !!state.ctx, limiter: !!state.limiter, unlocked: state.unlocked, running: state.ctx?.state === 'running', settings: { ...state.settings }, target: { ...state.target },
    have: state.have ?? null, synth: [...state.synth], music: state.musicEl ? 'file' : state.musicLoop ? 'synth' : null, loops: Object.keys(state.loops), shots: Object.keys(state.shots), musicOn: !!state.musicOn, musicPlaying: (!!state.musicEl && !state.musicEl.paused) || (!!state.musicLoop && state.ctx?.state === 'running' && state.settings.music && !!state.musicOn), played: [...state.played],
  }),
  ready: () => state.loading ?? Promise.resolve(),
};

if (typeof window !== 'undefined') {
  const first = () => audio.unlock();
  for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, first, { passive: true });
  // a soft click for every button press in the app
  window.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('button, .choice, [role=button]')) audio.play('click', { volume: 0.5, gap: 0.04 });
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!state.ctx) return;
    if (document.hidden) state.ctx.suspend().catch(() => {});
    else if (state.unlocked) state.ctx.resume().catch(() => {});
  });
  window.__audio = audio;
}
