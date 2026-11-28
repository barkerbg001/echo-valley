// The authoritative world: base terrain plus every global feature (volcano cones, settlement
// plateaus, graded roads, carved rivers, the railway's trackbed) and the player's overlay edits. `height(x, z)` is a pure
// function of the seed, the overlay and the coordinates — it never depends on which chunks have
// been generated, or in what order.
import { baseElevation, biomeOf, BIOME, GC, G } from './manifest.js';
import { W, dx, wrapX, toVec } from './chart.js';
import { fbm3 } from '../engine/planet.js';
import { hashString } from '../engine/rng.js';
import { attachRail, railGeometry, RAIL_HALF, RAIL_GRADE, PLATFORM, PLATFORM_FLAT } from './rail.js';

const smooth = (t) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};
export const ROAD_HALF = 4.5;
export const ROAD_GRADE = 34; // terrain is blended to the road profile within this distance
const cellKey = (x, z) => Math.floor((z + W / 2) / GC) * G + Math.floor(wrapX(x) / GC);

/** Nearest point on segment a→b (seam-aware). */
export function nearSeg(x, z, a, b) {
  const ax = dx(x, a.x);
  const az = a.z - z;
  const ex = dx(a.x, b.x);
  const ez = b.z - a.z;
  const l2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, -(ax * ex + az * ez) / l2));
  const px = ax + ex * t;
  const pz = az + ez * t;
  return { d: Math.hypot(px, pz), t, x: x + px, z: z + pz };
}

export class World {
  constructor(manifest, overlay = null) {
    this.m = manifest;
    this.seed = manifest.seed;
    this.h = manifest.hash;
    this.byId = Object.fromEntries(manifest.settlements.map((s) => [s.id, s]));
    this.setOverlay(overlay);
  }

  /** Overlay: { version, roads: [{ id, name, pts: [{x, z}] }] } — player edits anchored to world coordinates. */
  setOverlay(overlay) {
    this.overlay = overlay ?? { version: 1, roads: [] };
    this.index = new Map();
    this.plans = new Map();
    const bucket = (k) => {
      let b = this.index.get(k);
      if (!b) this.index.set(k, (b = { roads: [], rivers: [], sites: [], cones: [], rails: [] }));
      return b;
    };
    const cover = (x, z, pad, fn) => {
      const i0 = Math.floor((x - pad) / GC);
      const i1 = Math.floor((x + pad) / GC);
      const j0 = Math.max(0, Math.floor((z - pad + W / 2) / GC));
      const j1 = Math.min(G - 1, Math.floor((z + pad + W / 2) / GC));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(bucket(j * G + (((i % G) + G) % G)));
    };
    const lines = (list, key, pad) => {
      for (const f of list) for (let n = 1; n < f.pts.length; n++) {
        const a = f.pts[n - 1];
        const b = f.pts[n];
        const seg = { f, n, a, b };
        const seen = new Set();
        const L = Math.hypot(dx(a.x, b.x), b.z - a.z);
        const steps = Math.max(1, Math.ceil(L / (GC * 0.5)));
        for (let s = 0; s <= steps; s++) {
          cover(a.x + (dx(a.x, b.x) * s) / steps, a.z + ((b.z - a.z) * s) / steps, pad, (bk) => {
            if (!seen.has(bk)) {
              seen.add(bk);
              bk[key].push(seg);
            }
          });
        }
      }
    };
    for (const s of this.m.settlements) cover(s.x, s.z, s.radius + 240, (b) => b.sites.push(s));
    for (const v of this.m.volcanoes) cover(v.x, v.z, v.r + 10, (b) => b.cones.push(v));
    lines(this.m.rivers, 'rivers', 130);
    // overlay roads are profiled against the generated terrain (not each other), then indexed with the rest
    this.roads = [...this.m.roads, ...this.overlay.roads.map((r) => this.profileRoad(r))];
    this.roadById = Object.fromEntries(this.roads.map((r) => [r.id, r]));
    lines(this.roads, 'roads', ROAD_GRADE + 4);
    // the railway (rail.js): its segments share the buckets; bridge spans leave the ground alone
    this.rail = attachRail(this);
    if (this.rail) {
      const g = railGeometry(this.m.rail);
      lines([this.rail], 'rails', RAIL_GRADE + 4);
      for (const b of this.index.values()) for (const seg of b.rails) if (seg.flat === undefined) {
        seg.bridge = !!g.bridge[seg.n - 1];
        const s0 = g.cum[seg.n - 1];
        const s1 = g.cum[seg.n];
        // level ground under the whole platform, not just the track
        seg.flat = this.rail.stations.some((st) => s1 > st.s - PLATFORM / 2 - 6 && s0 < st.s + PLATFORM / 2 + 6) ? PLATFORM_FLAT : RAIL_HALF + 1.5;
      }
    }
    this.version = (this.version ?? 0) + 1;
  }

  /** Give an overlay road the same shape of data as a generated one: resampled, with a smoothed height profile. */
  profileRoad(r) {
    const pts = [];
    for (let n = 0; n < r.pts.length; n++) {
      const a = r.pts[n];
      if (n === 0) {
        pts.push({ x: wrapX(a.x), z: a.z });
        continue;
      }
      const p = r.pts[n - 1];
      const L = Math.hypot(dx(p.x, a.x), a.z - p.z);
      const steps = Math.max(1, Math.round(L / 48));
      for (let s = 1; s <= steps; s++) pts.push({ x: wrapX(p.x + (dx(p.x, a.x) * s) / steps), z: p.z + ((a.z - p.z) * s) / steps });
    }
    const ys = pts.map((q) => Math.max(1.8, this.heightNoRoads(q.x, q.z)));
    for (let pass = 0; pass < 2; pass++) for (let n = 1; n < ys.length - 1; n++) ys[n] = (ys[n - 1] + ys[n] * 2 + ys[n + 1]) / 4;
    let length = 0;
    pts.forEach((q, n) => {
      q.y = Math.round(ys[n] * 10) / 10;
      if (n) length += Math.hypot(dx(pts[n - 1].x, q.x), q.z - pts[n - 1].z);
    });
    return { id: r.id, name: r.name ?? 'New road', a: r.a ?? null, b: r.b ?? null, pts, length: Math.round(length), edited: true };
  }

  bucketAt(x, z) {
    return this.index.get(cellKey(x, z)) ?? null;
  }

  /** Terrain height without road grading or river carving (settlements and cones included). */
  heightNoRoads(x, z, info = null) {
    let e = baseElevation(this.h, x, z, info);
    const b = this.bucketAt(x, z);
    if (!b) return e;
    for (const v of b.cones) {
      const d = Math.hypot(dx(v.x, x), z - v.z);
      if (d >= v.r) continue;
      const rim = v.peak * Math.pow(1 - v.crater / v.r, 1.6);
      e += d >= v.crater ? v.peak * Math.pow(1 - d / v.r, 1.6) : rim - v.craterDepth * (1 - (d / v.crater) ** 2);
      if (info) info.cone = v;
    }
    for (const s of b.sites) {
      const d = Math.hypot(dx(s.x, x), z - s.z);
      const reach = s.radius + 220;
      if (d >= reach || e < -1.5) continue; // the sea stays the sea, so harbours keep their water
      const k = d <= s.radius ? 1 : 1 - smooth((d - s.radius) / 220);
      const wet = smooth((e + 1.5) / 3);
      e += (s.elev - e) * k * wet;
      if (info && d < s.radius + 30) info.site = s;
    }
    return e;
  }

  /** The one terrain function. Metres above sea level at any chart coordinate. */
  height(x, z, info = null) {
    let e = this.heightNoRail(x, z, info);
    const b = this.rail ? this.bucketAt(x, z) : null;
    if (!b || !b.rails.length) return e;
    let best = null;
    let bd = RAIL_GRADE;
    let bt = 0;
    for (const s of b.rails) {
      const p = nearSeg(x, z, s.a, s.b);
      if (p.d < bd) {
        best = s;
        bd = p.d;
        bt = p.t;
      }
    }
    if (!best) return e;
    if (info) {
      info.rail = best.f;
      info.railDist = bd;
      info.railBridge = best.bridge;
    }
    // the trackbed is the last word: graded to the rail profile after roads and rivers, so a river is
    // never cut through an embankment — except under a bridge, where nothing is touched at all
    if (!best.bridge) e += (best.a.y + (best.b.y - best.a.y) * bt - e) * (bd <= best.flat ? 1 : 1 - smooth((bd - best.flat) / (RAIL_GRADE - best.flat)));
    return e;
  }

  /** The terrain as it would be with no railway: roads graded, rivers carved. Settlement plans are laid out on this. */
  heightNoRail(x, z, info = null) {
    let e = this.heightNoRoads(x, z, info);
    const b = this.bucketAt(x, z);
    if (!b) return e;
    let onRoad = false; // a road keeps its deck over a river: that is the bridge
    if (b.roads.length) {
      let best = null;
      for (const s of b.roads) {
        const p = nearSeg(x, z, s.a, s.b);
        if (p.d < ROAD_GRADE && (!best || p.d < best.d)) best = { d: p.d, y: s.a.y + (s.b.y - s.a.y) * p.t, f: s.f };
      }
      if (best) {
        const k = best.d <= ROAD_HALF + 2 ? 1 : 1 - smooth((best.d - ROAD_HALF - 2) / (ROAD_GRADE - ROAD_HALF - 2));
        e += (best.y - 0.12 - e) * k;
        onRoad = best.d < ROAD_HALF + 1;
        if (info) {
          info.road = best.f;
          info.roadDist = best.d;
        }
      }
    }
    if (b.rivers.length) {
      let best = null;
      for (const s of b.rivers) {
        const p = nearSeg(x, z, s.a, s.b);
        if (!best || p.d < best.d) best = { d: p.d, y: s.a.y + (s.b.y - s.a.y) * p.t, w: s.f.width, f: s.f };
      }
      const reach = best.w * 4;
      if (best.d < reach && !onRoad) {
        const half = best.w / 2;
        if (best.d <= half) e = Math.min(e, best.y - 2.4 + (best.d / half) * 1.2);
        else e += (best.y + 0.5 - e) * (1 - smooth((best.d - half) / (reach - half)));
        if (info) {
          info.river = best.f;
          info.riverDist = best.d;
          info.riverLevel = best.y;
        }
      } else if (info && best.d < reach) {
        info.river = best.f; // a bridge: the road keeps its height over the water
        info.riverDist = best.d;
        info.riverLevel = best.y;
      }
    }
    return e;
  }

  /** Everything known about a point: height, biome, climate inputs, nearest features. */
  sample(x, z) {
    const info = {};
    const e = this.height(x, z, info);
    let biome = biomeOf(e, info.lat, info.moist);
    if (info.cone && e > info.cone.base + 30 && biome !== BIOME.ocean) biome = e > info.cone.base + 170 ? BIOME.volcanic : BIOME.rock;
    if (info.river && info.riverDist <= info.river.width / 2 && e < info.riverLevel) biome = BIOME.water;
    else if (info.site && biome !== BIOME.ocean && biome !== BIOME.beach && !info.site.remote) biome = Math.hypot(dx(info.site.x, x), z - info.site.z) < info.site.radius * 0.45 ? BIOME.urban : BIOME.farmland;
    // break up biome edges a little so forests and heaths don't follow contour lines exactly
    if (biome === BIOME.grass || biome === BIOME.forest) {
      const v = toVec(x, z);
      const n = fbm3(this.h + 61, (v.x * 62583) / 160, (v.y * 62583) / 160, (v.z * 62583) / 160, 2);
      if (biome === BIOME.grass && info.moist + n * 0.16 > 0.07) biome = BIOME.forest;
      else if (biome === BIOME.forest && info.moist + n * 0.16 < 0.07) biome = BIOME.grass;
    }
    return { x: wrapX(x), z, elevation: e, biome, lat: info.lat, moist: info.moist, road: info.road ?? null, rail: info.rail && info.railDist <= RAIL_HALF + 1.5 ? info.rail : null, river: info.river ?? null, site: info.site ?? null, cone: info.cone ?? null };
  }

  /** Nearest settlement to a point (optionally filtered). */
  nearestSettlement(x, z, filter = null) {
    let best = null;
    for (const s of this.m.settlements) {
      if (filter && !filter(s)) continue;
      const d = Math.hypot(dx(s.x, x), z - s.z);
      if (!best || d < best.d) best = { s, d };
    }
    return best;
  }

  /** Roads with any vertex within `r` of a point. */
  roadsNear(x, z, r) {
    return this.roads.filter((rd) => rd.pts.some((p, n) => n % 4 === 0 && Math.hypot(dx(p.x, x), z - p.z) < r + 200));
  }

  /** The shortest road joining two settlements directly (edits included), preferring `hint` on a tie. */
  bestRoad(a, b, hint = null) {
    let best = null;
    for (const r of this.roads) {
      if (!((r.a === a && r.b === b) || (r.a === b && r.b === a))) continue;
      if (!best || r.length < best.length - 1 || (r.id === hint && r.length <= best.length + 1)) best = r;
    }
    return best ?? this.roadById[hint] ?? null;
  }

  /** Deterministic 0…1 hash for a world cell, independent of load order. */
  hash(tag, a, b) {
    return hashString(`${this.seed}|${tag}|${a}|${b}`) / 4294967296;
  }
}
