// Regional weather: moving cloud cells generated per day from the seed, plus cells the
// player forces from the sandbox. Weather at a point is a pure function of (cells, x, z, t).
import { subRng, hashString } from './rng.js';
import { DAY } from './constants.js';

export const WEATHER_STATES = ['clear', 'overcast', 'rain', 'storm'];
const THRESH = [0.2, 0.46, 0.72];

export function classify(v) {
  if (v >= THRESH[2]) return 'storm';
  if (v >= THRESH[1]) return 'rain';
  if (v >= THRESH[0]) return 'overcast';
  return 'clear';
}

export function windOf(seed) {
  const a = (hashString(`${seed}|wind`) / 4294967296) * Math.PI * 2;
  return { x: Math.cos(a), z: Math.sin(a), angle: a };
}

const RAMP = 1800;

function cellPos(c, t) {
  const dt = t - c.t0;
  return { x: c.x0 + c.vx * dt, z: c.z0 + c.vz * dt };
}

export function cellIntensity(c, x, z, t) {
  if (t < c.t0 || t > c.t1) return 0;
  const p = cellPos(c, t);
  const d = Math.hypot(x - p.x, z - p.z) / c.r;
  if (d >= 1) return 0;
  const f = 1 - d * d;
  const env = Math.min(1, (t - c.t0) / RAMP, (c.t1 - t) / RAMP);
  return c.peak * f * f * (2 - f) * Math.max(0, env) * 1.0;
}

/** Deterministic cloud cells for one day. */
export function dayCells(seed, day) {
  const rng = subRng(seed, 'weather', day);
  const wind = windOf(seed);
  const n = rng.weighted([0, 1, 2, 3], (k) => [2, 4, 3, 1][k]);
  const cells = [];
  for (let k = 0; k < n; k++) {
    const kind = rng.weighted(['overcast', 'rain', 'storm'], (s) => ({ overcast: 5, rain: 4, storm: 1.2 }[s]));
    const peak = { overcast: 0.4, rain: 0.68, storm: 0.95 }[kind];
    const speed = rng.float(0.25, 0.45);
    const lateral = rng.float(-550, 550);
    const start = { x: -wind.x * 1100 - wind.z * lateral, z: -wind.z * 1100 + wind.x * lateral };
    const t0 = day * DAY + rng.int(0, 20 * 3600);
    cells.push({
      id: `w${day}-${k}`, kind, peak, r: rng.float(230, 380),
      x0: start.x, z0: start.z, vx: wind.x * speed, vz: wind.z * speed,
      t0, t1: t0 + Math.round(2300 / speed),
    });
  }
  return cells;
}

export class WeatherSystem {
  constructor(seed, state = {}) {
    state ??= {};
    this.seed = seed;
    this.forced = state.forced ?? [];
    this.suppressUntil = state.suppressUntil ?? -1;
    this.cache = new Map();
  }

  serialize() {
    return { forced: this.forced.slice(), suppressUntil: this.suppressUntil };
  }

  cellsAt(t) {
    if (this._memoT === t && this._memoV === this.forced.length) return this._memo;
    this._memo = this.computeCells(t);
    this._memoT = t;
    this._memoV = this.forced.length;
    return this._memo;
  }

  computeCells(t) {
    const d = Math.floor(t / DAY);
    const out = [];
    if (t >= this.suppressUntil) {
      for (const day of [d - 1, d]) {
        if (day < 0) continue;
        let c = this.cache.get(day);
        if (!c) {
          c = dayCells(this.seed, day);
          this.cache.set(day, c);
          if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value);
        }
        out.push(...c);
      }
    }
    for (const c of this.forced) if (t <= c.t1) out.push(c);
    return out.filter((c) => t >= c.t0 && t <= c.t1);
  }

  valueAt(x, z, t) {
    let v = 0;
    const cells = this.cellsAt(t);
    if (!cells.length) return 0;
    for (const c of cells) v = Math.max(v, cellIntensity(c, x, z, t));
    return v;
  }

  at(x, z, t) {
    const value = this.valueAt(x, z, t);
    return { value, state: classify(value) };
  }

  /** Visible cloud cells with current positions for rendering and the map. */
  activeCells(t) {
    return this.cellsAt(t).map((c) => {
      const p = cellPos(c, t);
      const env = Math.min(1, (t - c.t0) / RAMP, (c.t1 - t) / RAMP);
      return { id: c.id, kind: c.kind, x: p.x, z: p.z, r: c.r, strength: c.peak * Math.max(0, env), forced: !!c.forced };
    });
  }

  /** Sandbox: a storm cell that reaches `target` within minutes and lingers about an hour. */
  forceStorm(target, t, label = 'Storm') {
    const wind = windOf(this.seed);
    const speed = 0.12;
    const lead = 150;
    const back = lead + speed * RAMP; // the cell is `lead` upwind of the target at time t
    const c = {
      id: `storm-${t}`, kind: 'storm', peak: 1, r: 320, forced: true, label,
      x0: target.x - wind.x * back, z0: target.z - wind.z * back, vx: wind.x * speed, vz: wind.z * speed,
      t0: t - RAMP, t1: t + Math.round((lead + 700) / speed),
    };
    this.forced.push(c);
    this._memoT = null;
    return c;
  }

  clear(t, hours = 6) {
    this.forced = [];
    this._memoT = null;
    this.suppressUntil = t + hours * 3600;
  }
}

export function weatherSpeedFactor(state) {
  return { clear: 1, overcast: 1, rain: 0.72, storm: 0.5 }[state] ?? 1;
}
