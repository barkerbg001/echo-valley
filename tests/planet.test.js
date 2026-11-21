import { describe, it, expect } from 'vitest';
import { latLonToVec, vecToLatLon, greatCircle, localToGeo, geoToLocal, timeZoneOffset, subSolarPoint, PLANET_RADIUS, formatDistance } from '../src/engine/geo.js';
import { createPlanet, planetHeight, WORLD_START, regionTime, DEFAULT_PLANET_SEED } from '../src/engine/planet.js';
import { generateRegion } from '../src/engine/region.js';
import { Simulation } from '../src/engine/sim.js';
import { EXACT_CATCHUP } from '../src/engine/catchup.js';
import { DAY, TICK_SECONDS } from '../src/engine/constants.js';
import { heightAt } from '../src/engine/terrain.js';

describe('coordinate model', () => {
  it('round-trips lat/lon through unit vectors', () => {
    for (const [lat, lon] of [[0, 0], [45, 90], [-60, -135.5], [12.345, 179.9], [89, 10]]) {
      const back = vecToLatLon(latLonToVec(lat, lon));
      expect(back.lat).toBeCloseTo(lat, 6);
      expect(back.lon).toBeCloseTo(lon, 6);
    }
    expect(latLonToVec(90, 0).y).toBeCloseTo(1, 9);
  });

  it('round-trips region-local metres through lat/lon, including across the date line', () => {
    for (const origin of [{ lat: -5.865, lon: -91.83 }, { lat: 54, lon: 179.95 }, { lat: -70, lon: -179.99 }]) {
      for (const [x, z] of [[0, 0], [800, -800], [-623.5, 411.25], [12, 799]]) {
        const g = localToGeo(origin, x, z);
        const l = geoToLocal(origin, g.lat, g.lon);
        expect(l.x).toBeCloseTo(x, 4);
        expect(l.z).toBeCloseTo(z, 4);
      }
    }
  });

  it('agrees with great-circle distance inside a region and uses north = −z, east = +x', () => {
    const origin = { lat: 25, lon: 72 };
    const a = localToGeo(origin, -700, 300);
    const b = localToGeo(origin, 500, -600);
    expect(Math.abs(greatCircle(a, b) - Math.hypot(1200, 900))).toBeLessThan(2); // metres, over 1.5 km
    expect(localToGeo(origin, 0, -100).lat).toBeGreaterThan(origin.lat);
    expect(localToGeo(origin, 100, 0).lon).toBeGreaterThan(origin.lon);
    expect(greatCircle({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })).toBeCloseTo(Math.PI * PLANET_RADIUS, 3);
    expect(formatDistance(999.4)).toBe('999 m');
    expect(formatDistance(1500)).toBe('1.50 km');
  });

  it('ties time zones to the sun: it is noon under the sub-solar point', () => {
    expect(regionTime(createPlanet().regions[0], createPlanet().startClock) % DAY).toBe(8.5 * 3600);
    for (const t of [WORLD_START, WORLD_START + 5 * 3600, WORLD_START + 17.25 * 3600]) {
      const s = subSolarPoint(t);
      const local = (t + timeZoneOffset(s.lon)) % DAY;
      expect(Math.abs(local - 43200)).toBeLessThanOrEqual(60);
    }
    expect(timeZoneOffset(90)).toBe(6 * 3600);
  });
});

describe('planet', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = createPlanet('uniseed-prime');
    const b = createPlanet('uniseed-prime');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(createPlanet('another')).length).toBeGreaterThan(10);
    expect(createPlanet('another').regions[0].lat).not.toBe(a.regions[0].lat);
    expect(createPlanet().seed).toBe(DEFAULT_PLANET_SEED);
  });

  it('places distinct, well-separated regions of different geography with unique names', () => {
    const p = createPlanet();
    expect(p.regions.map((r) => r.style)).toEqual(['coastal', 'island', 'valley', 'coastal']);
    const cities = p.regions.map((r) => r.names.city);
    expect(new Set(cities).size).toBe(cities.length);
    for (let i = 0; i < p.regions.length; i++) for (let j = i + 1; j < p.regions.length; j++) {
      expect(greatCircle(p.regions[i], p.regions[j])).toBeGreaterThan(PLANET_RADIUS * 0.3);
    }
    // the backdrop has both land and ocean, and the island sits in the sea
    let land = 0;
    for (let k = 0; k < 2000; k++) land += planetHeight(p, latLonToVec(Math.asin((k / 1000) - 1) * 57.2958, k * 137.5)) > 0 ? 1 : 0;
    expect(land).toBeGreaterThan(400);
    expect(land).toBeLessThan(1500);
    expect(p.tour.stops.length).toBeGreaterThanOrEqual(4);
    expect(p.tour.stops.some((s) => s.landmark === 'volcano')).toBe(true);
  });

  it('every region of the default planet generates into visibly different, valid geography', () => {
    const p = createPlanet();
    const worlds = p.regions.map((r) => generateRegion(r.seed, { style: r.style, names: r.names }));
    worlds.forEach((w, k) => {
      expect(w.names.city).toBe(p.regions[k].names.city);
      expect(w.style).toBe(p.regions[k].style);
    });
    const seaShare = (w) => w.biome.reduce((s, b) => s + (b === 0 ? 1 : 0), 0) / w.biome.length;
    const [coast, island, valley] = worlds;
    expect(seaShare(island)).toBeGreaterThan(seaShare(coast) + 0.08); // sea on every side
    // island: all four map corners are under water; valley: land on both banks of the channel
    for (const [x, z] of [[-790, -790], [790, -790], [-790, 790], [790, 790]]) expect(heightAt(island.terrain, x, z)).toBeLessThan(0);
    const far = { x: valley.sea.dx * 760, z: valley.sea.dz * 760 };
    expect(heightAt(valley.terrain, far.x, far.z)).toBeGreaterThan(5);
    expect(valley.volcano.dormant).toBe(true);
    expect(coast.volcano.dormant).toBeFalsy();
  });

  it('regional generation is deterministic per style and unchanged for the default style', () => {
    const p = createPlanet();
    const r = p.regions[1];
    const a = generateRegion(r.seed, { style: r.style, names: r.names });
    const b = generateRegion(r.seed, { style: r.style, names: r.names });
    expect(Array.from(a.terrain.heights.slice(0, 500))).toEqual(Array.from(b.terrain.heights.slice(0, 500)));
    expect(a.plots.map((x) => x.id + x.kind)).toEqual(b.plots.map((x) => x.id + x.kind));
    expect(generateRegion('maple-green-421').style).toBe('coastal');
  });
});

describe('region re-entry and saves', () => {
  const p = createPlanet();
  const island = p.regions[1];
  const strip = (s) => JSON.stringify({ ...s.serialize(), savedAt: null });

  it('saves and restores a styled, renamed region identically', () => {
    const sim = Simulation.create(island.seed, { style: island.style, names: island.names });
    sim.runTicks(2500);
    const copy = Simulation.restore(JSON.parse(JSON.stringify(sim.serialize())));
    expect(copy.world.style).toBe('island');
    expect(copy.world.names.city).toBe(island.names.city);
    expect(strip(copy)).toBe(strip(sim));
    sim.runTicks(1500);
    copy.runTicks(1500);
    expect(strip(copy)).toBe(strip(sim));
  });

  it('catches up exactly over a short absence', () => {
    const a = Simulation.create(island.seed, { style: island.style, names: island.names });
    const b = Simulation.restore(JSON.parse(JSON.stringify(a.serialize())));
    const target = a.t + 3600;
    const res = a.fastForwardTo(target);
    b.runUntil(target);
    expect(res.mode).toBe('exact');
    expect(strip(a)).toBe(strip(b));
  });

  it('bounds the work for a long absence and keeps persistent state', () => {
    const sim = Simulation.create(island.seed, { style: island.style, names: island.names });
    sim.runTicks(600);
    const road = sim.closableRoads()[0];
    sim.closeEdge(road);
    const shop = sim.openShop(sim.vacantPlots()[0].id, 'cafe');
    const target = regionTime(island, WORLD_START + 3 * DAY + 5 * 3600);
    let ticks = 0;
    const tick = sim.tick.bind(sim);
    sim.tick = () => {
      ticks++;
      tick();
    };
    const res = sim.fastForwardTo(target);
    expect(res.mode).toBe('coarse');
    expect(ticks).toBeLessThanOrEqual(EXACT_CATCHUP / TICK_SECONDS + 1);
    expect(sim.t).toBe(Math.floor(target / TICK_SECONDS) * TICK_SECONDS);
    expect(sim.closures.has(road)).toBe(true);
    expect(sim.places[shop.id].kind).toBe('shop');
    // the world is consistent afterwards: nobody is lost, cars are parked or driving on real routes
    for (const r of sim.residents) {
      expect(Number.isFinite(r.x) && Number.isFinite(r.z)).toBe(true);
      if (r.inVehicle) expect(sim.vehicleById[r.inVehicle]).toBeTruthy();
    }
    sim.runTicks(4000);
    const again = Simulation.restore(JSON.parse(JSON.stringify(sim.serialize())));
    sim.runTicks(500);
    again.runTicks(500);
    expect(strip(again)).toBe(strip(sim));
    // a weekday afternoon has people at work after the jump
    const sim2 = Simulation.create(island.seed, { style: island.style, names: island.names });
    sim2.fastForwardTo(8 * DAY + 14 * 3600);
    expect(sim2.residents.filter((r) => r.activity.type === 'work' || r.activity.type === 'school').length).toBeGreaterThan(5);
  });

  it('a dormant valley peak never erupts on its own but can be woken', () => {
    const v = p.regions[2];
    const sim = Simulation.create(v.seed, { style: v.style, names: v.names });
    for (let d = 0; d < 40; d++) expect(sim.volcano.statusAt(d * DAY + 40000).status).toBe('quiet');
    sim.triggerEruption({ restlessMin: 1, activeMin: 30 });
    sim.runTicks(60);
    expect(sim.volcanoState.status).toBe('active');
    expect(sim.hazards.size).toBeGreaterThan(0);
  });
});
