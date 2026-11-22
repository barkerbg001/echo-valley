// The passenger railway: one line per world, its stations, and the train that works it.
// No rendering here. Everything is a pure function of (seed, overlay, world clock); nothing
// depends on which chunks are loaded.
//
// ============================== DATA SHAPES (for renderer / UI authors) ==========================
//
// Conventions
//   x, z      chart metres (x wraps: use chart.js dx / wrapX); y = metres above sea level.
//   heading   yaw = Math.atan2(dx, dz), exactly like every agent in sim.js. Forward is
//             (sin h, cos h) in (x, z); the lateral unit used for `side` is (cos h, −sin h).
//   s         metres along the centreline from the buffer stop at station 0.
//   y on rail the FORMATION level (top of the graded trackbed). Off bridges World.height(x, z) on
//             the centreline equals it; on a bridge the terrain/water below is untouched and y is the
//             deck. Draw ballast / rails / car floors above y as you like (the engine adds nothing).
//
// world.rail  (null when the seed has no railway; identical to manifest.rail plus runtime extras)
//   { id: 'rl0', name: 'Eleport–Wrenehaven Railway', length (m), gauge: 1.435,
//     pts: [{ x, z, y }]                      full centreline, ≈ 24 m spacing, min radius ≥ 250 m, grade ≤ 2.5 %
//     stations: [{ id: 'st0', name: 'Eleport Station', settlement: 's23', town: 'Eleport',
//                  x, z, y                    centre of the platform track (on the centreline)
//                  lat, lon, s, heading       heading = +s track direction at the platform
//                  length: 144, side: ±1      platform is on  centre + side · (cos h, −sin h) · offset
//                  platform: { x, z, width: 5 }   centre of the platform slab (4.5 m off the centreline)
//                  entrance: { x, z }         where the footpath arrives (9 m off the centreline)
//                  terminal: bool }]
//     bridges: [{ id: 'br0', from, to         indices into pts (inclusive); every segment between is a span
//                 s0, s1, length, y, over: 'river' | 'inlet', name, water (level below) }]
//     crossings: [{ id: 'x0', road: 'rd53', roadName, s, x, z, y, heading (rail), roadHeading,
//                   edited?: true }]          level crossings; `edited` ones come from overlay roads
//     line: { id, name, pts: [{ x, z, y }] }  cheap overview polyline (≈ 150 m spacing) for the minimap / far view
//     stationById: { st0: …, st1: … }, stats: { minRadius, maxGrade, maxEarthwork }
//   }
//   world.rail.stations (id, name, town, x, z, lat, lon) is the list to add to place search.
//   world.height(x, z, info) also fills info.rail (the line), info.railDist, info.railBridge.
//
// chunkContent(world, sim, i, j)  (tiles.js) adds
//   rails:     [{ id, name, from, s0, bridge: bool, pts: [{ x, z, y }] }]
//              clipped EXACTLY at the chunk's edges (x in the chunk's own unwrapped frame, like roads):
//              the last point of a piece in one chunk is bit-identical to the first point of the
//              piece in the neighbouring chunk. A piece is all-bridge or all-ground.
//   stations:  [{ ...station, x (unwrapped), platform, entrance }]   owned by the chunk holding x, z
//   crossings: [{ ...crossing, x (unwrapped) }]                      owned by the chunk holding x, z
//   trails:    station footpaths are added here with kind: 'footpath', station: 'st0'
//
// sim.train(t = sim.t)  →  null | trainState(world.rail, t):
//   { id: 'train:rl0', kind: 'train', name, lineName, line: 'rl0',
//     x, z, y, heading, pitch                 centre of the consist; heading = direction of travel
//     speed (m/s), moving, dir: +1 | −1       +1 runs station 0 → last station
//     from, to, fromName, toName              station ids / names of the current (or next) leg
//     origin, destination, destinationName    terminals of the current (or next) run; destinationName is the town
//     nextStop: { id, name }, eta (s to arrival at nextStop), progress (0–1 of the leg by distance)
//     dwelling, doorsOpen, inService, departsAt (world s | null while moving), arrivesAt (world s)
//     standingAt (station id | null while moving), accel (m/s²), run (index of the run in the day's timetable)
//     s, lead (index of the leading car), visible: true, mode: 'train', activity: 'To Wrenehaven — next stop …'
//     cars: [{ index, kind: 'power' | 'coach' | 'cab', x, z, y, heading, axis, pitch, s, lead: bool, length: 20 }] }
//   Push-pull: the set never turns round. cars[0] ('power') is always at the +s end and leads on
//   dir +1 runs; cars[cars.length − 1] ('cab') leads on dir −1 runs. A car's heading is its body
//   axis in the direction of travel (it flips by π with `dir`; the model should be symmetric, with
//   lights chosen from `lead`); `axis` is the same body axis always pointing toward +s (it never
//   flips — seat offsets are measured along it). Each car is placed from two bogie points 14 m apart
//   on the centreline, so cars follow curves and stay 21 m apart along the track.
//
// sim.station(id, t = sim.t)  →  { id, name, settlement, town, x, z, y, lat, lon, heading, side, length,
//     platform, entrance, footpath: [{ x, z }], line, lineName, local (station-local seconds),
//     train: { id, here, doorsOpen, eta (s until it arrives here, 0 when here, null when heading away) },
//     departures: [{ t (world s), local (s of the station's local day), time: '08:50', day, k, dir, from, to, toName,
//                    destination, destinationName, arrives (world s at `to`), arrivesTime: '09:07' }],
//                 clock times are ALWAYS local to the station they are read at (local time shifts a minute
//                 every 273 m of longitude, so the far terminal's clock is not this one's)
//     waiting: [{ id, name, to, time }] }
//   (null for an unknown id; `id` may also be the station's name)
// sim.stationNear(x, z, r = 120) → station | null
// sim.timetable(day = today) → [{ k, day, dir, from, to, toName, dep, arr (world s), time, doorsFrom,
//     stops: [{ station, arr, dep, arrTime, depTime }] }] for one railway day (station 0's local day).
//   One set shuttles 05:30–23:30: it leaves station 0 every `cycle` (a multiple of 10 min) from 05:30 on
//   station 0's clock and leaves the far terminal on a round 5 minutes of that terminal's clock.
// sim.nearby(x, z, r, out) → out.trains: [trainState + passengers: [{ id, name, car, along, side, x, z, y, color }]]
//
//   A train within r of the point is listed with everyone riding it; riders never appear in out.people.
//
// Settlement plans (settlement.js) of the two station towns gain
//   plan.station   { id, name, node (index into plan.nodes of the `station` node — streetPath can route to it),
//                    street (index of the street corner the footpath leaves from), entrance, platform }
//   plan.footpaths [{ id: 's23:fp0', kind: 'footpath', station, node, name, pts: [corner, entrance, platform centre] }]
//   plan.riders    the residents with a `rail` field
//
// Residents: plan.residents[k].rail = { kind: 'commute' | 'outing', line, from: 'st0', to: 'st1', toSettlement, slot }
//   (ids, names, roles and car commutes are untouched: riders are people who worked from home, or retired).
//   A journey by train is ONE trip (mode 'rail') in sim.tripsFor() with trip.rail =
//     { line, train, from, to (station objects), time: '07:10', run, depWorld, arrWorld, car, along, side,
//       waitA, waitB (platform spots), walkA, walkB (timed paths), stages: [{ stage, mode, at, end, text }] }
//   (at / end are seconds on the resident's HOME clock, like every other trip; `time` names the train
//   by the departure station's clock).
//   sim.stateOf(r) during it: mode 'walk' | 'wait' | 'train',
//     stage: 'walk-to-station' | 'wait' | 'board' | 'ride' | 'alight' | 'walk-from-station',
//     activity ('Walking to Eleport Station', 'Waiting for the 07:10 to Wrenehaven', 'Boarding the 07:10 to
//     Wrenehaven', 'On the train to Wrenehaven — next stop Wrenehaven Station, 4 min', 'On the train — arrived
//     at Wrenehaven Station', 'Getting off at Wrenehaven Station', 'Walking to work at …' / 'Walking home'),
//     train ('train:rl0' while boarding or riding), aboard ('train:rl0' only while riding), seat { car, along,
//     side } (metres along / across cars[car].axis), station, stageProgress, stageRemaining, progress,
//     remaining, and visible: false while aboard (x, z still follow the seat, so a camera can follow).
//   sim.info(r) adds stage, train, aboard, seat, station, visible, rail (+ fromName / toName), and its
//     plan lists each stage: { at, end, text, stage, mode, train, state: 'done' | 'now' | 'later' }.
// =================================================================================================
import { hashString } from '../engine/rng.js';
import { W, CHUNK, LEVEL, dx, wrapX, toLatLon, tileId } from './chart.js';
import { World } from './world.js';

export const RAIL_HALF = 3.5; // the formation is 7 m wide
export const RAIL_GRADE = 26; // terrain blends to the rail profile within this distance
export const RAIL_STEP = 24; // nominal spacing of centreline points
export const MIN_RADIUS = 250;
export const MAX_GRADE = 0.025;
export const MAX_BRIDGE = 220;
export const PLATFORM = 144; // platform length
export const PLATFORM_AT = 96; // platform centre, metres from the end of the line
export const PLATFORM_OFFSET = 4.5;
export const ENTRANCE_OFFSET = 9;
export const PLATFORM_FLAT = 14; // level ground this far either side of the track at a platform
export const TRAIN = { accel: 0.6, brake: 0.7, vmax: 27, lateral: 1.1, dwell: 90, turn: 150, carLength: 20, gap: 1, bogie: 14 };
export const SERVICE = { start: 5.5 * 3600, end: 23.5 * 3600 };
export const CAR_KINDS = ['power', 'coach', 'cab'];
const DAY = 86400;
const FINE = 96; // routing grid
const FN = W / FINE;
const r2 = (v) => Math.round(v * 100) / 100;
const lineTz = (x) => Math.round((((wrapX(x) / W - 0.5) * DAY) / 60)) * 60; // same rule as sim.js tzOf
export const hhmm = (sec) => {
  const m = Math.floor((((sec % DAY) + DAY) % DAY) / 60 + 1e-6);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// ------------------------------------------------------------------------------------- generation

class Heap {
  constructor() {
    this.f = [];
    this.v = [];
  }
  push(f, v) {
    const F = this.f;
    const V = this.v;
    let i = F.length;
    F.push(f);
    V.push(v);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (F[p] <= f) break;
      F[i] = F[p];
      V[i] = V[p];
      i = p;
    }
    F[i] = f;
    V[i] = v;
  }
  pop() {
    const F = this.f;
    const V = this.v;
    const top = V[0];
    const f = F.pop();
    const v = V.pop();
    const n = F.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && F[c + 1] < F[c]) c++;
        if (F[c] >= f) break;
        F[i] = F[c];
        V[i] = V[c];
        i = c;
      }
      F[i] = f;
      V[i] = v;
    }
    return top;
  }
}

function chaikin(pts, passes) {
  let p = pts;
  for (let n = 0; n < passes; n++) {
    const q = [p[0]];
    for (let k = 0; k < p.length - 1; k++) {
      const a = p[k];
      const b = p[k + 1];
      q.push({ x: a.x + (b.x - a.x) * 0.25, z: a.z + (b.z - a.z) * 0.25 }, { x: a.x + (b.x - a.x) * 0.75, z: a.z + (b.z - a.z) * 0.75 });
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

function resample(pts, step) {
  const out = [{ x: pts[0].x, z: pts[0].z }];
  let carry = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 1e-9) continue;
    let s = step - carry;
    while (s < L) {
      out.push({ x: a.x + ((b.x - a.x) * s) / L, z: a.z + ((b.z - a.z) * s) / L });
      s += step;
    }
    carry = L - (s - step);
  }
  const last = pts[pts.length - 1];
  const prev = out[out.length - 1];
  if (Math.hypot(prev.x - last.x, prev.z - last.z) < step * 0.5 && out.length > 1) out.pop();
  out.push({ x: last.x, z: last.z });
  return out;
}

/** Heading change per metre at each interior vertex of a plain (unwrapped) polyline. */
function curvatures(P) {
  const k = new Float64Array(P.length);
  for (let i = 1; i < P.length - 1; i++) {
    const ax = P[i].x - P[i - 1].x;
    const az = P[i].z - P[i - 1].z;
    const bx = P[i + 1].x - P[i].x;
    const bz = P[i + 1].z - P[i].z;
    const la = Math.hypot(ax, az);
    const lb = Math.hypot(bx, bz);
    if (la < 1e-9 || lb < 1e-9) continue;
    k[i] = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) / ((la + lb) / 2);
  }
  return k;
}

/** Relax a polyline until no vertex turns tighter than kmax; `fixed` points at each end stay put. */
function relax(P, fixed, kmax) {
  const n = P.length;
  const mark = new Uint8Array(n);
  for (let iter = 0; iter < 4000; iter++) {
    const k = curvatures(P);
    let worst = 0;
    mark.fill(0);
    for (let i = 1; i < n - 1; i++) {
      if (k[i] > worst) worst = k[i];
      if (k[i] > kmax * 0.88) for (let q = Math.max(fixed, i - 3); q <= Math.min(n - 1 - fixed, i + 3); q++) mark[q] = 1;
    }
    if (worst <= kmax) return true;
    const nx = new Float64Array(n);
    const nz = new Float64Array(n);
    for (let i = fixed; i < n - fixed; i++) {
      if (!mark[i]) continue;
      // a bending (biharmonic) step: spreads a tight corner along the line and keeps the tangent of the fixed ends
      nx[i] = P[i].x - (P[i - 2].x - 4 * P[i - 1].x + 6 * P[i].x - 4 * P[i + 1].x + P[i + 2].x) * 0.055;
      nz[i] = P[i].z - (P[i - 2].z - 4 * P[i - 1].z + 6 * P[i].z - 4 * P[i + 1].z + P[i + 2].z) * 0.055;
    }
    for (let i = fixed; i < n - fixed; i++) if (mark[i]) {
      P[i].x = nx[i];
      P[i].z = nz[i];
    }
  }
  return false;
}

/** A* over a 96 m grid between two anchors; returns unwrapped cell-centre points or null. */
function routeCells(ctx, A, B, allowWater) {
  const { ground, keepOut, roadNear, riverNear } = ctx;
  const bx = dx(A.x, B.x);
  const bz = B.z - A.z;
  const d = Math.hypot(bx, bz);
  const pad = Math.max(2400, d * 0.3);
  const i0 = Math.floor((A.x + Math.min(0, bx) - pad) / FINE);
  const i1 = Math.floor((A.x + Math.max(0, bx) + pad) / FINE);
  const j0 = Math.max(8, Math.floor((Math.min(A.z, B.z) - pad + W / 2) / FINE));
  const j1 = Math.min(FN - 9, Math.floor((Math.max(A.z, B.z) + pad + W / 2) / FINE));
  const nI = i1 - i0 + 1;
  const nJ = j1 - j0 + 1;
  if (nI < 2 || nJ < 2) return null;
  const size = nI * nJ;
  const g = new Float64Array(size).fill(Infinity);
  const came = new Int32Array(size).fill(-1);
  const hgt = new Float32Array(size);
  const pen = new Float32Array(size).fill(-1); // −1 unknown, Infinity blocked
  const done = new Uint8Array(size);
  const cx = (li) => (i0 + li + 0.5) * FINE;
  const cz = (lj) => -W / 2 + (j0 + lj + 0.5) * FINE;
  const start = (Math.floor((A.z + W / 2) / FINE) - j0) * nI + (Math.floor(A.x / FINE) - i0);
  const goal = (Math.floor((B.z + W / 2) / FINE) - j0) * nI + (Math.floor((A.x + bx) / FINE) - i0);
  const gx = cx(goal % nI);
  const gz = cz(Math.floor(goal / nI));
  const cost = (k) => {
    if (pen[k] !== -1) return pen[k];
    const li = k % nI;
    const lj = (k - li) / nI;
    const x = cx(li);
    const z = cz(lj);
    const h = ground(x, z);
    hgt[k] = Math.max(h, 2.5);
    let p = 0;
    if (k !== start && k !== goal && keepOut(x, z)) p = Infinity;
    else if (h < 1.0) p = allowWater ? 12 : Infinity;
    else {
      if (h < 2.2) p += 1;
      const key = (j0 + lj) * FN + ((((i0 + li) % FN) + FN) % FN);
      if (roadNear.has(key)) p += 1.6;
      if (riverNear.has(key)) p += 2;
    }
    pen[k] = p;
    return p;
  };
  cost(start);
  const heap = new Heap();
  g[start] = 0;
  heap.push(0, start);
  let n = 0;
  while (heap.f.length && n++ < 220000) {
    const k = heap.pop();
    if (done[k]) continue;
    done[k] = 1;
    if (k === goal) break;
    const li = k % nI;
    const lj = (k - li) / nI;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = li + di;
      const nj = lj + dj;
      if (ni < 0 || nj < 0 || ni >= nI || nj >= nJ) continue;
      const nk = nj * nI + ni;
      if (done[nk]) continue;
      const p = cost(nk);
      if (p === Infinity) continue;
      const len = (di && dj ? 1.41421356 : 1) * FINE;
      const slope = Math.abs(hgt[nk] - hgt[k]) / len;
      const c = g[k] + len * (1 + p + slope * 45 + Math.max(0, slope - 0.035) * 500);
      if (c < g[nk]) {
        g[nk] = c;
        came[nk] = k;
        heap.push(c + 1.3 * Math.hypot(cx(ni) - gx, cz(nj) - gz), nk);
      }
    }
  }
  if (!done[goal]) return null;
  const out = [];
  for (let k = goal; k !== -1; k = came[k]) out.push({ x: cx(k % nI), z: cz(Math.floor(k / nI)) });
  return out.reverse();
}

/** Cells of the routing grid touched by (or next to) a set of polylines near a box. */
function markCells(features, near, set) {
  for (const f of features) for (let n = 1; n < f.pts.length; n++) {
    const a = f.pts[n - 1];
    const b = f.pts[n];
    if (!near(a) && !near(b)) continue;
    const ex = dx(a.x, b.x);
    const ez = b.z - a.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(ex, ez) / 40));
    for (let s = 0; s <= steps; s++) {
      const i = Math.floor(wrapX(a.x + (ex * s) / steps) / FINE);
      const j = Math.floor((a.z + (ez * s) / steps + W / 2) / FINE);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) set.add((j + dj) * FN + (((i + di) % FN) + FN) % FN);
    }
  }
}

/** Where a rail polyline crosses road polylines: [{ road, s, x, z, roadY, roadHeading, heading, n }]. */
export function findCrossings(pts, cum, roads) {
  const out = [];
  for (const road of roads) {
    const rp = road.pts;
    for (let m = 1; m < rp.length; m++) {
      const c = rp[m - 1];
      const d = rp[m];
      for (let n = 1; n < pts.length; n++) {
        const a = pts[n - 1];
        const ox = dx(a.x, c.x);
        const oz = c.z - a.z;
        if (Math.abs(ox) > 400 || Math.abs(oz) > 400) {
          // far away: skip ahead roughly as many rail points as the gap allows
          n += Math.max(0, Math.floor((Math.max(Math.abs(ox), Math.abs(oz)) - 400) / (RAIL_STEP * 1.6)));
          continue;
        }
        const b = pts[n];
        const rx = dx(a.x, b.x);
        const rz = b.z - a.z;
        const sx = dx(c.x, d.x);
        const sz = d.z - c.z;
        const den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) continue;
        const t = (ox * sz - oz * sx) / den;
        const u = (ox * rz - oz * rx) / den;
        if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
        const s = cum[n - 1] + t * Math.hypot(rx, rz);
        if (out.some((q) => q.road === road.id && Math.abs(q.s - s) < 30)) continue;
        out.push({ road: road.id, roadName: road.name, s, n: n - 1, x: wrapX(a.x + rx * t), z: a.z + rz * t, roadY: c.y + (d.y - c.y) * u, heading: Math.atan2(rx, rz), roadHeading: Math.atan2(sx, sz) });
      }
    }
  }
  return out.sort((p, q) => p.s - q.s);
}

function tryLine(ctx, a, b, allowWater, why) {
  const { world, m } = ctx;
  const ground = ctx.ground;
  const fail = (reason) => {
    why.push(`${a.name}–${b.name}${allowWater ? '' : ' (dry)'}: ${reason}`);
    return null;
  };
  // --- where each terminal sits: just beyond the edge of the built-up area, on the side facing the other end
  const anchor = (s, o) => {
    const t0 = Math.atan2(o.z - s.z, dx(s.x, o.x));
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
      const t = t0 + (k * Math.PI) / 9;
      const p = { x: s.x + Math.cos(t) * (s.radius + 70), z: s.z + Math.sin(t) * (s.radius + 70) };
      let ok = true;
      for (let q = -1; q <= 3 && ok; q++) if (ground(p.x + Math.cos(t) * q * 70, p.z + Math.sin(t) * q * 70) < 1.6) ok = false;
      for (const side of [-1, 1]) if (ground(p.x - Math.sin(t) * side * 60, p.z + Math.cos(t) * side * 60) < 1.6) ok = false;
      const info = {};
      world.height(p.x, p.z, info);
      if (info.road && info.roadDist < 30) ok = false;
      if (ok) return p;
    }
    return null;
  };
  const A = anchor(a, b);
  const B0 = anchor(b, a);
  if (!A || !B0) return fail('no room for a station');
  const B = { x: A.x + dx(A.x, B0.x), z: B0.z }; // everything below is unwrapped relative to A
  const cells = routeCells(ctx, A, B0, allowWater);
  if (!cells) return fail('no route');

  // --- horizontal alignment: thin the cell path, round it, then relax until no curve is too tight
  const way = [A, ...cells.slice(1, -1).filter((_, n) => n % 3 === 1), B];
  let P = resample(chaikin(way, 2), 48);
  if (P.length < 40) return fail('too short');
  for (let pass = 0; pass < 10; pass++) {
    const q = P.map((p) => ({ x: p.x, z: p.z }));
    for (let i = 1; i < P.length - 1; i++) {
      q[i].x = (P[i - 1].x + 2 * P[i].x + P[i + 1].x) / 4;
      q[i].z = (P[i - 1].z + 2 * P[i].z + P[i + 1].z) / 4;
    }
    P = q;
  }
  const FIX = 7; // 288 m of dead-straight track at each end: buffer stop, platform, run-out
  const straighten = () => {
    const n = P.length - 1;
    for (const [e, sgn] of [[0, 1], [n, -1]]) {
      const far = P[e + sgn * 9];
      const L = Math.hypot(far.x - P[e].x, far.z - P[e].z);
      const ux = (far.x - P[e].x) / L;
      const uz = (far.z - P[e].z) / L;
      for (let i = 1; i < FIX; i++) P[e + sgn * i] = { x: P[e].x + ux * 48 * i, z: P[e].z + uz * 48 * i };
    }
  };
  straighten();
  if (!relax(P, FIX, 1 / 345)) return fail('curves too tight');
  P = resample(P, 48);
  straighten();
  if (!relax(P, FIX, 1 / 330)) return fail('curves too tight');
  // one round of four-point subdivision: 24 m spacing without adding curvature
  const Q = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[Math.min(P.length - 1, i + 2)];
    const straight = i < FIX - 1 || i >= P.length - FIX;
    Q.push(p1, straight ? { x: (p1.x + p2.x) / 2, z: (p1.z + p2.z) / 2 } : { x: (-p0.x + 9 * p1.x + 9 * p2.x - p3.x) / 16, z: (-p0.z + 9 * p1.z + 9 * p2.z - p3.z) / 16 });
  }
  Q.push(P[P.length - 1]);
  if (!relax(Q, 2 * FIX - 2, 1 / 300)) return fail('curves too tight');
  const pts = Q.map((p) => ({ x: r2(wrapX(p.x)), z: r2(p.z) }));
  const n = pts.length;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(dx(pts[i - 1].x, pts[i].x), pts[i].z - pts[i - 1].z);
  const L = cum[n - 1];
  const kap = curvatures(Q);
  let kmax = 0;
  for (let i = 1; i < n - 1; i++) kmax = Math.max(kmax, kap[i]);
  if (kmax > 1 / (MIN_RADIUS + 12)) return fail(`radius ${Math.round(1 / kmax)} m`);

  // --- what the line passes: settlements, cones, water, rivers, roads
  const gnd = new Float64Array(n);
  const wet = new Uint8Array(n);
  const over = new Array(n).fill(null);
  const info = {};
  let onRoad = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    gnd[i] = ground(p.x, p.z);
    if (ctx.keepOut(p.x, p.z, 25)) return fail('through a settlement');
    const q = pts[Math.min(n - 1, i + 1)];
    const mid = ground(p.x + dx(p.x, q.x) / 2, (p.z + q.z) / 2);
    if (gnd[i] < 0.9 || mid < 0.9) {
      wet[i] = 1;
      over[i] = over[i] ?? { kind: 'inlet', name: 'the shore', level: 0 };
    }
    const bk = world.bucketAt(p.x, p.z);
    if (bk) for (const seg of bk.rivers) {
      const e = { x: p.x, z: p.z };
      // nearest approach of the river to this point
      const ax = dx(e.x, seg.a.x);
      const az = seg.a.z - e.z;
      const ex = dx(seg.a.x, seg.b.x);
      const ez = seg.b.z - seg.a.z;
      const t = Math.max(0, Math.min(1, -(ax * ex + az * ez) / (ex * ex + ez * ez || 1)));
      const dd = Math.hypot(ax + ex * t, az + ez * t);
      if (dd < seg.f.width / 2 + 14) {
        wet[i] = 1;
        const level = seg.a.y + (seg.b.y - seg.a.y) * t;
        if (!over[i] || over[i].kind !== 'river' || level > over[i].level) over[i] = { kind: 'river', name: seg.f.name, level };
      }
    }
    info.road = null;
    world.height(p.x, p.z, info);
    onRoad = info.road && info.roadDist < 9 ? onRoad + 1 : 0;
    if (onRoad * RAIL_STEP > 170) return fail('runs along a road');
  }
  const bridges = [];
  for (let i = 0; i < n; i++) {
    if (!wet[i]) continue;
    let e = i;
    while (e + 1 < n && (wet[e + 1] || wet[Math.min(n - 1, e + 2)])) e++;
    const from = Math.max(0, i - 1);
    const to = Math.min(n - 1, e + 1);
    const span = cum[to] - cum[from];
    if (span > MAX_BRIDGE) return fail(`bridge ${Math.round(span)} m`);
    if (cum[from] < 320 || cum[to] > L - 320) return fail('water at a station');
    let level = 0;
    let o = null;
    for (let q = i; q <= e; q++) if (over[q] && (!o || over[q].kind === 'river')) {
      if (over[q].kind === 'river' || !o) o = over[q];
      level = Math.max(level, over[q].level);
    }
    bridges.push({ id: `br${bridges.length}`, from, to, s0: r2(cum[from]), s1: r2(cum[to]), length: r2(span), y: r2(Math.max(2.8, level + 3.6)), over: o?.kind ?? 'inlet', name: o?.kind === 'river' ? `${o.name} bridge` : 'Inlet bridge', water: r2(level) });
    i = e;
  }
  const near = (p) => Math.abs(dx(A.x, p.x) - (B.x - A.x) / 2) < Math.abs(B.x - A.x) / 2 + 4000 && Math.abs(p.z - (A.z + B.z) / 2) < Math.abs(B.z - A.z) / 2 + 4000;
  const crossings = findCrossings(pts, cum, m.roads.filter((r) => r.pts.some((p, k) => k % 8 === 0 && near(p))));
  for (const c of crossings) {
    if (c.s < 200 || c.s > L - 200) return fail('a road through a platform');
    if (bridges.some((br) => c.s > br.s0 - 30 && c.s < br.s1 + 30)) return fail('a road under a bridge');
  }

  // --- vertical profile: follow the ground, but never steeper than the ruling gradient.
  // Pins (platforms, bridge decks, level crossings) are honoured exactly: the target is clamped
  // into the cone each pin allows, then cut (inf-convolution) and fill (sup-convolution) envelopes
  // of slope G are averaged — both pass through every pin and neither is steeper than G.
  const G = MAX_GRADE * 0.86;
  const pinY = new Float64Array(n).fill(NaN);
  const level = (i0, i1) => {
    let s = 0;
    for (let i = i0; i <= i1; i++) s += gnd[i];
    return r2(Math.max(2.6, s / (i1 - i0 + 1)));
  };
  let eA = 0;
  while (cum[eA + 1] <= PLATFORM_AT + PLATFORM / 2 + 50) eA++;
  let eB = n - 1;
  while (cum[eB - 1] >= L - PLATFORM_AT - PLATFORM / 2 - 50) eB--;
  const yA = level(1, eA - 2);
  const yB = level(eB + 2, n - 2);
  for (let i = 0; i <= eA; i++) pinY[i] = yA;
  for (let i = eB; i < n; i++) pinY[i] = yB;
  for (const br of bridges) for (let i = br.from; i <= br.to; i++) pinY[i] = br.y;
  const feasible = (i, y) => {
    for (let q = 0; q < n; q++) if (!Number.isNaN(pinY[q]) && Math.abs(pinY[q] - y) > G * Math.abs(cum[q] - cum[i]) + 1e-9) return false;
    return true;
  };
  for (const br of bridges) if (!feasible(br.from, br.y) || !feasible(br.to, br.y)) return fail('bridge approach too steep');
  for (const c of crossings) {
    // rail and road meet at the road's own height, as far as the pins already placed allow
    let lo = -Infinity;
    let hi = Infinity;
    for (let q = 0; q < n; q++) if (!Number.isNaN(pinY[q])) {
      const reach = G * Math.max(0, Math.min(Math.abs(cum[q] - cum[c.n]), Math.abs(cum[q] - cum[c.n + 1])));
      lo = Math.max(lo, pinY[q] - reach);
      hi = Math.min(hi, pinY[q] + reach);
    }
    const y = Math.max(lo, Math.min(hi, c.roadY));
    if (Math.abs(y - c.roadY) > 0.8) return fail(`level crossing ${Math.abs(y - c.roadY).toFixed(1)} m off the road`);
    if (Number.isNaN(pinY[c.n])) pinY[c.n] = y;
    if (Number.isNaN(pinY[c.n + 1])) pinY[c.n + 1] = y;
  }
  let T = Float64Array.from(gnd, (v) => Math.max(2.6, v));
  for (let pass = 0; pass < 14; pass++) {
    const q = T.slice();
    for (let i = 1; i < n - 1; i++) q[i] = (T[i - 1] + 2 * T[i] + T[i + 1]) / 4;
    T = q;
  }
  // clamp into the pins' cones (two sweeps carry every pin's reach along the line)
  const lo = new Float64Array(n).fill(-Infinity);
  const hi = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    if (!Number.isNaN(pinY[i])) lo[i] = hi[i] = pinY[i];
    if (i) {
      lo[i] = Math.max(lo[i], lo[i - 1] - G * (cum[i] - cum[i - 1]));
      hi[i] = Math.min(hi[i], hi[i - 1] + G * (cum[i] - cum[i - 1]));
    }
  }
  for (let i = n - 2; i >= 0; i--) {
    lo[i] = Math.max(lo[i], lo[i + 1] - G * (cum[i + 1] - cum[i]));
    hi[i] = Math.min(hi[i], hi[i + 1] + G * (cum[i + 1] - cum[i]));
  }
  for (let i = 0; i < n; i++) {
    if (lo[i] > hi[i] + 1e-6) return fail('pins disagree');
    T[i] = Math.max(lo[i], Math.min(hi[i], T[i]));
  }
  const cut = T.slice();
  const fill = T.slice();
  for (let i = 1; i < n; i++) {
    cut[i] = Math.min(cut[i], cut[i - 1] + G * (cum[i] - cum[i - 1]));
    fill[i] = Math.max(fill[i], fill[i - 1] - G * (cum[i] - cum[i - 1]));
  }
  for (let i = n - 2; i >= 0; i--) {
    cut[i] = Math.min(cut[i], cut[i + 1] + G * (cum[i + 1] - cum[i]));
    fill[i] = Math.max(fill[i], fill[i + 1] - G * (cum[i + 1] - cum[i]));
  }
  let ys = Float64Array.from(cut, (v, i) => (v + fill[i]) / 2);
  for (let pass = 0; pass < 3; pass++) {
    const q = ys.slice();
    for (let i = 1; i < n - 1; i++) if (Number.isNaN(pinY[i])) q[i] = (ys[i - 1] + 2 * ys[i] + ys[i + 1]) / 4;
    ys = q;
  }
  let grade = 0;
  let cutMax = 0;
  for (let i = 0; i < n; i++) {
    pts[i].y = r2(Math.max(2.4, ys[i]));
    if (i) grade = Math.max(grade, Math.abs(pts[i].y - pts[i - 1].y) / (cum[i] - cum[i - 1]));
    if (!wet[i]) cutMax = Math.max(cutMax, Math.abs(pts[i].y - gnd[i]));
  }
  if (grade > MAX_GRADE * 0.985) return fail(`gradient ${(grade * 100).toFixed(2)} %`);
  if (cutMax > 22) return fail(`earthworks ${cutMax.toFixed(0)} m`);

  // --- stations
  const at = (s) => {
    let i = 1;
    while (i < n - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1]);
    const ex = dx(pts[i - 1].x, pts[i].x);
    return { x: pts[i - 1].x + ex * f, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * f, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f, heading: Math.atan2(ex, pts[i].z - pts[i - 1].z) };
  };
  const stations = [[a, PLATFORM_AT], [b, L - PLATFORM_AT]].map(([s, sAt], k) => {
    const p = at(sAt);
    const nx = Math.cos(p.heading);
    const nz = -Math.sin(p.heading);
    // the platform faces the town
    const side = dx(p.x, s.x) * nx + (s.z - p.z) * nz >= 0 ? 1 : -1;
    const g = toLatLon(p.x, p.z);
    return {
      id: `st${k}`, name: `${s.name} Station`, settlement: s.id, town: s.name, x: r2(wrapX(p.x)), z: r2(p.z), y: p.y, lat: Math.round(g.lat * 1000) / 1000, lon: Math.round(g.lon * 1000) / 1000,
      s: r2(sAt), heading: Math.round(p.heading * 1e5) / 1e5, length: PLATFORM, side, terminal: true,
      platform: { x: r2(wrapX(p.x + nx * side * PLATFORM_OFFSET)), z: r2(p.z + nz * side * PLATFORM_OFFSET), width: 5 },
      entrance: { x: r2(wrapX(p.x + nx * side * ENTRANCE_OFFSET)), z: r2(p.z + nz * side * ENTRANCE_OFFSET) },
    };
  });
  return {
    id: 'rl0', name: `${a.name}–${b.name} Railway`, length: r2(L), gauge: 1.435, from: a.id, to: b.id, stations,
    bridges, crossings: crossings.map((c, k) => ({ id: `x${k}`, road: c.road, roadName: c.roadName, s: r2(c.s), x: r2(c.x), z: r2(c.z), y: r2(pts[c.n].y + (pts[c.n + 1].y - pts[c.n].y) * ((c.s - cum[c.n]) / (cum[c.n + 1] - cum[c.n]))), heading: Math.round(c.heading * 1e4) / 1e4, roadHeading: Math.round(c.roadHeading * 1e4) / 1e4 })),
    stats: { minRadius: Math.round(1 / Math.max(kmax, 1e-9)), maxGrade: Math.round(grade * 1e5) / 1e5, maxEarthwork: r2(cutMax) },
    pts,
  };
}

const RANK = { city: 3, town: 2, village: 1 };

/** Candidate terminal pairs for a manifest, best first (pure ranking — no routing yet). */
export function railCandidates(m) {
  const towns = m.settlements.filter((s) => !s.remote);
  const out = [];
  for (let i = 0; i < towns.length; i++) for (let j = i + 1; j < towns.length; j++) {
    let a = towns[i];
    let b = towns[j];
    if (a.land !== b.land) continue;
    const d = Math.hypot(dx(a.x, b.x), b.z - a.z);
    if (d < 6000 || d > 25000) continue;
    if (RANK[b.kind] > RANK[a.kind]) [a, b] = [b, a]; // station 0 is the larger place
    const road = m.roads.some((r) => (r.a === a.id && r.b === b.id) || (r.a === b.id && r.b === a.id));
    // a branch line: a market town and a village a comfortable ride apart, already tied by a road
    const fit = d < 7000 ? 1 - (7000 - d) / 4000 : d > 13000 ? 1 - (d - 13000) / 9000 : 1;
    const kinds = a.kind === 'town' && b.kind === 'village' ? 1 : a.kind === b.kind ? 0.4 : 0.6;
    const noise = (hashString(`${m.seed}|line|${a.id}|${b.id}`) % 1000) / 1000;
    out.push({ a, b, d, score: fit + kinds + (road ? 0.5 : 0) + Math.min(3, a.roads.length) * 0.15 + noise * 0.8 });
  }
  return out.sort((p, q) => q.score - p.score || (p.a.id + p.b.id < q.a.id + q.b.id ? -1 : 1));
}

/**
 * The world's one passenger line, or null when no pair of settlements can be joined within the
 * limits (curve radius, gradient, bridge length, clearances). `why` collects the reasons for rejects.
 */
export function buildRail(m, { tries = 5, why = [], pair = null } = {}) {
  const world = new World({ ...m, rail: null });
  const sites = m.settlements.map((s) => ({ x: s.x, z: s.z, r: s.radius + (s.remote ? 90 : 50) }));
  const cones = m.volcanoes.map((v) => ({ x: v.x, z: v.z, r: v.r + 60 }));
  const ctx = {
    world, m,
    ground: (x, z) => world.heightNoRoads(x, z),
    keepOut: (x, z, less = 0) => {
      for (const s of sites) if (Math.abs(z - s.z) < s.r && Math.hypot(dx(s.x, x), z - s.z) < s.r - less) return true;
      for (const v of cones) if (Math.abs(z - v.z) < v.r && Math.hypot(dx(v.x, x), z - v.z) < v.r) return true;
      return false;
    },
  };
  let cands = railCandidates(m);
  if (pair) cands = cands.filter((c) => [c.a.id, c.b.id].sort().join() === pair.slice().sort().join());
  for (const c of cands.slice(0, tries)) {
    const near = (p) => Math.abs(dx(c.a.x, p.x)) < c.d + 9000 && Math.abs(p.z - c.a.z) < c.d + 9000;
    ctx.roadNear = new Set();
    ctx.riverNear = new Set();
    markCells(m.roads, near, ctx.roadNear);
    markCells(m.rivers, near, ctx.riverNear);
    const rail = tryLine(ctx, c.a, c.b, true, why) ?? tryLine(ctx, c.a, c.b, false, why);
    if (rail) return rail;
  }
  return null;
}

// ---------------------------------------------------------------------------------------- runtime

const RT = new WeakMap();

/** Arrays derived once from a rail's centreline: unwrapped x, cumulative length, bridge flags. */
export function railGeometry(rail) {
  let g = RT.get(rail);
  if (g) return g;
  const n = rail.pts.length;
  const ux = new Float64Array(n);
  const zs = new Float64Array(n);
  const ys = new Float64Array(n);
  const cum = new Float64Array(n);
  rail.pts.forEach((p, i) => {
    ux[i] = i ? ux[i - 1] + dx(rail.pts[i - 1].x, p.x) : p.x;
    zs[i] = p.z;
    ys[i] = p.y;
    if (i) cum[i] = cum[i - 1] + Math.hypot(ux[i] - ux[i - 1], zs[i] - zs[i - 1]);
  });
  const bridge = new Uint8Array(n);
  for (const b of rail.bridges) for (let i = b.from; i < b.to; i++) bridge[i] = 1;
  const kap = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const ax = ux[i] - ux[i - 1];
    const az = zs[i] - zs[i - 1];
    const bx = ux[i + 1] - ux[i];
    const bz = zs[i + 1] - zs[i];
    kap[i] = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)) / ((Math.hypot(ax, az) + Math.hypot(bx, bz)) / 2);
  }
  const chunkSegs = new Map();
  for (let i = 0; i < n - 1; i++) {
    const ex = ux[i + 1] - ux[i];
    const i0 = Math.floor((rail.pts[i].x + Math.min(0, ex)) / CHUNK);
    const i1 = Math.floor((rail.pts[i].x + Math.max(0, ex)) / CHUNK);
    const j0 = Math.floor((Math.min(zs[i], zs[i + 1]) + W / 2) / CHUNK);
    const j1 = Math.floor((Math.max(zs[i], zs[i + 1]) + W / 2) / CHUNK);
    for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
      const id = tileId(LEVEL, ii, j);
      let list = chunkSegs.get(id);
      if (!list) chunkSegs.set(id, (list = []));
      list.push(i);
    }
  }
  const line = [];
  for (let i = 0; i < n; i += 6) line.push(rail.pts[i]);
  if ((n - 1) % 6) line.push(rail.pts[n - 1]);
  g = { n, ux, zs, ys, cum, bridge, kap, L: cum[n - 1], chunkSegs, line: { id: rail.id, name: rail.name, pts: line } };
  RT.set(rail, g);
  return g;
}

/** Index of the segment holding arc length s (so that cum[i] ≤ s ≤ cum[i + 1]). O(log n). */
function segAt(g, s) {
  let lo = 0;
  let hi = g.n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.cum[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Point on the centreline at arc length s: { x, z, y, heading (+s direction), seg, bridge }. */
export function railPoint(rail, s, out = {}) {
  const g = railGeometry(rail);
  const c = Math.max(0, Math.min(g.L, s));
  const i = segAt(g, c);
  const f = (c - g.cum[i]) / (g.cum[i + 1] - g.cum[i] || 1);
  const ex = g.ux[i + 1] - g.ux[i];
  const ez = g.zs[i + 1] - g.zs[i];
  out.x = wrapX(g.ux[i] + ex * f);
  out.z = g.zs[i] + ez * f;
  out.y = g.ys[i] + (g.ys[i + 1] - g.ys[i]) * f;
  out.heading = Math.atan2(ex, ez);
  out.seg = i;
  out.bridge = !!g.bridge[i];
  return out;
}

/** Runtime view of a manifest rail for a World: adds overlay-road crossings, the overview line and a chunk index. */
export function attachRail(world) {
  const rail = world.m.rail;
  if (!rail) return null;
  const g = railGeometry(rail);
  const made = world.roads.filter((r) => r.edited);
  const extra = made.length ? findCrossings(rail.pts, g.cum, made).map((c, k) => ({ id: `x:${c.road}:${k}`, road: c.road, roadName: c.roadName, s: r2(c.s), x: r2(c.x), z: r2(c.z), y: r2(railPoint(rail, c.s).y), heading: c.heading, roadHeading: c.roadHeading, edited: true })) : [];
  return { ...rail, crossings: extra.length ? [...rail.crossings, ...extra].sort((p, q) => p.s - q.s) : rail.crossings, line: g.line, chunkSegs: g.chunkSegs, stationById: Object.fromEntries(rail.stations.map((s) => [s.id, s])) };
}

/** The part of segment n inside the chunk whose corner is (x0, z0): { t0, t1, shift } or null. */
function clipSeg(rail, g, n, x0, z0) {
  const a = rail.pts[n];
  const shift = Math.round((a.x - (x0 + CHUNK / 2)) / W) * W; // the chunk's frame, moved next to the segment at the seam
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo] of [[a.x, g.ux[n + 1] - g.ux[n], x0 + shift], [a.z, g.zs[n + 1] - a.z, z0]]) {
    if (d === 0) {
      if (p < lo || p >= lo + CHUNK) return null;
      continue;
    }
    const ta = (lo - p) / d;
    const tb = (lo + CHUNK - p) / d;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
  }
  return t1 - t0 > 1e-12 ? { t0, t1, shift } : null;
}

/**
 * The pieces of the line inside chunk (i, j), cut exactly at its edges. The cut points are computed
 * from the source segment alone, so the two chunks either side of an edge get the same numbers.
 */
export function railPieces(world, i, j) {
  const rail = world.rail;
  const segs = rail?.chunkSegs.get(tileId(LEVEL, i, j));
  if (!segs) return [];
  const g = railGeometry(world.m.rail);
  const x0 = (((i % (1 << LEVEL)) + (1 << LEVEL)) % (1 << LEVEL)) * CHUNK;
  const z0 = -W / 2 + j * CHUNK;
  const out = [];
  let cur = null;
  let lastN = -2;
  let lastT = 0;
  for (const n of segs) {
    const a = rail.pts[n];
    const ax = a.x;
    const ex = g.ux[n + 1] - g.ux[n];
    const ez = g.zs[n + 1] - a.z;
    const cut = clipSeg(rail, g, n, x0, z0);
    if (!cut) continue;
    const { t0, t1, shift } = cut;
    const at = (t) => (t === 0 ? { x: ax - shift, z: a.z, y: a.y } : t === 1 ? { x: ax + ex - shift, z: g.zs[n + 1], y: g.ys[n + 1] } : { x: ax + ex * t - shift, z: a.z + ez * t, y: a.y + (g.ys[n + 1] - a.y) * t });
    const bridge = !!g.bridge[n];
    if (!cur || n !== lastN + 1 || lastT !== 1 || t0 !== 0 || cur.bridge !== bridge) {
      cur = { id: rail.id, name: rail.name, from: n, s0: g.cum[n] + (g.cum[n + 1] - g.cum[n]) * t0, bridge, pts: [at(t0)] };
      out.push(cur);
    }
    cur.pts.push(at(t1));
    lastN = n;
    lastT = t1;
  }
  return out;
}

// ------------------------------------------------------------------------------------- kinematics

const KIN = new WeakMap();

function makeLeg(g, sa, sb) {
  const D = Math.abs(sb - sa);
  const dir = sb > sa ? 1 : -1;
  const N = Math.max(2, Math.ceil(D / 2));
  const ds = D / N;
  const v2 = new Float64Array(N + 1);
  // speed limit from curvature, taken over the length of the train
  const lim = new Float64Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const s = sa + dir * i * ds;
    const k0 = segAt(g, Math.max(0, s - 36));
    const k1 = Math.min(g.n - 1, segAt(g, Math.min(g.L, s + 36)) + 1);
    let k = 0;
    for (let q = k0; q <= k1; q++) k = Math.max(k, g.kap[q]);
    const v = Math.min(TRAIN.vmax, k > 1e-9 ? Math.sqrt(TRAIN.lateral / k) : TRAIN.vmax);
    lim[i] = v * v;
  }
  v2[0] = 0;
  for (let i = 1; i <= N; i++) v2[i] = Math.min(lim[i], v2[i - 1] + 2 * TRAIN.accel * ds);
  v2[N] = 0;
  for (let i = N - 1; i >= 0; i--) v2[i] = Math.min(v2[i], v2[i + 1] + 2 * TRAIN.brake * ds);
  const v = Float64Array.from(v2, Math.sqrt);
  const T = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) T[i + 1] = T[i] + (2 * ds) / (v[i] + v[i + 1]);
  return { sa, sb, dir, D, N, ds, v, T, dur: T[N] };
}

/** Distance run, speed and acceleration `tau` seconds into a leg. */
function legAt(leg, tau) {
  if (tau <= 0) return { u: 0, v: 0, a: 0 };
  if (tau >= leg.dur) return { u: leg.D, v: 0, a: 0 };
  let lo = 0;
  let hi = leg.N - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (leg.T[mid] <= tau) lo = mid;
    else hi = mid - 1;
  }
  const v0 = leg.v[lo];
  const v1 = leg.v[lo + 1];
  const a = (v1 * v1 - v0 * v0) / (2 * leg.ds);
  const d = tau - leg.T[lo];
  return { u: lo * leg.ds + Math.min(leg.ds, v0 * d + 0.5 * a * d * d), v: Math.max(0, v0 + a * d), a };
}

/**
 * Timetable constants and speed tables for a rail (built once, cached on the rail object).
 *
 * One set shuttles all day. Local time changes with longitude (a minute every 273 m), so every
 * clock time is given in the local time of the station it is read at: the day runs on station 0's
 * clock (first train 05:30 there, then every `cycle` seconds), and the return working leaves the
 * far terminal on a round five minutes of *its* clock.
 */
export function railKinematics(rail) {
  let k = KIN.get(rail);
  if (k) return k;
  const g = railGeometry(rail);
  const stops = rail.stations.map((s) => ({ id: s.id, name: s.name, town: s.town, s: s.s, tz: lineTz(s.x) }));
  const N = stops.length;
  // a run is a list of legs { from, to, leg, t0, t1 } with a dwell between them
  const run = (order) => {
    const legs = [];
    let t = 0;
    for (let q = 0; q < order.length - 1; q++) {
      const leg = makeLeg(g, stops[order[q]].s, stops[order[q + 1]].s);
      legs.push({ from: order[q], to: order[q + 1], leg, t0: t, t1: t + leg.dur });
      t += leg.dur + (q < order.length - 2 ? TRAIN.dwell : 0);
    }
    return { legs, dur: t };
  };
  const fwd = run(stops.map((_, i) => i));
  const back = run(stops.map((_, i) => N - 1 - i));
  const tz = stops[0].tz;
  const shift = stops[N - 1].tz - tz;
  // the return leaves on the next round five minutes (far terminal's clock) once the set has turned round
  const offBack = Math.ceil((SERVICE.start + fwd.dur + TRAIN.turn + shift) / 300) * 300 - SERVICE.start - shift;
  const cycle = Math.ceil((offBack + back.dur + TRAIN.turn) / 600) * 600;
  const cycles = Math.max(1, Math.floor((SERVICE.end - SERVICE.start - offBack - back.dur) / cycle) + 1);
  const pitch = TRAIN.carLength + TRAIN.gap;
  const cars = CAR_KINDS.map((kind, i) => ({ kind, off: ((CAR_KINDS.length - 1) / 2 - i) * pitch }));
  k = { g, stops, N, fwd, back, tz, offBack, cycle, cycles, runs: cycles * 2, cars, memoT: NaN, memo: null };
  KIN.set(rail, k);
  return k;
}

/** Start of run n (0, 1, 2 … alternate out and back) on the day whose local midnight is world time `base`. */
const runStart = (k, base, n) => base + SERVICE.start + (n >> 1) * k.cycle + (n & 1 ? k.offBack : 0);

/** What the train is doing at world time t, before any geometry: the current run, leg and position. */
function trainPhase(k, t) {
  const tl = t + k.tz;
  const day = Math.floor(tl / DAY);
  const base = day * DAY - k.tz; // world time of midnight on station 0's clock
  const u = tl - day * DAY - SERVICE.start;
  const lastIn = (b) => runStart(k, b, k.runs - 1) + k.back.dur;
  const parked = (dep, since) => ({ moving: false, at: 0, dir: 1, run: k.fwd, li: 0, dep, arr: dep + k.fwd.legs[0].leg.dur, since, k: 0, layover: Infinity });
  if (u < 0) return parked(base + SERVICE.start, lastIn(base - DAY));
  const c = Math.floor(u / k.cycle);
  if (c >= k.cycles) return parked(base + DAY + SERVICE.start, lastIn(base));
  const n = c * 2 + (u - c * k.cycle >= k.offBack ? 1 : 0);
  const dir = n & 1 ? -1 : 1;
  const run = dir > 0 ? k.fwd : k.back;
  const t0 = runStart(k, base, n);
  const tau = t - t0;
  if (tau < run.dur) {
    for (let li = 0; li < run.legs.length; li++) {
      const L = run.legs[li];
      if (tau < L.t1) return { moving: true, dir, run, li, tau: tau - L.t0, dep: t0 + L.t0, arr: t0 + L.t1, k: n };
      // standing at an intermediate stop
      if (tau < run.legs[li + 1].t0) return { moving: false, at: L.to, dir, run, li: li + 1, dep: t0 + run.legs[li + 1].t0, arr: t0 + run.legs[li + 1].t1, since: t0 + L.t1, k: n, layover: TRAIN.dwell };
    }
  }
  // turning round at a terminal
  const since = t0 + run.dur;
  if (n + 1 >= k.runs) return parked(base + DAY + SERVICE.start, since);
  const next = dir > 0 ? k.back : k.fwd;
  const dep = runStart(k, base, n + 1);
  return { moving: false, at: run.legs[run.legs.length - 1].to, dir: -dir, run: next, li: 0, dep, arr: dep + next.legs[0].leg.dur, since, k: n + 1, layover: dep - since };
}

const doorsFrom = (ph) => (ph.layover <= 900 ? ph.since + 4 : ph.dep - 180);
const doorsOpenAt = (ph, t) => !ph.moving && t < ph.dep - 8 && (t >= doorsFrom(ph) || (t - ph.since >= 4 && t - ph.since <= 124));

/** Full state of the train at world time t (see the shapes at the top of this file). */
export function trainState(rail, t) {
  if (!rail) return null;
  const k = railKinematics(rail);
  if (k.memoT === t) return k.memo;
  const ph = trainPhase(k, t);
  const L = ph.run.legs[ph.li];
  const from = k.stops[L.from];
  const to = k.stops[L.to];
  const dest = k.stops[ph.run.legs[ph.run.legs.length - 1].to];
  const origin = k.stops[ph.run.legs[0].from];
  let s = from.s;
  let speed = 0;
  let accel = 0;
  if (ph.moving) {
    const q = legAt(L.leg, ph.tau);
    s = L.leg.sa + L.leg.dir * q.u;
    speed = q.v;
    accel = q.a;
  }
  const dir = ph.dir;
  const flip = dir > 0 ? 0 : Math.PI;
  const a = {};
  const b = {};
  const cars = k.cars.map((c, index) => {
    railPoint(rail, s + c.off + TRAIN.bogie / 2, a);
    railPoint(rail, s + c.off - TRAIN.bogie / 2, b);
    const ex = dx(b.x, a.x);
    const ez = a.z - b.z;
    return { index, kind: c.kind, x: wrapX(b.x + ex / 2), z: (a.z + b.z) / 2, y: (a.y + b.y) / 2, heading: Math.atan2(ex, ez) + flip, axis: Math.atan2(ex, ez), pitch: Math.atan2(a.y - b.y, Math.hypot(ex, ez)) * dir, s: s + c.off, lead: dir > 0 ? index === 0 : index === k.cars.length - 1, length: TRAIN.carLength, bridge: a.bridge || b.bridge };
  });
  const c = railPoint(rail, s, a);
  const mid = cars[(cars.length - 1) >> 1];
  const eta = ph.arr - t;
  const at = ph.moving ? null : k.stops[ph.at];
  const state = {
    id: `train:${rail.id}`, kind: 'train', name: `${dest.town} train`, lineName: rail.name, line: rail.id,
    x: c.x, z: c.z, y: c.y, heading: mid.heading, pitch: mid.pitch, speed, accel, moving: ph.moving, dir,
    from: from.id, to: to.id, fromName: from.name, toName: to.name, origin: origin.id, destination: dest.id, destinationName: dest.town,
    nextStop: { id: to.id, name: to.name }, eta, progress: ph.moving ? Math.abs(s - L.leg.sa) / L.leg.D : 0,
    dwelling: !ph.moving, doorsOpen: doorsOpenAt(ph, t), inService: ph.moving || ph.dep - t <= 900 || t - ph.since <= 180, departsAt: ph.moving ? null : ph.dep, arrivesAt: ph.arr, standingAt: at ? at.id : null,
    s, lead: dir > 0 ? 0 : cars.length - 1, run: ph.k, visible: true, mode: 'train', cars,
    activity: ph.moving ? `To ${dest.town} — next stop ${to.name}, ${eta < 45 ? 'arriving' : `${Math.ceil(eta / 60)} min`}` : ph.dep - t > 900 ? `Stabled at ${at.name} until the ${hhmm(ph.dep + at.tz)}` : `At ${at.name} — the ${hhmm(ph.dep + at.tz)} to ${dest.town}`,
  };
  k.memoT = t;
  k.memo = state;
  return state;
}

/** The railway's day number (station 0's local day) holding world time t. */
export const railDay = (rail, t) => Math.floor((t + railKinematics(rail).tz) / DAY);

/**
 * Every run of one railway day: [{ k, day, dir, from, to, toName, dep, arr (world s), time, doorsFrom,
 * stops: [{ station, arr, dep, arrTime, depTime }] }] — clock times are local to the station they are at.
 */
export function timetable(rail, day) {
  if (!rail) return [];
  const k = railKinematics(rail);
  k.tables ??= new Map();
  let out = k.tables.get(day);
  if (out) return out;
  const base = day * DAY - k.tz;
  out = [];
  for (let n = 0; n < k.runs; n++) {
    const run = n & 1 ? k.back : k.fwd;
    const t0 = runStart(k, base, n);
    const first = k.stops[run.legs[0].from];
    const stops = [{ station: first.id, arr: null, dep: t0, arrTime: null, depTime: hhmm(t0 + first.tz) }];
    run.legs.forEach((L, q) => {
      const st = k.stops[L.to];
      const dep = q < run.legs.length - 1 ? t0 + run.legs[q + 1].t0 : null;
      stops.push({ station: st.id, arr: t0 + L.t1, dep, arrTime: hhmm(t0 + L.t1 + st.tz), depTime: dep === null ? null : hhmm(dep + st.tz) });
    });
    const last = k.stops[run.legs[run.legs.length - 1].to];
    // doors open once the previous working has arrived and emptied; before the first train, three minutes ahead
    const prev = n ? runStart(k, base, n - 1) + (n & 1 ? k.fwd : k.back).dur : -Infinity;
    out.push({ k: n, day, dir: n & 1 ? -1 : 1, from: first.id, to: last.id, toName: last.town, dep: t0, arr: t0 + run.dur, time: stops[0].depTime, doorsFrom: t0 - prev <= 900 ? prev + 4 : t0 - 180, stops });
  }
  if (k.tables.size > 12) k.tables.clear();
  k.tables.set(day, out);
  return out;
}

/**
 * Departures from one station at or after world time t, soonest first:
 * [{ t, local, time, day, k, dir, from, to, toName, destination, destinationName, arrives, arrivesTime, doorsFrom }]
 * `time` / `local` are on the departure station's own clock; `arrivesTime` on the arrival station's.
 * `to`, when given, keeps only trains that call at that station afterwards (and `arrives` is the time there).
 */
export function departures(rail, stationId, t, count = 4, to = null) {
  if (!rail) return [];
  const k = railKinematics(rail);
  const here = k.stops.find((s) => s.id === stationId);
  if (!here) return [];
  const out = [];
  const day0 = railDay(rail, t);
  for (let d = 0; d < 3 && out.length < count; d++) for (const run of timetable(rail, day0 + d)) {
    const q = run.stops.findIndex((s) => s.station === stationId);
    if (q < 0 || run.stops[q].dep === null || run.stops[q].dep < t) continue;
    const dest = to ? run.stops.findIndex((s, n) => n > q && s.station === to) : run.stops.length - 1;
    if (dest < 0) continue;
    const dep = run.stops[q].dep;
    const end = k.stops.find((s) => s.id === run.stops[dest].station);
    const last = k.stops.find((s) => s.id === run.to);
    out.push({ t: dep, local: (((dep + here.tz) % DAY) + DAY) % DAY, time: run.stops[q].depTime, day: run.day, k: run.k, dir: run.dir, from: stationId, to: end.id, toName: end.town, destination: last.id, destinationName: last.town, arrives: run.stops[dest].arr, arrivesTime: run.stops[dest].arrTime, doorsFrom: q === 0 ? run.doorsFrom : run.stops[q].arr + 4 });
    if (out.length >= count) break;
  }
  return out;
}

/**
 * The centreline between two stations with the time the train's centre passes each point:
 * [{ x, z, y, dt }], dt in seconds after leaving `fromId`. Used for a passenger's route line.
 */
export function rideProfile(rail, fromId, toId, step = 96) {
  const k = railKinematics(rail);
  k.rides ??= new Map();
  const key = `${fromId}|${toId}|${step}`;
  let out = k.rides.get(key);
  if (out) return out;
  out = [];
  const a = k.stops.findIndex((s) => s.id === fromId);
  const b = k.stops.findIndex((s) => s.id === toId);
  const run = b > a ? k.fwd : k.back;
  const first = run.legs.findIndex((L) => L.from === a);
  for (let q = first; q < run.legs.length; q++) {
    const L = run.legs[q];
    const t0 = L.t0 - run.legs[first].t0;
    const n = Math.max(1, Math.round(L.leg.D / step));
    for (let i = q === first ? 0 : 1; i <= n; i++) {
      const u = (L.leg.D * i) / n;
      const f = Math.min(L.leg.N, u / L.leg.ds);
      const lo = Math.min(L.leg.N - 1, Math.floor(f));
      const p = railPoint(rail, L.leg.sa + L.leg.dir * u);
      out.push({ x: p.x, z: p.z, y: p.y, dt: t0 + L.leg.T[lo] + (L.leg.T[lo + 1] - L.leg.T[lo]) * (f - lo) });
    }
    if (L.to === b) break;
  }
  k.rides.set(key, out);
  return out;
}

/** Position of a seat: `along` metres toward the car's +s end (its `axis`), `side` metres to that axis's lateral. */
export function seatPosition(car, along, side) {
  const sh = Math.sin(car.axis);
  const ch = Math.cos(car.axis);
  return { x: wrapX(car.x + sh * along + ch * side), z: car.z + ch * along - sh * side, y: car.y, heading: car.heading };
}

/** A point on a station's platform: `along` metres in the +s direction from its centre. */
export function platformSpot(st, along, off = PLATFORM_OFFSET) {
  const sh = Math.sin(st.heading);
  const ch = Math.cos(st.heading);
  return { x: wrapX(st.x + sh * along + ch * st.side * off), z: st.z + ch * along - sh * st.side * off, y: st.y };
}

/** Summary used by the manifest JSON and the CLI report. */
export function railSummary(rail) {
  if (!rail) return null;
  const k = railKinematics(rail);
  // chunks that hold a piece of the line (exactly the ones whose chunkContent has `rails`)
  let chunks = 0;
  for (const [id, segs] of k.g.chunkSegs) {
    const [, i, j] = id.split('/').map(Number);
    if (segs.some((n) => clipSeg(rail, k.g, n, i * CHUNK, -W / 2 + j * CHUNK))) chunks++;
  }
  const day = timetable(rail, 0);
  return {
    id: rail.id, name: rail.name, km: Math.round(rail.length / 10) / 100, stations: rail.stations.map((st) => st.name), chunks, bridges: rail.bridges.length, crossings: rail.crossings.length,
    journeyMinutes: Math.round(k.fwd.dur / 6) / 10, headwayMinutes: k.cycle / 60, runsPerDay: k.runs, firstDepartures: { [day[0].from]: day[0].time, [day[1].from]: day[1].time }, lastDepartures: { [day[k.runs - 2].from]: day[k.runs - 2].time, [day[k.runs - 1].from]: day[k.runs - 1].time },
  };
}

/** JSON section for manifestToJSON: the centreline as compact [x, z, y] triples. */
export function railToJSON(rail) {
  if (!rail) return null;
  return { ...rail, pts: undefined, summary: railSummary(rail), polyline: { encoding: 'xzy-metres', spacing: RAIL_STEP, pts: rail.pts.map((p) => [p.x, p.z, p.y]) } };
}
