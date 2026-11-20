import { describe, it, expect, beforeAll } from 'vitest';
import { generateRegion, validateRegion, HAZARD_RADIUS } from '../src/engine/region.js';
import { Simulation } from '../src/engine/sim.js';
import { findPath, component } from '../src/engine/graph.js';
import { heightAt } from '../src/engine/terrain.js';
import { hashString } from '../src/engine/rng.js';
import { DAY, hm, TICK_SECONDS, WALK_SPEED } from '../src/engine/constants.js';
import { SPECIES } from '../src/engine/animals.js';
import { segIndex } from '../src/engine/vehicles.js';

const SEED = 'maple-green-421';
const strip = (sim) => JSON.stringify({ ...sim.serialize(), savedAt: null });
const hashHeights = (w) => hashString(Array.from(w.terrain.heights.filter((_, i) => i % 97 === 0), (h) => h.toFixed(2)).join());

function distToPolyline(p, pts) {
  let best = Infinity;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t)));
  }
  return best;
}

describe('regional generation', () => {
  it('recreates the same world for the same seed', () => {
    const a = generateRegion(SEED);
    const b = generateRegion(SEED);
    expect(hashHeights(a)).toBe(hashHeights(b));
    expect(JSON.stringify(a.districts.map((d) => [d.id, d.center, d.baseY]))).toBe(JSON.stringify(b.districts.map((d) => [d.id, d.center, d.baseY])));
    expect(JSON.stringify(a.roads.edges)).toBe(JSON.stringify(b.roads.edges));
    expect(JSON.stringify(a.plots.map((p) => [p.id, p.kind, p.rect]))).toBe(JSON.stringify(b.plots.map((p) => [p.id, p.kind, p.rect])));
    const sa = Simulation.create(SEED);
    const sb = Simulation.create(SEED);
    expect(strip(sa)).toBe(strip(sb));
  });

  it('varies coastline, elevation, place positions and roads across seeds', () => {
    const seeds = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
    const ws = seeds.map((s) => generateRegion(s));
    expect(new Set(ws.map((w) => w.seaAngle.toFixed(3))).size).toBe(seeds.length);
    expect(new Set(ws.map(hashHeights)).size).toBe(seeds.length);
    expect(new Set(ws.map((w) => `${Math.round(w.volcano.x)},${Math.round(w.volcano.z)}`)).size).toBe(seeds.length);
    expect(new Set(ws.map((w) => w.districts.map((d) => `${Math.round(d.center.x)},${Math.round(d.center.z)}`).join('|'))).size).toBe(seeds.length);
    expect(new Set(ws.map((w) => w.roads.edgeOrder.filter((e) => w.roads.edges[e].kind === 'regional').map((e) => Math.round(w.roads.edges[e].length)).join())).size).toBe(seeds.length);
  });

  it('contains every kind of place in one valid, connected world', () => {
    for (const s of [SEED, 'r1', 'r4', 'q7', 'coastal-run']) {
      const w = generateRegion(s);
      expect(validateRegion(w)).toEqual([]);
      const kinds = new Set(w.plots.map((p) => p.kind));
      for (const k of ['house', 'school', 'park', 'shop', 'office', 'civic', 'hub', 'beach', 'harbour', 'lake', 'lookout']) expect(kinds.has(k)).toBe(true);
      expect(w.districts.filter((d) => d.kind === 'suburb').length).toBe(2);
      // every district's road grid reaches every other by road
      const gw = (id) => w.roads.nodeOrder.find((n) => w.roads.nodes[n].district === id);
      for (const a of ['city', 'n1', 'n2', 'beach', 'wild']) for (const b of ['city', 'n1', 'n2', 'beach', 'wild']) expect(findPath(w.roads, gw(a), gw(b))).not.toBeNull();
      expect(component(w.roads, w.roads.nodeOrder[0]).size).toBe(w.roads.nodeOrder.length);
      // terrain: volcano elevated above everything else, sea below zero, districts flat & dry
      expect(heightAt(w.terrain, w.volcano.x + w.volcano.crater, w.volcano.z)).toBeGreaterThan(90);
      for (const d of w.districts) expect(heightAt(w.terrain, d.center.x, d.center.z)).toBeCloseTo(d.baseY, 1);
      // bridges only where a road crosses water, with dry land at both ends
      for (const id of w.roads.edgeOrder) {
        const e = w.roads.edges[id];
        for (const b of e.bridges) {
          expect(Math.hypot(b.x1 - b.x0, b.z1 - b.z0)).toBeLessThan(90);
        }
        if (e.kind === 'regional') {
          expect(heightAt(w.terrain, e.pts[0].x, e.pts[0].z)).toBeGreaterThan(0);
          expect(heightAt(w.terrain, e.pts.at(-1).x, e.pts.at(-1).z)).toBeGreaterThan(0);
        }
      }
    }
  });

  it('bounds generation retries', () => {
    expect(() => generateRegion(SEED, { maxAttempts: 0 })).toThrow();
  });
});

describe('regional simulation', () => {
  let sim;
  beforeAll(() => {
    sim = Simulation.create(SEED);
  });

  it('starts with households, cars, wildlife and boats', () => {
    expect(sim.residents.length).toBeGreaterThanOrEqual(60);
    expect(sim.residents.filter((r) => r.cityJob).length).toBeGreaterThan(5);
    expect(sim.vehicles.filter((v) => v.kind === 'car').length).toBeGreaterThan(5);
    expect(sim.vehicles.filter((v) => v.kind === 'boat').length).toBeGreaterThan(0);
    expect(new Set(sim.animals.map((a) => a.species)).size).toBeGreaterThanOrEqual(3);
  });

  it('drives residents between districts: walk → car → park → walk, keeping cars on roads and boats in water', () => {
    const s = Simulation.create(SEED);
    const driver = s.residents
      .filter((r) => r.cityJob && r.drives && r.loc === r.homeId && r.agenda[0]?.activity === 'work')
      .sort((a, b) => a.agenda[0].at - b.agenda[0].at)[0];
    expect(driver).toBeTruthy();
    const until = driver.agenda[0].at + 3 * 3600;
    const car = s.vehicleById[`car-${driver.householdId}`];
    const seen = new Set();
    let minGap = Infinity;
    while (s.t < until && driver.loc !== driver.workplaceId) {
      s.tick();
      if (driver.travel?.leg?.kind === 'car') seen.add('walk-to-car');
      if (driver.inVehicle === car.id) seen.add('driving');
      if (seen.has('driving') && !driver.inVehicle && driver.travel) seen.add('walk-from-car');
      for (const v of s.vehicles) {
        if (v.kind === 'boat') {
          expect(heightAt(s.world.terrain, v.x, v.z)).toBeLessThan(-1.5);
          continue;
        }
        if (v.state !== 'driving') continue;
        expect(distToPolyline(v, v.route.pts)).toBeLessThan(0.5);
        for (const o of s.vehicles) {
          if (o === v || o.state !== 'driving' || o.kind === 'boat') continue;
          const sameKey = v.route.keys[segIndex(v.route, v.d)] && v.route.keys[segIndex(v.route, v.d)] === o.route.keys[segIndex(o.route, o.d)];
          if (sameKey) minGap = Math.min(minGap, Math.hypot(v.x - o.x, v.z - o.z));
        }
      }
    }
    expect([...seen]).toEqual(['walk-to-car', 'driving', 'walk-from-car']);
    expect(driver.loc).toBe(driver.workplaceId);
    expect(car.state).toBe('parked');
    const spot = s.world.parking.spots[car.spot];
    expect(s.places[spot.placeId].district).toBe('city');
    expect(driver.history.map((h) => h.text).join('|')).toMatch(/Set off by car.*Parked at .*Arrived at/);
    // no stacking: same-segment cars stay apart (except deadlock-breaker slips)
    if (Number.isFinite(minGap)) expect(minGap).toBeGreaterThan(2);
    expect(s.stats.taxis).toBeGreaterThan(0);
  });

  it('reroutes cars around a closed regional road', () => {
    const s = Simulation.create(SEED);
    let v;
    for (let k = 0; k < 20000 && !v; k++) {
      s.tick();
      v = s.vehicles.find((x) => x.kind === 'car' && x.state === 'driving' && x.route.keys.slice(segIndex(x.route, x.d) + 2).some((key) => key && key.startsWith('rd:')));
    }
    expect(v).toBeTruthy();
    const edge = v.route.keys.slice(segIndex(v.route, v.d) + 2).find((key) => key && key.startsWith('rd:')).slice(0, -1);
    const res = s.closeEdge(edge);
    expect(res.vehicles).toContain(v.id);
    const rest = () => (v.route ? v.route.keys.slice(segIndex(v.route, v.d) + 1).map((k) => k && k.slice(0, -1)) : []);
    expect(rest()).not.toContain(edge);
    expect(s.vehicleInfo(v.id).disruption ?? v.status).toBeTruthy();
    s.reopenEdge(edge);
    expect(findPath(s.world.roads, s.world.roads.edges[edge].a, s.world.roads.edges[edge].b, s.blocked).edges).toEqual([edge]);
  });

  it('keeps land animals on suitable ground, rests them at night and shelters them from storms', () => {
    const s = Simulation.create(SEED);
    const herd = s.animals.find((a) => a.species === 'deer');
    let night = false;
    while (s.t < DAY + hm(1)) {
      s.tick();
      for (const g of s.animals) if (!SPECIES[g.species].flies) expect(s.animalOk(g.species, g.x, g.z)).toBe(true);
      if (s.t === hm(23, 30)) night = s.animals.filter((g) => g.activity === 'resting').length > 0;
    }
    expect(night).toBe(true);
    s.runUntil(DAY + hm(10));
    s.weather.forceStorm({ x: herd.x, z: herd.z }, s.t);
    s.runUntil(DAY + hm(10, 40));
    expect(s.weather.at(herd.x, herd.z, s.t).state).toMatch(/rain|storm/);
    expect(herd.activity).toBe('sheltering');
    expect(herd.reason).toMatch(/Shelter/i);
  });

  it('weather changes behaviour: storms cancel outdoor trips and slow traffic', () => {
    const base = Simulation.create(SEED, { startTime: 5 * DAY + hm(7) });
    const stormy = Simulation.create(SEED, { startTime: 5 * DAY + hm(7) });
    for (const id of ['n1', 'n2', 'beach', 'wild', 'city']) stormy.triggerStorm(id);
    // keep the storms parked over the region for the day
    for (const c of stormy.weather.forced) {
      c.vx = 0;
      c.vz = 0;
      c.x0 += c.vx;
      const lm = stormy.world.landmarks.find((l) => c.label.endsWith(l.name));
      c.x0 = lm.x;
      c.z0 = lm.z;
      c.t1 = c.t0 + DAY;
    }
    base.runUntil(5 * DAY + hm(18));
    stormy.runUntil(5 * DAY + hm(18));
    const outdoor = (s) => (s.stats.arrivals.park ?? 0) + (s.stats.arrivals.beach ?? 0) + (s.stats.arrivals.lake ?? 0) + (s.stats.arrivals.lookout ?? 0);
    expect(stormy.stats.weatherSkips).toBeGreaterThan(0);
    expect(outdoor(stormy)).toBeLessThan(outdoor(base));
    // traffic is slower in the storm
    const speeds = (s) => s.vehicles.filter((v) => v.state === 'driving' && v.kind !== 'boat').map((v) => v.speed);
    const sb = [];
    const ss = [];
    for (let k = 0; k < 300; k++) {
      base.tick();
      stormy.tick();
      sb.push(...speeds(base));
      ss.push(...speeds(stormy));
    }
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(avg(ss)).toBeLessThan(avg(sb) * 0.85);
    expect(stormy.vehicles.find((v) => v.kind === 'boat').purpose).toMatch(/storm|harbour/i);
  });

  it('volcanic eruptions close nearby trails, reroute hikers and reopen afterwards', () => {
    const s = Simulation.create(SEED, { startTime: hm(9) });
    const hikerId = s.sendHiker();
    expect(hikerId).toBeTruthy();
    const hiker = s.byId[hikerId];
    const h = s.world.hazard;
    const inZone = (id) => {
      const n = s.graph.nodes[id];
      return Math.hypot(n.x - h.x, n.z - h.z) < h.r;
    };
    // wait until the hiker is walking up the trail, still outside the hazard zone
    let k = 0;
    while (k++ < 20000 && !(hiker.travel && s.comp[hiker.node] === s.comp[s.places.lookout.entrance] && hiker.travel.target.placeId === 'lookout' && !inZone(hiker.node) && hiker.travel.i > 1)) s.tick();
    expect(hiker.travel?.target.placeId).toBe('lookout');
    // sandbox: a short restless phase, then an eruption
    s.triggerEruption({ restlessMin: 0.1 });
    s.runTicks(10);
    expect(s.volcanoState.status).toBe('active');
    expect(s.hazards.size).toBeGreaterThan(0);
    for (const id of s.hazards) {
      const e = s.graph.edges[id];
      const a = s.graph.nodes[e.a];
      const b = s.graph.nodes[e.b];
      expect(Math.min(Math.hypot(a.x - s.world.volcano.x, a.z - s.world.volcano.z), Math.hypot(b.x - s.world.volcano.x, b.z - s.world.volcano.z))).toBeLessThan(HAZARD_RADIUS + 40);
    }
    expect(findPath(s.graph, s.places.trailhead.entrance, s.places.lookout.entrance, s.blocked)).toBeNull();
    expect(s.events.some((e) => /erupting/.test(e.text))).toBe(true);
    // the hiker turned towards another destination and never walks into the closed zone
    expect(hiker.travel?.target.placeId ?? hiker.journey?.target.placeId ?? hiker.loc).not.toBe('lookout');
    expect(hiker.history.at(-1).text).toMatch(/cut off|closure|No open route/);
    for (let n = 0; n < 2000 && hiker.travel; n++) {
      s.tick();
      if (hiker.travel && hiker.travel.i > 0) expect(hiker.travel.edges.slice(hiker.travel.i).some((e) => s.hazards.has(e))).toBe(false);
      expect(Math.hypot(hiker.x - hiker.px, hiker.z - hiker.pz)).toBeLessThanOrEqual(WALK_SPEED * TICK_SECONDS * 1.1 + 1e-6);
    }
    expect(s.stats.hazardReroutes).toBeGreaterThan(0);
    s.runUntil(s.t + 3 * 3600);
    expect(s.volcanoState.status).toBe('quiet');
    expect(s.hazards.size).toBe(0);
    expect(findPath(s.graph, s.places.trailhead.entrance, s.places.lookout.entrance, s.blocked)).not.toBeNull();
  });

  it('saves and restores mid-drive during an active storm and eruption, then continues identically', () => {
    const s = Simulation.create(SEED);
    s.triggerStorm('n1');
    s.triggerEruption();
    let k = 0;
    const longRide = () => s.residents.find((r) => r.inVehicle && s.vehicleById[r.inVehicle].route && s.vehicleById[r.inVehicle].route.length - s.vehicleById[r.inVehicle].d > 400);
    while (k++ < 20000 && !longRide()) s.tick();
    s.runTicks(5);
    s.advance(1.3);
    const rider = s.residents.find((r) => r.inVehicle);
    expect(rider).toBeTruthy();
    const data = JSON.parse(JSON.stringify(s.serialize()));
    const copy = Simulation.restore(data);
    expect(copy.byId[rider.id].inVehicle).toBe(rider.inVehicle);
    expect(copy.vehicleById[rider.inVehicle].d).toBe(s.vehicleById[rider.inVehicle].d);
    expect(copy.weather.forced.length).toBe(1);
    expect(copy.volcanoState.status).toBe(s.volcanoState.status);
    expect(strip(copy)).toBe(strip(s));
    s.runTicks(1500);
    copy.runTicks(1500);
    expect(strip(copy)).toBe(strip(s));
  });

  it('gives identical results for equal elapsed time at different playback speeds', () => {
    const a = Simulation.create(SEED);
    const b = Simulation.create(SEED);
    const total = 2 * 3600;
    for (let t = 0; t < total; t += 1 / 6) a.advance(1 / 6); // 10× at 60 fps
    for (let t = 0; t < total; t += 20) b.advance(20); // 1200× at 60 fps
    a.advance(1e-6);
    b.advance(1e-6);
    expect(a.t).toBe(b.t);
    expect(JSON.stringify({ ...a.serialize(), acc: 0 })).toBe(JSON.stringify({ ...b.serialize(), acc: 0 }));
  });

  it('footpath closures and shop opening still work inside the region', () => {
    const s = Simulation.create(SEED);
    let r;
    let edge;
    for (let k = 0; k < 20000 && !r; k++) {
      s.tick();
      for (const x of s.residents) {
        const e = x.travel?.edges.slice(x.travel.i + 2).find((id) => id && s.graph.edges[id]?.kind === 'crossing');
        if (e) {
          r = x;
          edge = e;
          break;
        }
      }
    }
    s.closeEdge(edge);
    expect(r.travel.edges.slice(r.travel.i + 1)).not.toContain(edge);
    const vacant = s.vacantPlots().find((p) => p.district === 'n1');
    const shop = s.openShop(vacant.id, 'corner');
    s.runUntil(s.t + 2 * DAY);
    expect(s.visitLog.filter((v) => v.placeId === shop.id).length).toBeGreaterThan(0);
  });
});
