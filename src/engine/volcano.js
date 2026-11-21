// Volcano activity: seeded episodes (quiet → restless → active → quiet) plus sandbox-forced ones.
import { subRng } from './rng.js';
import { DAY } from './constants.js';

export function dayEpisode(seed, day) {
  const rng = subRng(seed, 'volcano', day);
  if (!rng.chance(0.2)) return null;
  const start = day * DAY + rng.int(2 * 3600, 18 * 3600);
  const restless = rng.int(90, 240) * 60;
  const active = rng.chance(0.55) ? rng.int(60, 150) * 60 : 0;
  return { id: `v${day}`, start, restless, active, forced: false };
}

export class VolcanoSystem {
  constructor(seed, state = {}, { dormant = false } = {}) {
    this.seed = seed;
    this.dormant = dormant; // dormant peaks only erupt when forced
    state ??= {};
    this.forced = state.forced ?? [];
    this.last = state.last ?? 'quiet';
  }

  serialize() {
    return { forced: this.forced.slice(), last: this.last };
  }

  episodes(t) {
    const d = Math.floor(t / DAY);
    const out = [];
    this.cache ??= new Map();
    for (const day of this.dormant ? [] : [d - 1, d]) {
      if (day < 0) continue;
      if (!this.cache.has(day)) {
        this.cache.set(day, dayEpisode(this.seed, day));
        if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
      }
      const e = this.cache.get(day);
      if (e) out.push(e);
    }
    return [...out, ...this.forced];
  }

  statusAt(t) {
    let best = { status: 'quiet', episode: null, until: null };
    const rank = { quiet: 0, restless: 1, active: 2 };
    for (const e of this.episodes(t)) {
      const restEnd = e.start + e.restless;
      const actEnd = restEnd + e.active;
      let s = null;
      let until = null;
      if (t >= e.start && t < restEnd) [s, until] = ['restless', restEnd];
      else if (e.active && t >= restEnd && t < actEnd) [s, until] = ['active', actEnd];
      if (s && rank[s] > rank[best.status]) best = { status: s, episode: e, until };
    }
    return best;
  }

  /** Sandbox: restless for a few minutes, then an active eruption. */
  forceEruption(t, { restlessMin = 8, activeMin = 120 } = {}) {
    const e = { id: `forced-${t}`, start: t, restless: restlessMin * 60, active: activeMin * 60, forced: true };
    this.forced.push(e);
    return e;
  }

  calm(t) {
    // end any forced episode now
    for (const e of this.forced) {
      if (e.start + e.restless + e.active > t) {
        e.restless = Math.max(0, Math.min(e.restless, t - e.start));
        e.active = Math.max(0, t - e.start - e.restless);
      }
    }
  }
}
