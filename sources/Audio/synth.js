// Procedural stand-ins for clips that have no generated file: plain sample maths, no Web Audio,
// so the same code runs in the browser and in Node tests. Every clip is deterministic.
// synthClip(name) → { sampleRate, channels: Float32Array[], loop }.

const TAU = Math.PI * 2;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const white = (r) => r() * 2 - 1;
const lpCoef = (fc, sr) => 1 - Math.exp((-TAU * fc) / sr);

/** Chamberlin state-variable filter; returns [low, band, high] taps through `s`. */
function svf(s, x, fc, q, sr) {
  const f = 2 * Math.sin((Math.PI * Math.min(fc, sr / 6.5)) / sr);
  s.low += f * s.band;
  s.high = x - s.low - q * s.band;
  s.band += f * s.high;
  return s;
}

/** Make `gen(i, t)` loop without a click: the tail is cross-faded into the head. */
function looped(sr, dur, fade, gen) {
  const n = Math.round(sr * dur);
  const f = Math.round(sr * fade);
  const raw = new Float32Array(n + f);
  for (let i = 0; i < n + f; i++) raw[i] = gen(i, i / sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (i < f) {
      const k = i / f;
      // equal-power, so the level does not dip at the seam
      out[i] = raw[i] * Math.sin((k * Math.PI) / 2) + raw[n + i] * Math.cos((k * Math.PI) / 2);
    } else out[i] = raw[i];
  }
  return out;
}

function normalise(buf, peak) {
  let m = 0;
  for (let i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i]));
  if (m > 0) for (let i = 0; i < buf.length; i++) buf[i] *= peak / m;
  return buf;
}

function wind() {
  const sr = 22050;
  const r = rng(11);
  const s = { low: 0, band: 0, high: 0 };
  let gust = 0;
  return normalise(looped(sr, 12, 1.5, (i, t) => {
    gust += (white(r) - gust) * 0.00004 * 6;
    const fc = 380 + 190 * Math.sin((TAU * t) / 7.3) + 110 * Math.sin((TAU * t) / 3.1 + 1) + gust * 900;
    svf(s, white(r), Math.max(120, fc), 0.55, sr);
    return s.band * (0.7 + 0.3 * Math.sin((TAU * t) / 5.2 + 0.6));
  }), 0.55);
}

function surf() {
  const sr = 22050;
  const r = rng(23);
  let lp = 0;
  let hiss = 0;
  return normalise(looped(sr, 13, 1.2, (i, t) => {
    // a wave every 6.5 s: a rising rush, a break, a long hiss as it runs back
    const ph = (t / 6.5) % 1;
    const e = ph < 0.32 ? (ph / 0.32) ** 2.2 : Math.exp(-(ph - 0.32) * 4.4);
    const w = white(r);
    lp += lpCoef(350 + 4200 * e, sr) * (w - lp);
    hiss += lpCoef(6000, sr) * (w - hiss);
    return lp * (0.1 + 0.9 * e) + (w - hiss) * 0.05 * e;
  }), 0.6);
}

function rain() {
  const sr = 32000;
  const r = rng(37);
  let lo = 0;
  let top = 0;
  const drop = { low: 0, band: 0, high: 0 };
  return normalise(looped(sr, 6, 0.8, () => {
    const w = white(r);
    lo += lpCoef(1400, sr) * (w - lo);
    top += lpCoef(9000, sr) * (w - lo - top);
    // individual drops: sparse impulses ringing briefly around 3.5 kHz
    svf(drop, r() < 0.004 ? (r() * 2 - 1) * 3 : 0, 3500, 0.12, sr);
    return top * 0.5 + drop.band * 0.3;
  }), 0.5);
}

function forest() {
  const sr = 32000;
  const dur = 14;
  const r = rng(53);
  let pink = 0;
  let lp = 0;
  const out = looped(sr, dur, 1.5, (i, t) => {
    pink += 0.02 * (white(r) - pink);
    lp += lpCoef(2600, sr) * (pink * 6 - lp);
    return lp * 0.07 * (0.6 + 0.4 * Math.sin((TAU * t) / 4.7));
  });
  // birds: short phrases of swept whistles, kept clear of the seam
  for (let b = 0; b < 11; b++) {
    let at = 1.6 + r() * (dur - 3.4);
    const base = 2400 + r() * 2600;
    const notes = 2 + Math.floor(r() * 4);
    const amp = 0.1 + r() * 0.16;
    for (let k = 0; k < notes; k++) {
      const len = 0.05 + r() * 0.09;
      const f0 = base * (0.9 + r() * 0.3);
      const sweep = (r() - 0.4) * 1400;
      const n = Math.floor(len * sr);
      const start = Math.floor(at * sr);
      let phase = 0;
      for (let i = 0; i < n && start + i < out.length; i++) {
        const u = i / n;
        phase += (TAU * (f0 + sweep * u)) / sr;
        out[start + i] += Math.sin(phase) * Math.sin(Math.PI * u) ** 2 * amp;
      }
      at += len + 0.03 + r() * 0.07;
    }
  }
  return normalise(out, 0.5);
}

function town() {
  const sr = 22050;
  const dur = 12;
  const r = rng(71);
  const bands = [240, 520, 950].map((fc) => ({ fc, s: { low: 0, band: 0, high: 0 }, amp: 0, to: 0 }));
  const out = looped(sr, dur, 1.2, (i) => {
    let v = 0;
    const w = white(r);
    for (const b of bands) {
      // level wanders at about the rate of speech, so it reads as a far-off murmur rather than hiss
      if (i % 1470 === 0) b.to = r();
      b.amp += (b.to - b.amp) * 0.0012;
      svf(b.s, w, b.fc, 0.35, sr);
      v += b.s.band * b.amp;
    }
    return v;
  });
  // somebody walking by: a few soft footfalls
  for (const [t0, steps] of [[2.2, 5], [7.4, 6]]) for (let k = 0; k < steps; k++) {
    const start = Math.floor((t0 + k * 0.52) * sr);
    let lp = 0;
    for (let i = 0; i < sr * 0.06 && start + i < out.length; i++) {
      lp += lpCoef(180, sr) * (white(r) - lp);
      out[start + i] += lp * Math.exp(-i / (sr * 0.012)) * 1.6 * (1 - k / (steps * 1.4));
    }
  }
  return normalise(out, 0.5);
}

function car() {
  const sr = 22050;
  const r = rng(89);
  const f0 = 82;
  let brown = 0;
  let lp = 0;
  return normalise(looped(sr, 4, 0.5, (i, t) => {
    let e = 0;
    for (let h = 1; h <= 6; h++) e += Math.sin(TAU * f0 * h * t + h * 0.7) / (h * (h === 2 ? 0.7 : 1));
    e *= 0.85 + 0.15 * Math.sin(TAU * 13 * t);
    brown = (brown + 0.02 * white(r)) / 1.02;
    lp += lpCoef(700, sr) * (brown * 20 - lp);
    return e * 0.2 + lp * 0.55;
  }), 0.5);
}

function descend() {
  const sr = 22050;
  const dur = 2.5;
  const r = rng(101);
  const s = { low: 0, band: 0, high: 0 };
  const out = new Float32Array(Math.round(sr * dur));
  for (let i = 0; i < out.length; i++) {
    const u = i / out.length;
    svf(s, white(r), 2600 * (0.09 ** u), 0.4, sr);
    out[i] = s.band * Math.sin(Math.PI * Math.min(1, u * 1.15) ** 0.7) ** 2;
  }
  return normalise(out, 0.6);
}

function thunder() {
  const sr = 22050;
  const dur = 5.5;
  const r = rng(131);
  let brown = 0;
  let lp = 0;
  const out = new Float32Array(Math.round(sr * dur));
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    brown = (brown + 0.02 * white(r)) / 1.02;
    lp += lpCoef(190, sr) * (brown * 30 - lp);
    let e = 0;
    for (const [at, a, tau] of [[0, 1, 1.1], [0.55, 0.7, 1.4], [1.5, 0.5, 1.6]]) if (t >= at) e += a * Math.exp(-(t - at) / tau) * Math.min(1, (t - at) / 0.03);
    out[i] = Math.tanh(lp * e * 0.45) * Math.min(1, (dur - t) / 0.6);
  }
  return normalise(out, 0.8);
}

/** Going into deep water: a burst of spray falling away, then a few droplets. */
function splash() {
  const sr = 22050;
  const dur = 1;
  const r = rng(171);
  const s = { low: 0, band: 0, high: 0 };
  const out = new Float32Array(Math.round(sr * dur));
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    svf(s, white(r), 3200 * Math.exp(-t * 3) + 500, 0.7, sr);
    out[i] = s.band * Math.min(1, t / 0.008) * Math.exp(-t / 0.22);
  }
  // droplets: little falling blips in the tail
  for (const [at, f] of [[0.28, 1900], [0.41, 1500], [0.52, 2300], [0.66, 1700]]) {
    const start = Math.round(at * sr);
    for (let i = 0; i < sr * 0.06 && start + i < out.length; i++) {
      const t = i / sr;
      out[start + i] += 0.35 * Math.sin(TAU * f * (1 + t * 6) * t) * Math.exp(-t / 0.015);
    }
  }
  return normalise(out, 0.7);
}

/** A throw: air rushing past, rising. */
function whoosh() {
  const sr = 22050;
  const dur = 0.38;
  const r = rng(181);
  const s = { low: 0, band: 0, high: 0 };
  const out = new Float32Array(Math.round(sr * dur));
  for (let i = 0; i < out.length; i++) {
    const u = i / out.length;
    svf(s, white(r), 700 + 2200 * u, 0.5, sr);
    out[i] = s.band * Math.sin(Math.PI * u) ** 1.5;
  }
  return normalise(out, 0.55);
}

/** Building: a hollow wooden knock (twice, as if tapped into place). */
function knock() {
  const sr = 22050;
  const dur = 0.42;
  const r = rng(191);
  const out = new Float32Array(Math.round(sr * dur));
  for (const [at, pitch] of [[0, 1], [0.15, 1.18]]) {
    const start = Math.round(at * sr);
    for (let i = 0; start + i < out.length; i++) {
      const t = i / sr;
      const body = Math.sin(TAU * 190 * pitch * t) * Math.exp(-t / 0.06) + 0.6 * Math.sin(TAU * 470 * pitch * t) * Math.exp(-t / 0.03);
      const click = white(r) * Math.exp(-t / 0.004) * 0.5;
      out[start + i] += body + click;
    }
  }
  return normalise(out, 0.75);
}

/** Diving under: a few bubbles rising. */
function bubble() {
  const sr = 22050;
  const dur = 0.7;
  const out = new Float32Array(Math.round(sr * dur));
  for (const [at, f] of [[0, 380], [0.17, 520], [0.31, 450], [0.46, 640]]) {
    const start = Math.round(at * sr);
    let phase = 0;
    for (let i = 0; i < sr * 0.09 && start + i < out.length; i++) {
      const t = i / sr;
      phase += TAU * f * (1 + t * 14) / sr;
      out[start + i] += Math.sin(phase) * Math.min(1, t / 0.004) * Math.exp(-t / 0.03);
    }
  }
  return normalise(out, 0.55);
}

/** Something small dropping into water: a pitch falling away. */
function plop() {
  const sr = 22050;
  const dur = 0.32;
  const out = new Float32Array(Math.round(sr * dur));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    phase += TAU * (260 + 900 * Math.exp(-t / 0.03)) / sr;
    out[i] = Math.sin(phase) * Math.min(1, t / 0.003) * Math.exp(-t / 0.08);
  }
  return normalise(out, 0.6);
}

/** A duck's quack: a short, nasal "wak", a buzzy note through a narrow band, falling a little. */
function quack() {
  const sr = 22050;
  const dur = 0.28;
  const s = { low: 0, band: 0, high: 0 };
  const out = new Float32Array(Math.round(sr * dur));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const pitch = 420 - 120 * (t / dur);
    phase += pitch / sr;
    const saw = (phase % 1) * 2 - 1;
    svf(s, saw, 1250 - 300 * (t / dur), 0.18, sr);
    const env = Math.min(1, t / 0.012) * (t < 0.16 ? 1 : Math.exp(-(t - 0.16) / 0.03));
    out[i] = (s.band * 0.8 + saw * 0.1) * env;
  }
  return normalise(out, 0.55);
}

/** A duckling's peep: two thin, high "pee-ip"s, each sliding up and then down. */
function peep() {
  const sr = 22050;
  const dur = 0.24;
  const out = new Float32Array(Math.round(sr * dur));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const at = t < 0.12 ? t : t - 0.12; // the second peep starts at 0.12 s
    const u = at / 0.1;
    const pitch = 2900 + 900 * Math.sin(Math.PI * Math.min(1, u * 1.6)) - 700 * Math.min(1, u) + (t < 0.12 ? 0 : 200);
    phase += TAU * pitch / sr;
    const env = u > 1 ? 0 : Math.min(1, at / 0.008) * (u < 0.7 ? 1 : Math.exp(-(at - 0.07) / 0.012));
    out[i] = (Math.sin(phase) + Math.sin(phase * 2) * 0.15) * env * (t < 0.12 ? 1 : 0.85);
  }
  return normalise(out, 0.4);
}

/** A cow's moo: a low buzzy note that swells and opens from "mm" to "oo", rising then sagging. */
function moo() {
  const sr = 22050;
  const dur = 1.15;
  const s = { low: 0, band: 0, high: 0 };
  const out = new Float32Array(Math.round(sr * dur));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const u = t / dur;
    const pitch = 105 + 40 * Math.sin(Math.PI * Math.min(1, u * 1.4)) - 15 * u + Math.sin(t * 34) * 2;
    phase += pitch / sr;
    const saw = (phase % 1) * 2 - 1;
    svf(s, saw, 280 + 520 * Math.sin(Math.PI * Math.min(1, u * 1.2)), 0.3, sr);
    const env = Math.min(1, t / 0.12) * (u < 0.75 ? 1 : Math.exp(-(u - 0.75) / 0.08));
    out[i] = (s.low * 0.7 + s.band * 0.5) * env;
  }
  return normalise(out, 0.6);
}

const NOTE = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note number → Hz

/** Background music: sixteen bars of slow pads with a sparse plucked melody; everything wraps round the end, so it loops. */
function music() {
  const sr = 22050;
  const beat = 60 / 70;
  const bar = beat * 4;
  const bars = 16;
  const n = Math.round(sr * bar * bars);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const r = rng(151);
  //             C            G/B          Am           F            C            Em           F            G
  const chords = [[48, 55, 64, 67], [47, 55, 62, 67], [45, 52, 60, 64], [41, 53, 60, 65], [48, 55, 64, 67], [52, 59, 64, 67], [41, 53, 60, 65], [43, 55, 62, 67]];
  // pads: each chord swells in, holds, and lets go under the next
  for (let b = 0; b < bars; b++) {
    const start = Math.round(b * bar * sr);
    const len = Math.round((bar + 1.6) * sr);
    for (const note of chords[b % chords.length]) {
      const f = NOTE(note);
      const amp = 0.05 * (note < 50 ? 1.25 : 1);
      const wa = (TAU * f * 0.9985) / sr;
      const wb = (TAU * f * 1.0015) / sr;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.min(1, t / 1.1) ** 2 * Math.min(1, (len - i) / (1.6 * sr)) ** 2;
        const a = Math.sin(wa * i) + 0.28 * Math.sin(wa * 2 * i);
        const c = Math.sin(wb * i + 1) + 0.28 * Math.sin(wb * 2 * i + 2);
        const k = (start + i) % n;
        L[k] += (a + c * 0.5) * env * amp;
        R[k] += (c + a * 0.5) * env * amp;
      }
    }
  }
  // melody: pentatonic notes that belong to the bar's chord, struck softly and left to ring
  const penta = [60, 62, 64, 67, 69, 72, 74, 76];
  const pluck = (at, note, amp, pan) => {
    const f = NOTE(note);
    const len = Math.round(3.2 * sr);
    const start = Math.round(at * sr);
    const w = (TAU * f) / sr;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.006) * Math.exp(-t / 0.9);
      const v = (Math.sin(w * i) + 0.45 * Math.sin(w * 2 * i) * Math.exp(-t / 0.4) + 0.18 * Math.sin(w * 3 * i) * Math.exp(-t / 0.2)) * env * amp;
      const k = (start + i) % n;
      L[k] += v * (1 - pan);
      R[k] += v * pan;
    }
  };
  for (let b = 0; b < bars; b++) {
    const tones = chords[b % chords.length].map((c) => c % 12);
    const fit = penta.filter((p) => tones.includes(p % 12));
    const pool = fit.length ? fit : penta;
    const hits = b % 4 === 3 ? [0, 1.5, 2.5, 3] : b % 2 ? [0.5, 2] : [0, 2.5];
    for (const h of hits) {
      if (r() < 0.2) continue; // leave some air
      pluck(b * bar + h * beat, pool[Math.floor(r() * pool.length)], 0.1 + r() * 0.05, 0.3 + r() * 0.4);
    }
  }
  // a dotted echo that reads round the end of the loop, so repeats carry across the seam
  const d = Math.round(beat * 0.75 * sr);
  for (const ch of [L, R]) for (let i = 0; i < n; i++) ch[i] += ch[(i - d + n) % n] * 0.3;
  let m = 0;
  for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < n; i++) {
    L[i] *= 0.7 / m;
    R[i] *= 0.7 / m;
  }
  return { sampleRate: sr, channels: [L, R], loop: true };
}

/** The festival by the fire: a bright, quick loop of eight bars with bass, a fiddle-ish melody, stabs and a shaker. */
function festival() {
  const sr = 22050;
  const beat = 60 / 116;
  const bar = beat * 4;
  const bars = 8;
  const n = Math.round(sr * bar * bars);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const r = rng(907);
  //               G             D             Em            C
  const chords = [[43, 59, 62, 67], [50, 57, 62, 66], [40, 59, 64, 67], [48, 60, 64, 67]];
  const add = (at, len, pan, fn) => {
    const start = Math.round(at * sr);
    for (let i = 0; i < len; i++) {
      const v = fn(i, i / sr);
      const k = (start + i) % n;
      L[k] += v * (1 - pan);
      R[k] += v * pan;
    }
  };
  const tone = (at, note, dur, amp, pan, bright = 0.4, decay = 0.25) => {
    const w = (TAU * NOTE(note)) / sr;
    add(at, Math.round((dur + 0.4) * sr), pan, (i, t) => {
      const env = Math.min(1, t / 0.004) * Math.exp(-t / decay) * Math.min(1, Math.max(0, (dur + 0.4 - t) / 0.05));
      return (Math.sin(w * i) + bright * Math.sin(w * 2 * i) + bright * 0.4 * Math.sin(w * 3 * i)) * env * amp;
    });
  };
  for (let b = 0; b < bars; b++) {
    const chord = chords[b % chords.length];
    const t0 = b * bar;
    // bass: root on 1 and 3, fifth on the and of 4
    tone(t0, chord[0], beat, 0.32, 0.5, 0.2, 0.3);
    tone(t0 + beat * 2, chord[0], beat, 0.28, 0.5, 0.2, 0.3);
    tone(t0 + beat * 3.5, chord[0] + 7, beat * 0.5, 0.2, 0.5, 0.2, 0.2);
    // a soft thump with the bass
    for (const h of [0, 2]) add(t0 + beat * h, Math.round(0.18 * sr), 0.5, (i, t) => Math.sin(TAU * (60 + 90 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.06) * 0.45);
    // stabs on the off-beats
    for (const h of [0.5, 1.5, 2.5, 3.5]) for (const note of chord.slice(1)) tone(t0 + beat * h, note, beat * 0.3, 0.05, 0.35 + r() * 0.3, 0.5, 0.08);
    // a shaker on every eighth, louder on the off-beats
    for (let e = 0; e < 8; e++) {
      const amp = e % 2 ? 0.09 : 0.05;
      let prev = 0;
      add(t0 + e * beat * 0.5, Math.round(0.07 * sr), 0.6, (i, t) => {
        const x = white(r);
        const v = x - prev; // a crude high-pass: a hiss, not a rumble
        prev = x;
        return v * Math.exp(-t / 0.018) * amp;
      });
    }
    // melody: eighth notes walking the major pentatonic, landing on a chord tone each beat
    const scale = [67, 69, 71, 74, 76, 79, 81];
    let at = scale.indexOf(chord[3]) >= 0 ? scale.indexOf(chord[3]) : 2;
    for (let e = 0; e < 8; e++) {
      if (b % 4 === 3 && e >= 6) break; // breathe at the end of each phrase
      if (e % 2 === 0) {
        const fits = scale.map((note, k) => [note, k]).filter(([note]) => chord.some((c) => c % 12 === note % 12));
        const [, k] = fits[Math.floor(r() * fits.length)];
        at = k;
      } else at = Math.max(0, Math.min(scale.length - 1, at + (r() < 0.5 ? -1 : 1)));
      const long = e === 7 || (b % 4 === 3 && e === 5);
      tone(t0 + e * beat * 0.5, scale[at], beat * (long ? 1 : 0.45), 0.11, 0.4 + r() * 0.2, 0.6, long ? 0.4 : 0.18);
    }
  }
  let m = 0;
  for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < n; i++) {
    L[i] *= 0.8 / m;
    R[i] *= 0.8 / m;
  }
  return { sampleRate: sr, channels: [L, R], loop: true };
}

const MONO = {
  wind: [wind, 22050, true], surf: [surf, 22050, true], rain: [rain, 32000, true], forest: [forest, 32000, true], town: [town, 22050, true], car: [car, 22050, true],
  descend: [descend, 22050, false], thunder: [thunder, 22050, false],
  splash: [splash, 22050, false], whoosh: [whoosh, 22050, false], knock: [knock, 22050, false], bubble: [bubble, 22050, false], plop: [plop, 22050, false], quack: [quack, 22050, false], peep: [peep, 22050, false], moo: [moo, 22050, false],
};

export const SYNTH_CLIPS = [...Object.keys(MONO), 'music', 'festival'];

export function synthClip(name) {
  if (name === 'music') return music();
  if (name === 'festival') return festival();
  const def = MONO[name];
  if (!def) return null;
  return { sampleRate: def[1], channels: [def[0]()], loop: def[2] };
}
