import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildManifest, manifestToJSON } from '../src/world/manifest.js';
import { World } from '../src/world/world.js';
import { WorldSim, WORLD_START, DAY, tzOf, SPEED } from '../src/world/sim.js';
import { chunkContent } from '../src/world/tiles.js';
import { describeArea } from '../src/world/area.js';
import { addRoad, emptyOverlay } from '../src/world/overlay.js';
import { buildRail, railCandidates, railGeometry, railPoint, railKinematics, railSummary, trainState, timetable, departures, platformSpot, TRAIN, MIN_RADIUS, MAX_GRADE, MAX_BRIDGE, PLATFORM, RAIL_HALF } from '../src/world/rail.js';
import { CHUNK, W, dx, wrapX, chunkOf, chunkId, tileId, LEVEL } from '../src/world/chart.js';
import { hashString } from '../src/engine/rng.js';
import { run } from '../scripts/generate-world.mjs';

const SEED = 'uniseed-prime';
const manifest = buildManifest(SEED);
const world = new World(manifest);
const sim = new WorldSim(world);
const rail = world.rail;
// a second line on the same planet that has a bridge and level crossings (the default one has neither)
const altRail = buildRail(manifest, { pair: ['s8', 's19'] });
const altWorld = new World({ ...manifest, rail: altRail });
const dist = (a, b) => Math.hypot(dx(a.x, b.x), b.z - a.z);
const angle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const chunksAlong = (r) => {
  const ids = [];
  for (let s = 0; s <= r.length; s += 2) {
    const p = railPoint(r, s);
    const c = chunkOf(p.x, p.z);
    const id = `${c.i},${c.j}`;
    if (ids[ids.length - 1] !== id) ids.push(id);
  }
  return ids;
};
/** A weekday rail commuter of a settlement with both journeys of the day. */
const rider = (name, s = sim) => {
  for (const st of rail.stations) {
    const plan = s.plan(st.settlement);
    const r = plan.residents.find((q) => q.name === name && q.rail);
    if (r) return { r, plan, home: plan.lots[r.home], day: Math.floor((WORLD_START + tzOf(plan.lots[r.home].x)) / DAY) };
  }
  throw new Error(`no rider ${name}`);
};

describe('the railway line', () => {
  it('joins two settlements of the default world with named stations across open country', () => {
    expect(rail).toBeTruthy();
    expect(rail.name).toBe('Eleport–Wrenehaven Railway');
    expect(rail.stations.map((s) => [s.id, s.name, s.settlement])).toEqual([['st0', 'Eleport Station', 's23'], ['st1', 'Wrenehaven Station', 's51']]);
    expect(new Set(rail.stations.map((s) => s.settlement)).size).toBe(2);
    expect(rail.length).toBeGreaterThan(6000);
    expect(rail.length).toBeLessThan(25000);
    expect(chunksAlong(rail).length - 1).toBeGreaterThanOrEqual(8);
    expect(railSummary(rail).chunks).toBeGreaterThanOrEqual(new Set(chunksAlong(rail)).size);
    for (const st of rail.stations) {
      const town = world.byId[st.settlement];
      expect(town.remote).toBeFalsy();
      // at the edge of the built-up area, within walking distance
      expect(dist(st, town)).toBeGreaterThan(town.radius + 25);
      expect(dist(st, town)).toBeLessThan(town.radius + 450);
      expect(st.name).toBe(`${town.name} Station`);
      expect(Number.isFinite(st.lat) && Number.isFinite(st.lon)).toBe(true);
    }
    // search data and the overview polyline
    expect(world.rail.stations).toBe(manifest.rail.stations);
    expect(world.rail.line.pts.length).toBeGreaterThan(20);
    expect(world.rail.line.pts.length).toBeLessThan(rail.pts.length / 4);
    expect(world.rail.line.pts[0]).toEqual(rail.pts[0]);
    expect(world.rail.line.pts.at(-1)).toEqual(rail.pts.at(-1));
  });

  it('is a pure function of the seed and appears in the manifest JSON', () => {
    expect(JSON.stringify(buildRail(manifest))).toBe(JSON.stringify(manifest.rail));
    const j = manifestToJSON(manifest);
    expect(j.version).toBe(1);
    expect(j.rail).toMatchObject({ id: 'rl0', name: rail.name, length: rail.length });
    expect(j.rail.stations.map((s) => Object.keys(s))[0]).toEqual(expect.arrayContaining(['id', 'name', 'settlement', 'lat', 'lon', 'x', 'z']));
    expect(j.rail.polyline.pts.length).toBe(rail.pts.length);
    expect(j.rail.polyline.pts[5]).toEqual([rail.pts[5].x, rail.pts[5].z, rail.pts[5].y]);
    expect(j.summary.rail).toMatchObject({ km: Math.round(rail.length / 10) / 100, bridges: rail.bridges.length, crossings: rail.crossings.length });
    expect(JSON.parse(JSON.stringify(j)).rail.bridges).toEqual(rail.bridges);
  });

  it('leaves the rest of the generated world exactly as it was', () => {
    // reference values captured from the generator before the railway existed
    expect(manifest.settlements.length).toBe(70);
    expect(manifest.roads.length).toBe(74);
    expect(hashString(JSON.stringify(manifest.settlements))).toBe(3039795876);
    expect(hashString(JSON.stringify(manifest.roads))).toBe(555393722);
    expect(hashString(JSON.stringify(manifest.rivers))).toBe(2362089811);
    expect(hashString(JSON.stringify(manifest.volcanoes))).toBe(1210974624);
    expect(world.byId.s23).toMatchObject({ name: 'Eleport', x: 220032, z: 81024, lat: -59.356, lon: 21.445, elev: 6.2, roads: ['rd53', 'rd54', 'rd55'] });
    expect(world.byId.s51).toMatchObject({ name: 'Wrenehaven', x: 223872, z: 74880 });
    expect(world.byId.s45).toMatchObject({ name: 'Ulinhaven', x: 240768, z: 79488 });
    expect(world.roadById.rd53).toMatchObject({ a: 's23', b: 's51', name: 'Eleport–Wrenehaven Road', length: 7348 });
    expect(world.roadById.rd53.pts[10]).toEqual({ x: 220710.8, z: 80345.2, y: 4.5 });
    expect(world.roadById.rd55.length).toBe(39561);
    // every resident of Eleport: same ids, names, ages, homes, roles and jobs (the only addition is `rail`)
    const plan = sim.plan('s23');
    const strip = ({ rail: _, ...rest }) => rest;
    expect(plan.residents.length).toBe(481);
    expect(hashString(JSON.stringify(plan.residents.map(strip)))).toBe(3814704317);
    expect([plan.lots.length, plan.streets.length, plan.workplaces.length]).toEqual([200, 76, 13]);
    // car commuters keep their trips to the second: the documented four, and all 66 as a digest
    const day = Math.floor((WORLD_START + tzOf(world.byId.s23.x)) / DAY);
    const want = { 'Zara Bello': ['s23:r312', 631988.6787653134, 'Driving to work at Ulinhaven Pharmacy in Ulinhaven', 666120], 'Quinn Chen': ['s23:r1', 633864.6098999376, 'Driving to work at Wrenehaven Grocer in Wrenehaven', 668093], 'Neville Botha': ['s23:r19', 634773.8598999376, 'Driving to work at Wrenehaven Grocer in Wrenehaven', 666735], 'Vusi Dlamini': ['s23:r11', 634508.6098999376, 'Driving to work at Wrenehaven Grocer in Wrenehaven', 668024] };
    for (const [name, [id, dep, purpose, back]] of Object.entries(want)) {
      const r = plan.residents.find((q) => q.name === name);
      expect(r).toMatchObject({ id, role: 'commuter' });
      expect(r.rail).toBeUndefined();
      const trips = sim.tripsFor(r, day);
      expect(trips.map((t) => [t.dep, t.purpose, t.mode])).toEqual([[dep, purpose, 'drive'], [back, 'Driving home to Eleport', 'drive']]);
    }
    const commuters = plan.residents.filter((r) => r.role === 'commuter');
    expect(commuters.length).toBe(66);
    expect(hashString(JSON.stringify(commuters.map((r) => [r.id, sim.tripsFor(r, day).map((t) => [t.dep, t.purpose, Math.round(t.path.dur * 1000)])])))).toBe(1916207999);
    // riders are drawn only from people who worked from home or are retired
    expect(plan.riders.length).toBeGreaterThan(10);
    for (const r of plan.riders) expect(['home', 'retiree']).toContain(r.role);
  });

  it('copes with a world that has no railway', () => {
    expect(buildRail(manifest, { tries: 0 })).toBeNull();
    const why = [];
    expect(buildRail(manifest, { pair: ['s23', 's45'], why })).toBeNull(); // Eleport–Ulinhaven: the bay is too wide to bridge
    expect(why.join(' ')).toMatch(/bridge|no route/);
    expect(railCandidates(manifest).length).toBeGreaterThan(5);
    const bare = { ...manifest, rail: null };
    const w = new World(bare);
    const s = new WorldSim(w);
    expect(w.rail).toBeNull();
    expect(s.train()).toBeNull();
    expect(s.timetable()).toEqual([]);
    expect(s.station('st0')).toBeNull();
    expect(s.stationNear(220291, 80601)).toBeNull();
    const j = manifestToJSON(bare);
    expect(j.rail).toBeNull();
    expect(j.summary.rail).toBeNull();
    const st = rail.stations[0];
    const c = chunkOf(st.x, st.z);
    const content = chunkContent(w, s, c.i, c.j);
    expect(content.rails).toEqual([]);
    expect(content.stations).toEqual([]);
    expect(s.nearby(st.x, st.z, 600).trains).toEqual([]);
    const plan = s.plan('s23');
    expect(plan.station).toBeNull();
    expect(plan.riders).toEqual([]);
    // without a line nobody rides, and the terrain is the terrain without the trackbed
    const p = railPoint(rail, rail.length / 2);
    expect(w.height(p.x, p.z)).toBe(world.heightNoRail(p.x, p.z));
    expect(describeArea(w, st.x, st.z, { detail: 1, radius: 0 }).rail).toBeNull();
    // a seed whose geography offers no viable pair: the generator simply leaves the railway out
    const none = buildManifest('seed-8');
    expect(none.rail).toBeNull();
    expect(none.settlements.length).toBeGreaterThan(40);
    const w8 = new World(none);
    const s8 = new WorldSim(w8);
    const town = none.settlements.find((q) => !q.remote);
    expect(s8.train()).toBeNull();
    expect(s8.nearby(town.x, town.z, 500).trains).toEqual([]);
    expect(s8.plan(town.id).residents.some((r) => r.rail)).toBe(false);
    expect(manifestToJSON(none).summary.rail).toBeNull();
  });
});

describe('alignment and earthworks', () => {
  for (const [label, w] of [['default line', world], ['a line with a bridge and level crossings', altWorld]]) {
    it(`${label}: gentle curves, gentle gradients, level straight platforms`, () => {
      const r = w.rail;
      const g = railGeometry(w.m.rail);
      let turn = 0;
      let grade = 0;
      for (let i = 1; i < g.n - 1; i++) {
        const h0 = Math.atan2(g.ux[i] - g.ux[i - 1], g.zs[i] - g.zs[i - 1]);
        const h1 = Math.atan2(g.ux[i + 1] - g.ux[i], g.zs[i + 1] - g.zs[i]);
        turn = Math.max(turn, angle(h0, h1) / ((g.cum[i + 1] - g.cum[i - 1]) / 2));
      }
      for (let i = 1; i < g.n; i++) {
        const len = g.cum[i] - g.cum[i - 1];
        expect(len).toBeGreaterThan(8);
        expect(len).toBeLessThan(40);
        grade = Math.max(grade, Math.abs(g.ys[i] - g.ys[i - 1]) / len);
      }
      expect(turn).toBeLessThanOrEqual(1 / MIN_RADIUS); // no kinks: never tighter than a 250 m radius
      expect(grade).toBeLessThanOrEqual(MAX_GRADE);
      expect(r.stats.minRadius).toBeGreaterThanOrEqual(MIN_RADIUS);
      for (const st of r.stations) {
        expect(st.length).toBeGreaterThanOrEqual(120);
        const mid = railPoint(r, st.s);
        expect(dist(mid, st)).toBeLessThan(0.02);
        for (let s = st.s - PLATFORM / 2; s <= st.s + PLATFORM / 2; s += 6) {
          const p = railPoint(r, s);
          expect(p.y).toBe(st.y); // level
          expect(angle(p.heading, st.heading)).toBeLessThan(0.002); // straight
          expect(p.bridge).toBe(false);
          // level ground under the platform itself
          expect(Math.abs(w.height(p.x + Math.cos(st.heading) * st.side * 4.5, p.z - Math.sin(st.heading) * st.side * 4.5) - st.y)).toBeLessThan(1e-6);
        }
        expect(dist(platformSpot(st, 0), st.platform)).toBeLessThan(0.02);
      }
      // well clear of every settlement's streets and of the volcanoes
      for (const p of r.pts) {
        for (const s of w.m.settlements) expect(dist(p, s)).toBeGreaterThan(s.radius + 20);
        for (const v of w.m.volcanoes) expect(dist(p, v)).toBeGreaterThan(v.r);
      }
    });

    it(`${label}: the trackbed is the terrain, except on bridges where the water is left alone`, () => {
      const r = w.rail;
      const g = railGeometry(w.m.rail);
      const info = {};
      let onBridge = 0;
      for (let s = 0; s <= r.length; s += 5) {
        const p = railPoint(r, s);
        // a vertex shared with a bridge segment belongs to the bridge
        const span = r.bridges.find((b) => s >= b.s0 - 1e-6 && s <= b.s1 + 1e-6);
        if (span) {
          onBridge++;
          expect(p.y).toBe(span.y);
          expect(p.y).toBeGreaterThan(span.water + 3);
          if (s > span.s0 + 0.01 && s < span.s1 - 0.01) expect(w.height(p.x, p.z)).toBe(w.heightNoRail(p.x, p.z)); // nothing graded under the deck
        } else {
          info.river = null;
          const e = w.height(p.x, p.z, info);
          expect(Math.abs(e - p.y)).toBeLessThan(1e-6);
          expect(e).toBeGreaterThan(2); // never under water
          expect(info.rail.id).toBe(r.id);
          expect(info.railDist).toBeLessThan(1e-6);
          // the formation is level across its 7 m width, so no river is carved through it
          for (const side of [-1, 1]) expect(Math.abs(w.height(p.x + Math.cos(p.heading) * side * RAIL_HALF, p.z - Math.sin(p.heading) * side * RAIL_HALF) - p.y)).toBeLessThan(0.12);
          expect(w.sample(p.x, p.z).rail.id).toBe(r.id);
        }
      }
      for (const b of r.bridges) {
        expect(b.length).toBeLessThanOrEqual(MAX_BRIDGE);
        expect(b.length).toBeCloseTo(g.cum[b.to] - g.cum[b.from], 1);
        // there really is water (a river channel or the sea) under the middle of it
        let low = Infinity;
        for (let s = b.s0; s <= b.s1; s += 3) {
          const p = railPoint(r, s);
          low = Math.min(low, w.height(p.x, p.z));
        }
        expect(low).toBeLessThan(b.y - 3);
      }
      expect(onBridge > 0).toBe(r.bridges.length > 0);
      // terrain away from the line is untouched
      const p = railPoint(r, r.length / 2);
      const far = { x: p.x + Math.cos(p.heading) * 60, z: p.z - Math.sin(p.heading) * 60 };
      expect(w.height(far.x, far.z)).toBe(w.heightNoRail(far.x, far.z));
    });
  }

  it('marks a level crossing where the line meets a road, at the road\'s own height', () => {
    expect(altRail.bridges.length).toBeGreaterThanOrEqual(1);
    expect(altRail.crossings.length).toBeGreaterThanOrEqual(1);
    for (const c of altWorld.rail.crossings) {
      const road = altWorld.roadById[c.road];
      expect(road).toBeTruthy();
      const p = railPoint(altRail, c.s);
      expect(dist(p, c)).toBeLessThan(0.05);
      // the road's own profile at that point: its nearest vertex is within half a segment
      const near = road.pts.reduce((best, q) => (dist(q, c) < dist(best, c) ? q : best), road.pts[0]);
      expect(dist(near, c)).toBeLessThan(60);
      expect(Math.abs(near.y - c.y)).toBeLessThan(1.6);
      expect(Math.abs(altWorld.height(c.x, c.z) - c.y)).toBeLessThan(0.02);
      // not a skewed crossing, and not on a bridge or a platform
      expect(Math.abs(Math.sin(c.heading - c.roadHeading))).toBeGreaterThan(0.2);
      expect(altRail.bridges.some((b) => c.s > b.s0 && c.s < b.s1)).toBe(false);
      expect(c.s).toBeGreaterThan(200);
      expect(c.s).toBeLessThan(altRail.length - 200);
    }
    // a road the player draws across the default line becomes a crossing too
    const p = railPoint(rail, rail.length * 0.4);
    const n = { x: Math.cos(p.heading), z: -Math.sin(p.heading) };
    const res = addRoad(world, emptyOverlay(), [{ x: p.x - n.x * 150, z: p.z - n.z * 150 }, { x: p.x + n.x * 150, z: p.z + n.z * 150 }]);
    const edited = new World(manifest, res.overlay);
    const made = edited.rail.crossings.filter((c) => c.edited);
    expect(made.length).toBe(1);
    expect(made[0].road).toBe(res.road.id);
    expect(Math.abs(made[0].s - rail.length * 0.4)).toBeLessThan(80); // the ends of a drawn road may snap to what is nearby
    expect(world.rail.crossings.some((c) => c.edited)).toBe(false);
    expect(edited.height(p.x, p.z)).toBeCloseTo(p.y, 6); // the trackbed stays put under the new road
    expect(JSON.stringify(edited.rail.pts)).toBe(JSON.stringify(rail.pts));
  });
});

describe('rail in chunks', () => {
  const ids = [...new Set(chunksAlong(rail))].map((id) => id.split(',').map(Number));
  // every chunk the line touches, plus their neighbours (corner cuts)
  const all = new Map();
  for (const [i, j] of ids) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) all.set(`${i + di},${j + dj}`, [i + di, j + dj]);
  const contents = new Map([...all].map(([id, [i, j]]) => [id, chunkContent(world, sim, i, j)]));

  it('gives each chunk its pieces, meeting exactly at the edges and covering the whole line once', () => {
    const pieces = [];
    for (const c of contents.values()) for (const r of c.rails) {
      expect(r.id).toBe('rl0');
      expect(typeof r.bridge).toBe('boolean');
      for (const p of r.pts) {
        expect(p.x).toBeGreaterThanOrEqual(c.x0);
        expect(p.x).toBeLessThanOrEqual(c.x0 + CHUNK);
        expect(p.z).toBeGreaterThanOrEqual(c.z0);
        expect(p.z).toBeLessThanOrEqual(c.z0 + CHUNK);
      }
      pieces.push(r);
    }
    const holding = new Set([...contents.values()].filter((c) => c.rails.length).map((c) => c.id));
    for (const [i, j] of ids) expect(holding.has(tileId(LEVEL, i, j))).toBe(true);
    expect(holding.size).toBe(railSummary(rail).chunks);
    pieces.sort((a, b) => a.s0 - b.s0);
    let total = 0;
    pieces.forEach((r, k) => {
      for (let q = 1; q < r.pts.length; q++) total += Math.hypot(r.pts[q].x - r.pts[q - 1].x, r.pts[q].z - r.pts[q - 1].z);
      if (!k) return;
      const end = pieces[k - 1].pts.at(-1);
      // bit-identical joins: both chunks computed the same cut point
      expect([wrapX(r.pts[0].x), r.pts[0].z, r.pts[0].y]).toEqual([wrapX(end.x), end.z, end.y]);
    });
    expect(pieces[0].s0).toBe(0);
    expect(pieces[0].pts[0]).toMatchObject({ z: rail.pts[0].z, y: rail.pts[0].y });
    expect(pieces.at(-1).pts.at(-1)).toMatchObject({ z: rail.pts.at(-1).z, y: rail.pts.at(-1).y });
    expect(total).toBeCloseTo(rail.length, 1);
    expect(pieces.length).toBeGreaterThanOrEqual(ids.length);
  });

  it('is identical whatever order the chunks are loaded in', () => {
    const w2 = new World(manifest);
    const s2 = new WorldSim(w2);
    const pick = (c) => JSON.stringify([c.rails, c.stations, c.crossings, c.trails, c.trees.length, c.lots.length]);
    for (const [id, [i, j]] of [...all].reverse().filter((_, k) => k % 3 === 0)) expect(pick(chunkContent(w2, s2, i, j))).toBe(pick(contents.get(id)));
  });

  it('puts each station and its footpath in the chunks, and keeps trees and buildings off the track', () => {
    const owners = {};
    let footpaths = 0;
    const info = {};
    for (const c of contents.values()) {
      for (const st of c.stations) {
        owners[st.id] = (owners[st.id] ?? 0) + 1;
        expect(c.id).toBe(chunkId(st.x, st.z));
        expect(st).toMatchObject({ name: world.rail.stationById[st.id].name, length: PLATFORM });
        expect(Math.abs(st.side)).toBe(1);
        expect(Number.isFinite(st.heading) && Number.isFinite(st.y)).toBe(true);
      }
      footpaths += c.trails.filter((t) => t.kind === 'footpath').length;
      for (const t of c.trees) {
        info.rail = null;
        world.height(t.x, t.z, info);
        if (info.rail) expect(info.railDist).toBeGreaterThanOrEqual(12);
        for (const st of rail.stations) {
          const al = dx(st.x, t.x) * Math.sin(st.heading) + (t.z - st.z) * Math.cos(st.heading);
          const off = Math.abs(dx(st.x, t.x) * Math.cos(st.heading) - (t.z - st.z) * Math.sin(st.heading));
          if (Math.abs(al) < PLATFORM / 2) expect(off).toBeGreaterThan(14);
        }
      }
      for (const l of c.lots) {
        info.rail = null;
        world.height(l.x, l.z, info);
        expect(info.rail ?? null).toBeNull(); // no building within 26 m of the centreline
      }
    }
    expect(owners).toEqual({ st0: 1, st1: 1 });
    expect(footpaths).toBeGreaterThanOrEqual(2);
    // the footpath joins the street network to a `station` node the walk router can reach
    for (const st of rail.stations) {
      const plan = sim.plan(st.settlement);
      const fp = plan.footpaths[0];
      expect(fp).toMatchObject({ kind: 'footpath', station: st.id });
      const node = plan.nodes[plan.station.node];
      expect(node).toMatchObject({ station: st.id, x: st.entrance.x, z: st.entrance.z });
      expect(fp.pts[0]).toEqual({ x: plan.nodes[plan.station.street].x, z: plan.nodes[plan.station.street].z });
      expect(dist(fp.pts.at(-1), st.platform)).toBeLessThan(0.01);
      expect(dist(fp.pts[0], fp.pts[1])).toBeLessThan(450); // walking distance
      for (let f = 0; f <= 1; f += 0.05) expect(world.height(fp.pts[0].x + dx(fp.pts[0].x, fp.pts[1].x) * f, fp.pts[0].z + (fp.pts[1].z - fp.pts[0].z) * f)).toBeGreaterThan(0.8);
    }
    // and the area description used by the CLI lists the same things
    const st = rail.stations[0];
    const area = describeArea(world, st.x, st.z, { detail: 1, radius: 0 });
    expect(area.rail.stations.map((s) => s.name)).toEqual(['Eleport Station', 'Wrenehaven Station']);
    expect(area.center.rail).toBe('rl0');
    expect(area.chunks[0].stations.map((s) => s.id)).toEqual(['st0']);
    expect(area.chunks[0].rails.length).toBeGreaterThan(0);
    expect(area.chunks[0].trails.some((t) => t.id === 's23:fp0')).toBe(true);
  });
});

describe('the train', () => {
  const kin = railKinematics(rail);
  const day = Math.floor((WORLD_START + kin.tz) / DAY);
  const runs = timetable(rail, day);

  it('runs to a timetable: out and back all day, parked overnight', () => {
    expect(runs.length).toBe(kin.runs);
    expect(runs.length % 2).toBe(0);
    expect(runs[0]).toMatchObject({ from: 'st0', to: 'st1', dir: 1, time: '05:30' });
    expect(runs[1]).toMatchObject({ from: 'st1', to: 'st0', dir: -1 });
    expect(runs[1].time).toMatch(/^\d\d:\d[05]$/);
    for (let n = 1; n < runs.length; n++) {
      // the set needs time to turn round at each terminal
      expect(runs[n].dep - runs[n - 1].arr).toBeGreaterThanOrEqual(TRAIN.turn);
      expect(runs[n].from).toBe(runs[n - 1].to);
    }
    expect(runs.at(-1).arr - (day * DAY - kin.tz)).toBeLessThanOrEqual(23.5 * 3600 + 1);
    // overnight the set stands at station 0 with its doors shut
    for (const t of [runs[0].dep - 3 * 3600, runs.at(-1).arr + 1800]) {
      const s = trainState(rail, t);
      expect(s).toMatchObject({ moving: false, speed: 0, standingAt: 'st0', doorsOpen: false, inService: false, dir: 1 });
      expect(s.activity).toMatch(/^Stabled at Eleport Station until the 05:30$/);
      expect(dist(s, rail.stations[0])).toBeLessThan(0.05);
    }
    expect(sim.timetable(day)).toBe(runs);
  });

  it('accelerates, cruises, brakes to a stand at the platform, dwells, and comes back', () => {
    const [out, back] = [runs[20], runs[21]];
    let prev = trainState(rail, out.dep - 1);
    let vmax = 0;
    let stoodAt1 = 0;
    const dt = 0.5;
    for (let t = out.dep - 1 + dt; t <= back.arr + 30; t += dt) {
      const s = trainState(rail, t);
      vmax = Math.max(vmax, s.speed);
      expect(s.speed).toBeLessThanOrEqual(TRAIN.vmax + 1e-9);
      expect(Math.abs(s.speed - prev.speed) / dt).toBeLessThanOrEqual(TRAIN.brake + 1e-6);
      expect(s.speed > prev.speed ? (s.speed - prev.speed) / dt : 0).toBeLessThanOrEqual(TRAIN.accel + 1e-6);
      // it moves as fast as it says, along the line, never jumping
      expect(Math.abs(Math.abs(s.s - prev.s) - ((s.speed + prev.speed) / 2) * dt)).toBeLessThan(0.06);
      expect(s.moving).toBe((t >= out.dep && t < out.arr) || (t >= back.dep && t < back.arr));
      if (t > out.arr && t < back.dep) {
        stoodAt1 += dt;
        expect(s).toMatchObject({ speed: 0, standingAt: 'st1', dwelling: true, dir: -1, from: 'st1', to: 'st0', departsAt: back.dep });
        expect(dist(s, rail.stations[1])).toBeLessThan(1); // stops at the platform centre
        expect(s.doorsOpen).toBe(t >= out.arr + 4 && t < back.dep - 8);
      }
      if (s.moving) {
        expect(s.dir).toBe(t < out.arr ? 1 : -1);
        expect(s.to).toBe(t < out.arr ? 'st1' : 'st0');
        expect(s.eta).toBeCloseTo((t < out.arr ? out.arr : back.arr) - t, 6);
        expect(s.progress).toBeGreaterThanOrEqual(0);
        expect(s.progress).toBeLessThanOrEqual(1);
        expect(s.doorsOpen).toBe(false);
      }
      prev = s;
    }
    expect(vmax).toBeCloseTo(TRAIN.vmax, 3); // reaches line speed
    expect(stoodAt1).toBeGreaterThanOrEqual(TRAIN.turn - 1);
    const home = trainState(rail, back.arr + 10);
    expect(home).toMatchObject({ moving: false, standingAt: 'st0', dir: 1 });
    expect(dist(home, rail.stations[0])).toBeLessThan(1);
    expect(trainState(rail, out.dep + 60)).toMatchObject({ id: 'train:rl0', lineName: rail.name, from: 'st0', to: 'st1', fromName: 'Eleport Station', toName: 'Wrenehaven Station', destinationName: 'Wrenehaven', nextStop: { id: 'st1', name: 'Wrenehaven Station' } });
    expect(trainState(rail, out.dep + 60).activity).toMatch(/^To Wrenehaven — next stop Wrenehaven Station, \d+ min$/);
    // slower through the tightest curve than on the straight
    expect(Math.min(...Array.from({ length: 200 }, (_, q) => trainState(rail, out.dep + 40 + q).speed))).toBeLessThan(TRAIN.vmax);
  });

  it('keeps its cars coupled on the centreline, following the curves, facing the way it is going', () => {
    const g = railGeometry(manifest.rail);
    const offLine = (p) => {
      let best = Infinity;
      for (let i = Math.max(0, p.seg - 3); i < Math.min(g.n - 1, p.seg + 4); i++) {
        const ax = g.ux[i];
        const az = g.zs[i];
        const ex = g.ux[i + 1] - ax;
        const ez = g.zs[i + 1] - az;
        const px = ax + dx(ax, p.x) - ax;
        const t = Math.max(0, Math.min(1, (px * ex + (p.z - az) * ez) / (ex * ex + ez * ez)));
        best = Math.min(best, Math.hypot(px - ex * t, p.z - az - ez * t));
      }
      return best;
    };
    let curved = 0;
    for (const run of [runs[20], runs[21]]) for (let t = run.dep + 3; t < run.arr - 3; t += 1.7) {
      const s = trainState(rail, t);
      const before = trainState(rail, t - 0.5);
      const after = trainState(rail, t + 0.5);
      expect(s.cars.length).toBeGreaterThanOrEqual(2);
      expect(s.cars.map((c) => c.kind)).toEqual(['power', 'coach', 'cab']);
      expect(s.cars.filter((c) => c.lead).map((c) => c.index)).toEqual([s.lead]);
      expect(s.lead).toBe(run.dir > 0 ? 0 : s.cars.length - 1); // push-pull: the power car leads out, the cab car leads back
      s.cars.forEach((c, k) => {
        // both bogies are exactly on the centreline, 14 m apart along the track; the body's centre is the middle of that chord
        const front = railPoint(rail, c.s + TRAIN.bogie / 2);
        const rear = railPoint(rail, c.s - TRAIN.bogie / 2);
        expect(dist(c, { x: rear.x + dx(rear.x, front.x) / 2, z: (front.z + rear.z) / 2 })).toBeLessThan(1e-6);
        expect(offLine({ ...c, seg: railPoint(rail, c.s).seg })).toBeLessThan(0.3); // so it is off the line only by the chord's sag
        expect(Math.abs(c.y - railPoint(rail, c.s).y)).toBeLessThan(0.05);
        if (k) {
          expect(s.cars[k - 1].s - c.s).toBeCloseTo(TRAIN.carLength + TRAIN.gap, 9); // spacing along the track
          expect(Math.abs(dist(s.cars[k - 1], c) - (TRAIN.carLength + TRAIN.gap))).toBeLessThan(0.05);
        }
        // every car points the way the train is going, along the local tangent
        const tan = railPoint(rail, c.s).heading + (run.dir > 0 ? 0 : Math.PI);
        expect(angle(c.heading, tan)).toBeLessThan(0.05);
        expect(angle(c.axis, railPoint(rail, c.s).heading)).toBeLessThan(0.05);
        expect(Math.abs(c.pitch)).toBeLessThan(MAX_GRADE + 0.002);
      });
      if (s.speed > 5) {
        const moved = Math.atan2(dx(before.x, after.x), after.z - before.z);
        expect(angle(s.heading, moved)).toBeLessThan(0.02);
        if (angle(s.cars[0].heading, s.cars[2].heading) > 0.02) curved++;
      }
    }
    expect(curved).toBeGreaterThan(10); // the cars really do bend round curves
  });

  it('is available with nothing loaded, and loading chunks changes nothing', () => {
    const w2 = new World(manifest);
    const s2 = new WorldSim(w2, { t: runs[30].dep + 100 });
    const before = JSON.stringify(s2.train());
    expect(w2.plans.size).toBe(0); // no settlement plan, no chunk: just the clock
    const p = s2.train();
    const c = chunkOf(p.x, p.z);
    for (const [di, dj] of [[0, 0], [1, 0], [0, -1], [-1, 1]]) chunkContent(w2, s2, c.i + di, c.j + dj);
    expect(JSON.stringify(s2.train())).toBe(before);
    expect(before).toBe(JSON.stringify(trainState(rail, runs[30].dep + 100)));
    expect(JSON.stringify(sim.train(runs[30].dep + 100))).toBe(before);
  });

  it('is listed by nearby() only when in range, and keeps its id across chunk boundaries', () => {
    const s2 = new WorldSim(world, { t: runs[30].dep + 60 });
    const seen = new Set();
    const chunks = new Set();
    const legacy = { people: [], vehicles: [], boats: [], herds: [] }; // a caller written before the railway
    for (let n = 0; n < 60; n++) {
      const tr = s2.train();
      const near = s2.nearby(tr.x, tr.z, 400);
      expect(near.trains.length).toBe(1);
      expect(near.trains[0]).toMatchObject({ id: 'train:rl0', kind: 'train', x: tr.x, z: tr.z });
      expect(Array.isArray(near.trains[0].passengers)).toBe(true);
      seen.add(near.trains[0].id);
      chunks.add(chunkId(tr.x, tr.z));
      const p = railPoint(rail, tr.s);
      const away = { x: tr.x + Math.cos(p.heading) * 900, z: tr.z - Math.sin(p.heading) * 900 };
      expect(s2.nearby(away.x, away.z, 400).trains).toEqual([]);
      const old = s2.nearby(tr.x, tr.z, 400, legacy);
      expect(old).toBe(legacy);
      expect(old.trains.length).toBe(1);
      s2.advance(3);
    }
    expect([...seen]).toEqual(['train:rl0']);
    expect(chunks.size).toBeGreaterThan(5);
    expect(s2.nearby(rail.stations[0].x + 30000, rail.stations[0].z, 800).trains).toEqual([]);
  });

  it('shows the same departures on the station board as the train then runs', () => {
    const t = runs[20].dep - 700;
    for (const st of rail.stations) {
      const board = sim.station(st.id, t, 5);
      expect(board).toMatchObject({ id: st.id, name: st.name, settlement: st.settlement, town: st.town, lineName: rail.name });
      expect(board.departures.length).toBe(5);
      expect(board.local).toBe(t + tzOf(st.x));
      const other = rail.stations.find((q) => q.id !== st.id);
      let last = t;
      for (const d of board.departures) {
        expect(d.t).toBeGreaterThanOrEqual(last);
        last = d.t;
        expect(d).toMatchObject({ from: st.id, to: other.id, toName: other.town, destinationName: other.town });
        expect(d.time).toMatch(/^\d\d:\d[05]$/); // round times on the station's own clock
        expect(d.local).toBe((((d.t + tzOf(st.x)) % DAY) + DAY) % DAY);
        expect(d.local % 300).toBe(0);
        expect(trainState(rail, d.t - 1)).toMatchObject({ moving: false, standingAt: st.id, doorsOpen: false, departsAt: d.t });
        expect(trainState(rail, d.t - 30)).toMatchObject({ standingAt: st.id, doorsOpen: true });
        expect(trainState(rail, d.t + 1)).toMatchObject({ moving: true, from: st.id, to: other.id, arrivesAt: d.arrives });
        expect(trainState(rail, d.arrives + 1)).toMatchObject({ moving: false, standingAt: other.id });
      }
      expect(departures(rail, st.id, t, 5)).toEqual(board.departures);
      expect(sim.stationNear(st.x + 20, st.z - 20).id).toBe(st.id);
      expect(sim.station(st.name, t).id).toBe(st.id);
    }
    expect(sim.stationNear(rail.stations[0].x + 2000, rail.stations[0].z)).toBeNull();
    const board = sim.station('st0', runs[20].dep - 20);
    expect(board.train).toMatchObject({ id: 'train:rl0', here: true, doorsOpen: true, eta: 0 });
    expect(sim.station('st1', runs[20].dep + 60).train).toMatchObject({ here: false, eta: runs[20].arr - runs[20].dep - 60 });
  });
});

describe('passengers', () => {
  it('a rail commuter walks to the station, waits, boards, rides, alights and walks to work — and home again', () => {
    const { r, plan, home, day } = rider('Daniel Abbott');
    expect(r).toMatchObject({ id: 's23:r6', role: 'home', rail: { kind: 'commute', from: 'st0', to: 'st1', toSettlement: 's51' } });
    const tz = tzOf(home.x);
    const trips = sim.tripsFor(r, day);
    expect(trips.map((t) => t.mode)).toEqual(['rail', 'rail']);
    expect(trips[0].rail.time).toBe('07:10');
    expect(trips[0].purpose).toMatch(/^Taking the train to work at .+ in Wrenehaven$/);
    expect(trips[1].purpose).toBe('Taking the train home to Eleport');
    expect(sim.tripsFor(r, day + 5)).toSatisfy((list) => list.every((t) => !t.rail)); // not at the weekend
    const target = sim.plan('s51');
    for (const [k, tr] of trips.entries()) {
      const R = tr.rail;
      const [pa, pb] = k ? [target, plan] : [plan, target];
      expect(R.stages.map((q) => q.stage)).toEqual(['walk-to-station', 'wait', 'board', 'ride', 'alight', 'walk-from-station']);
      for (let q = 1; q < R.stages.length; q++) expect(R.stages[q].at).toBe(R.stages[q - 1].end);
      expect(R.stages[0].at).toBe(tr.dep);
      expect(R.stages.at(-1).end).toBeCloseTo(tr.dep + tr.path.dur, 6);
      // on the platform a few minutes early; aboard before the train leaves; off after it has stopped
      expect(R.depWorld + tz - R.t1).toBeGreaterThanOrEqual(180);
      expect(R.depWorld + tz - R.t1).toBeLessThanOrEqual(720);
      expect(R.t2 - R.t1).toBeGreaterThanOrEqual(30); // there to see the doors open
      expect(R.t3).toBeLessThanOrEqual(R.depWorld + tz - 15);
      expect(R.t6).toBeGreaterThan(R.arrWorld + tz);
      // the walks use the street network and the station footpath node
      const nodeA = pa.nodes[pa.station.node];
      const nodeB = pb.nodes[pb.station.node];
      expect(R.walkA.pts.at(-2)).toMatchObject({ x: nodeA.x, z: nodeA.z });
      expect(R.walkB.pts[1]).toMatchObject({ x: nodeB.x, z: nodeB.z });
      expect(dist(R.walkA.pts.at(-1), R.waitA)).toBe(0);
      expect(dist(R.walkB.pts[0], R.waitB)).toBe(0);
      expect(Math.abs(dist(R.waitA, R.from) - Math.hypot(4.5, dx(R.from.x, R.waitA.x) * Math.sin(R.from.heading) + (R.waitA.z - R.from.z) * Math.cos(R.from.heading)))).toBeLessThan(0.01); // 4.5 m from the track: on the platform
      // follow the whole journey second by second
      const seenStages = [];
      const acts = new Set();
      let prev = null;
      for (let tl = tr.dep; tl < tr.dep + tr.path.dur; tl += 1) {
        const s = sim.stateOf(r, tl - tz);
        if (seenStages.at(-1) !== s.stage) seenStages.push(s.stage);
        acts.add(s.activity.replace(/\d+ min|arriving/, 'N'));
        expect(s.trip).toBe(tr);
        expect(['walk', 'wait', 'train']).toContain(s.mode);
        expect(s.mode).toBe({ wait: 'wait', ride: 'train' }[s.stage] ?? 'walk');
        expect(s.progress).toBeCloseTo((tl - tr.dep) / tr.path.dur, 9);
        const train = sim.train(tl - tz);
        if (s.stage === 'ride') {
          expect(s).toMatchObject({ aboard: 'train:rl0', train: 'train:rl0', visible: false, moving: train.moving, seat: { car: R.car } });
          expect(dist(s, train.cars[R.car])).toBeLessThan(TRAIN.carLength / 2 + 0.5); // in their carriage
          expect(dist(s, train)).toBeLessThan(TRAIN.carLength * 2);
        } else {
          expect(s).toMatchObject({ aboard: null, visible: true });
          if (s.stage === 'wait' || s.stage === 'board') expect(s.station).toBe(R.from.id);
          if (s.stage === 'wait') expect(s).toMatchObject({ moving: false, x: R.waitA.x, z: R.waitA.z });
          if (s.stage === 'board' || s.stage === 'alight') expect(train).toMatchObject({ moving: false, doorsOpen: true, standingAt: s.station });
        }
        if (prev) {
          const step = dist(prev, s);
          expect(step).toBeLessThanOrEqual(s.stage === 'ride' ? TRAIN.vmax * 1.01 : s.stage.startsWith('walk') && prev.stage === s.stage ? SPEED.walk + 0.01 : 3);
        }
        prev = s;
      }
      expect(seenStages).toEqual(['walk-to-station', 'wait', 'board', 'ride', 'alight', 'walk-from-station']);
      expect([...acts]).toEqual([
        `Walking to ${R.from.name}`, `Waiting for the ${R.time} to ${R.to.town}`, `Boarding the ${R.time} to ${R.to.town}`,
        `On the train to ${R.to.town} — next stop ${R.to.name}, N`, `On the train — arrived at ${R.to.name}`, `Getting off at ${R.to.name}`, k ? 'Walking home' : expect.stringMatching(/^Walking to work at /),
      ]);
      // ends at the door they were going to, and stays there
      const door = (k ? plan.lots[r.home] : target.lots[target.workplaces[r.rail.slot % target.workplaces.length]]).door;
      expect(dist(sim.stateOf(r, tr.dep + tr.path.dur - tz - 0.01), door)).toBeLessThan(0.05);
      const start = (k ? target.lots[target.workplaces[r.rail.slot % target.workplaces.length]] : plan.lots[r.home]).door;
      expect(dist(sim.stateOf(r, tr.dep - tz), start)).toBeLessThan(0.01);
      const after = sim.stateOf(r, tr.dep + tr.path.dur - tz + 60);
      expect(after).toMatchObject({ moving: false, trip: null, activity: k ? 'At home' : `At ${tr.to}` });
      expect(dist(after, door)).toBeLessThan(0.05);
    }
    // the inspector's plan lists every stage with its time and state
    const mid = trips[0].rail.depWorld + 100;
    const info = sim.info(r, mid);
    expect(info).toMatchObject({ role: 'Commutes by train to Wrenehaven', mode: 'train', stage: 'ride', train: 'train:rl0', aboard: 'train:rl0', visible: false, rail: { kind: 'commute', fromName: 'Eleport Station', toName: 'Wrenehaven Station' } });
    expect(info.work).toMatch(/, Wrenehaven$/);
    expect(info.plan.map((p) => p.stage)).toEqual([...trips[0].rail.stages, ...trips[1].rail.stages].map((q) => q.stage));
    expect(info.plan.map((p) => p.state)).toEqual(['done', 'done', 'done', 'now', ...Array(8).fill('later')]);
    expect(info.plan[1]).toMatchObject({ text: 'Waiting for the 07:10 to Wrenehaven', mode: 'wait', train: 'train:rl0' });
    for (let q = 1; q < info.plan.length; q++) expect(info.plan[q].at).toBeGreaterThanOrEqual(info.plan[q - 1].at);
    expect(info.route.length).toBeGreaterThan(40);
    // nearby(): a rider is a passenger of the train, not a pedestrian in a field; a waiting one is on the platform
    const s2 = new WorldSim(world, { t: mid });
    const tr = s2.train();
    const near = s2.nearby(tr.x, tr.z, 500);
    expect(near.trains[0].passengers.map((p) => p.id)).toContain(r.id);
    expect(near.people.map((p) => p.id)).not.toContain(r.id);
    const pass = near.trains[0].passengers.find((p) => p.id === r.id);
    expect(pass).toMatchObject({ name: 'Daniel Abbott', car: trips[0].rail.car });
    expect(dist(pass, tr.cars[pass.car])).toBeLessThan(11);
    s2.t = (trips[0].rail.t1 + trips[0].rail.t2) / 2 - tz;
    const waiting = s2.nearby(rail.stations[0].x, rail.stations[0].z, 300);
    expect(waiting.people.find((p) => p.id === r.id)).toMatchObject({ mode: 'wait', stage: 'wait', activity: 'Waiting for the 07:10 to Wrenehaven' });
    expect(s2.station('st0').waiting).toContainEqual({ id: r.id, name: r.name, to: 'Wrenehaven', time: '07:10' });
    expect(s2.station('st1').waiting.map((q) => q.id)).not.toContain(r.id);
  });

  it('carries people both ways, and a day out by train always comes home by train', () => {
    // a commuter from the village end
    const { r, day } = rider('Dorothy Gupta');
    expect(r).toMatchObject({ id: 's51:r5', rail: { kind: 'commute', from: 'st1', to: 'st0' } });
    const trips = sim.tripsFor(r, day);
    expect(trips.map((t) => [t.rail.from.id, t.rail.to.id])).toEqual([['st1', 'st0'], ['st0', 'st1']]);
    expect(sim.info(r).role).toBe('Commutes by train to Eleport');
    // outings: over a month, every going has its coming home, later the same day, and bad weather cancels both
    const plan = sim.plan('s23');
    const outers = plan.riders.filter((q) => q.rail.kind === 'outing');
    expect(outers.length).toBeGreaterThan(2);
    let outings = 0;
    let example = null;
    for (const o of outers) {
      expect(o.role).toBe('retiree');
      for (let d = day; d < day + 30; d++) {
        const list = sim.tripsFor(o, d);
        const rides = list.filter((t) => t.rail);
        if (!rides.length) continue;
        outings++;
        example ??= { o, d, going: rides[0] };
        expect(rides.length).toBe(2);
        expect(list.length).toBe(2);
        expect([rides[0].rail.from.id, rides[0].rail.to.id, rides[1].rail.from.id, rides[1].rail.to.id]).toEqual(['st0', 'st1', 'st1', 'st0']);
        expect(rides[1].dep).toBeGreaterThan(rides[0].dep + rides[0].path.dur + 3000);
        expect(rides[1].to).toBe('home');
        expect(rides[1].dep + rides[1].path.dur).toBeLessThan((d + 1) * DAY);
      }
    }
    expect(outings).toBeGreaterThan(10);
    // force a storm before that outing: the whole day out is put off — nobody is left at the far end
    const w2 = new World(manifest);
    const s2 = new WorldSim(w2, { t: example.going.rail.depWorld - 900 - 800 });
    const o2 = s2.resident(example.o.id);
    const home = s2.plan('s23').lots[o2.home];
    s2.forceStorm(home.x, home.z);
    const stormy = s2.tripsFor(o2, example.d);
    expect(stormy.filter((t) => t.rail)).toEqual([]);
    expect(stormy).toHaveLength(1);
    expect(stormy[0]).toMatchObject({ skipped: true });
    expect(stormy[0].purpose).toMatch(/^Stayed in — (rain|storm) put off a day out in Wrenehaven$/);
    // a storm that arrives once they are out changes nothing: they still ride home
    const s3 = new WorldSim(new World(manifest), { t: example.going.rail.arrWorld + 600 });
    const o3 = s3.resident(example.o.id);
    s3.forceStorm(rail.stations[1].x, rail.stations[1].z);
    expect(s3.tripsFor(o3, example.d).filter((t) => t.rail).length).toBe(2);
  });

  it('resumes exactly after a save made with the train between stations and a passenger aboard', () => {
    const { r, home, day } = rider('Daniel Abbott');
    const tz = tzOf(home.x);
    const tr = sim.tripsFor(r, day)[0];
    const live = new WorldSim(world, { t: tr.rail.depWorld + 140 });
    expect(live.train()).toMatchObject({ moving: true, from: 'st0', to: 'st1' });
    expect(live.train().progress).toBeGreaterThan(0.3);
    expect(live.train().progress).toBeLessThan(0.7);
    expect(live.stateOf(r)).toMatchObject({ stage: 'ride', aboard: 'train:rl0' });
    const saved = JSON.parse(JSON.stringify(live.serialize()));
    // nothing new is stored: the clock is enough
    expect(Object.keys(saved)).toEqual(['version', 't', 'forced']);
    expect(saved.version).toBe(1);
    const w2 = new World(buildRailless());
    const again = new WorldSim(w2, saved);
    const r2 = again.resident(r.id);
    const pick = (s) => JSON.stringify({ ...s, trip: null });
    expect(JSON.stringify(again.train())).toBe(JSON.stringify(live.train()));
    expect(pick(again.stateOf(r2))).toBe(pick(live.stateOf(r)));
    expect(again.info(r2).plan).toEqual(live.info(r).plan);
    // carry on: the train reaches the station, the passenger gets off and walks on to work
    let stage = 'ride';
    const order = ['ride'];
    let arrived = null;
    for (let n = 0; n < 2000 && again.stateOf(r2).trip; n++) {
      again.advance(2);
      const s = again.stateOf(r2);
      if (s.stage && s.stage !== stage) order.push((stage = s.stage));
      if (!arrived && !again.train().moving) arrived = { t: again.t, train: again.train(), s };
    }
    expect(order).toEqual(['ride', 'alight', 'walk-from-station']);
    expect(arrived.train).toMatchObject({ standingAt: 'st1', speed: 0 });
    expect(dist(arrived.train, rail.stations[1])).toBeLessThan(1);
    expect(arrived.t).toBeGreaterThanOrEqual(tr.rail.arrWorld);
    expect(arrived.t).toBeLessThan(tr.rail.arrWorld + 2.01);
    expect(arrived.s).toMatchObject({ stage: 'ride', aboard: 'train:rl0' }); // still aboard as it stops
    const end = again.stateOf(r2);
    const target = again.plan('s51');
    expect(end).toMatchObject({ moving: false, trip: null });
    expect(end.activity).toBe(`At ${tr.to}`);
    expect(dist(end, target.lots[target.workplaces[r.rail.slot % target.workplaces.length]].door)).toBeLessThan(0.05);
    expect(again.t + tz).toBeGreaterThanOrEqual(tr.dep + tr.path.dur);
    expect(again.t + tz).toBeLessThan(tr.dep + tr.path.dur + 2.01);
    // and the uninterrupted simulation agrees to the last digit
    expect(pick(new WorldSim(world, { t: again.t }).stateOf(r))).toBe(pick(end));
  });
});

/** A manifest rebuilt from nothing but the seed, as a reload would. */
function buildRailless() {
  return buildManifest(SEED);
}

describe('the CLI reports the railway', () => {
  it('writes the same rail section as the app, and finds a station by name', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'uniseed-rail-'));
    const report = run(['--seed', SEED, '--out', out, '--place', 'Eleport Station', '--detail', '1', '--radius', '0']);
    const written = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
    expect(written.rail).toEqual(JSON.parse(JSON.stringify(manifestToJSON(manifest).rail)));
    expect(report.summary.rail).toMatchObject({ name: 'Eleport–Wrenehaven Railway', stations: ['Eleport Station', 'Wrenehaven Station'], km: 6.66, bridges: 0, crossings: 0, firstDepartures: { st0: '05:30', st1: '05:50' } });
    expect(report.rail).toBe('Eleport–Wrenehaven Railway: Eleport Station – Wrenehaven Station, 6.66 km, 0 bridges, 0 level crossings');
    const st = rail.stations[0];
    expect(report.area.chunks).toEqual([tileId(LEVEL, Math.floor(st.x / CHUNK), Math.floor((st.z + W / 2) / CHUNK))]);
    const area = JSON.parse(fs.readFileSync(path.join(out, report.files.find((f) => f.startsWith('area-') && f.endsWith('.json'))), 'utf8'));
    expect(area).toEqual(JSON.parse(JSON.stringify(describeArea(world, st.x, st.z, { detail: 1, radius: 0 }))));
    expect(area.chunks[0].stations[0]).toMatchObject({ id: 'st0', name: 'Eleport Station' });
    expect(area.chunks[0].rails[0].pts.length).toBeGreaterThan(1);
    fs.rmSync(out, { recursive: true, force: true });
  });
});
