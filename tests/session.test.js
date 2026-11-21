import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { Session, defaultPlanetRecord, newWorldRecord } from '../src/app/session.js';
import { regionPlaces, searchPlaces, markerEntries } from '../src/engine/places.js';
import { buildStreetNav, nearestNavNode, pickEdge } from '../src/engine/streetnav.js';
import { generateRegion } from '../src/engine/region.js';
import { createMapDoc, addBuilding, brushTerrain } from '../src/engine/custommap.js';
import { greatCircle, PLANET_RADIUS } from '../src/engine/geo.js';
import { regionTime } from '../src/engine/planet.js';
import * as lib from '../src/persistence/library.js';

beforeEach(() => lib.resetLibrary());

describe('world session: one clock, regions caught up on re-entry', () => {
  it('keeps region state across orbit, bounds catch-up, and resumes after a restart', async () => {
    const rec = defaultPlanetRecord();
    await lib.putWorld(rec);
    const s = new Session(rec);
    expect(s.regions.length).toBe(4);
    const coast = s.region('coast');
    const first = await s.openRegion('coast');
    expect(first.fresh).toBe(true);
    expect(first.catchup.mode).toBe('none'); // a first visit is not time passing while away
    // local time follows the world clock and the region's longitude
    expect(first.sim.t).toBe(Math.floor(regionTime(coast, rec.clock) / 2) * 2);
    first.sim.runTicks(900);
    const road = first.sim.closableRoads()[0];
    first.sim.closeEdge(road);
    const t1 = first.sim.t;
    await s.closeRegion();
    expect(s.sim).toBeNull();
    expect(s.now()).toBe(t1 - coast.tz);
    // half an hour in orbit: exact catch-up, same simulation object, state kept
    s.advanceOrbit(1800);
    const again = await s.openRegion('coast');
    expect(again.sim).toBe(first.sim);
    expect(again.catchup.mode).toBe('exact');
    expect(again.sim.t).toBe(t1 + 1800);
    expect(again.sim.closures.has(road)).toBe(true);
    // a day in orbit: bounded, coarse catch-up
    await s.closeRegion();
    s.advanceOrbit(26 * 3600);
    const later = await s.openRegion('coast');
    expect(later.catchup.mode).toBe('coarse');
    expect(later.catchup.simulated).toBeLessThanOrEqual(2 * 3600);
    expect(later.sim.t).toBe(t1 + 1800 + 26 * 3600);
    expect(later.sim.closures.has(road)).toBe(true);
    // visiting other regions never holds more than two simulations in memory
    await s.openRegion('island');
    await s.openRegion('valley');
    expect(s.sims.size).toBe(2);
    expect(s.sims.has('coast')).toBe(false);
    await s.save({ view: 'region', regionId: 'valley', camera: null });
    // "reload": a new session from the stored record finds every region where it was left
    const stored = await lib.getWorld(rec.id);
    expect(stored.resume).toMatchObject({ view: 'region', regionId: 'valley' });
    expect(await lib.getMeta('lastWorld')).toBe(rec.id);
    const s2 = new Session(stored);
    expect(s2.now()).toBe(s.now());
    const back = await s2.openRegion('coast');
    expect(back.fresh).toBe(false);
    expect(back.sim.closures.has(road)).toBe(true);
    expect(back.sim.t).toBeGreaterThanOrEqual(later.sim.t);
    expect(back.sim.t).toBe(Math.floor(regionTime(coast, s2.clock) / 2) * 2);
  });

  it('placemarks get coordinates on the planet; favourites and recents are remembered', async () => {
    const rec = defaultPlanetRecord();
    await lib.putWorld(rec);
    const s = new Session(rec);
    const m = s.addPlacemark({ name: 'Camp', regionId: 'island', x: 300, z: -200, elevation: 12 });
    const island = s.region('island');
    expect(greatCircle(m, island)).toBeCloseTo(Math.hypot(300, 200), 0);
    expect(greatCircle(m, island)).toBeLessThan(PLANET_RADIUS);
    const entry = markerEntries(s.rec.placemarks, s.regions)[0];
    expect(entry).toMatchObject({ type: 'marker', regionName: island.name });
    expect(s.toggleFavourite(entry)).toBe(true);
    s.addRecent(entry);
    s.addRecent(entry);
    expect(s.rec.recents.length).toBe(1);
    await s.save();
    const stored = await lib.getWorld(rec.id);
    expect(stored.placemarks[0].name).toBe('Camp');
    expect(stored.favourites.length).toBe(1);
    s.removePlacemark(m.id);
    expect(s.rec.favourites.length).toBe(0);
  });

  it('a created map restarts its town when the map was edited after the save, and resumes otherwise', async () => {
    const doc = createMapDoc({ template: 'coastal', seed: 'sess' });
    const rec = newWorldRecord('map', { name: 'Sess', seed: 'sess' });
    await lib.putWorld(rec);
    await lib.saveMapDoc(rec.id, doc);
    const s = new Session(rec, { doc });
    const { sim } = await s.openRegion('main');
    sim.runTicks(600);
    await s.save();
    const same = new Session(await lib.getWorld(rec.id), { doc: await lib.loadMapDoc(rec.id) });
    const r1 = await same.openRegion('main');
    expect(r1.fresh).toBe(false);
    expect(r1.sim.t).toBe(sim.t);
    brushTerrain(doc, 'raise', 500, 500, 40, 3);
    addBuilding(doc, { kind: 'monument', x: 500, z: 500, rot: 0 }, { check: false });
    const edited = new Session(await lib.getWorld(rec.id), { doc });
    const r2 = await edited.openRegion('main');
    expect(r2.fresh).toBe(true);
    expect(edited.note).toMatch(/edited/);
    // a playtest session never writes to the library
    const before = JSON.stringify(await lib.loadRegion(rec.id, 'main'));
    const play = new Session({ id: rec.id, kind: 'map', name: 'x', seed: 'sess' }, { doc, persist: false });
    const p = await play.openRegion('main');
    p.sim.runTicks(300);
    await play.save();
    await play.closeRegion();
    expect(JSON.stringify(await lib.loadRegion(rec.id, 'main'))).toBe(before);
  });
});

describe('place search', () => {
  const session = new Session(defaultPlanetRecord(), { persist: false });

  it('finds cities, neighbourhoods, landmarks and markers, and says which region each is in', async () => {
    const entries = await session.buildIndex();
    const coast = session.region('coast');
    const hit = searchPlaces(entries, coast.names.city)[0];
    expect(hit).toMatchObject({ name: coast.names.city, type: 'city', typeLabel: 'City', regionName: coast.name });
    expect(searchPlaces(entries, coast.names.suburbs[0])[0].type).toBe('neighbourhood');
    expect(searchPlaces(entries, session.region('island').names.volcano)[0]).toMatchObject({ typeLabel: 'Volcano', regionId: 'island' });
    expect(searchPlaces(entries, session.region('valley').names.volcano)[0].typeLabel).toBe('Dormant peak');
    // similar names in different regions are told apart by region and type
    const ranks = searchPlaces(entries, 'taxi rank', 30);
    expect(new Set(ranks.map((e) => e.regionId)).size).toBeGreaterThan(1);
    expect(ranks.every((e) => e.typeLabel === 'Taxi rank')).toBe(true);
    // type and region words work too, accents and case don't matter
    expect(searchPlaces(entries, 'bakery isle').every((e) => e.regionId === 'island')).toBe(true);
    expect(searchPlaces(entries, 'CAFÉ').length).toBeGreaterThan(0);
    expect(searchPlaces(entries, 'zzzz')).toEqual([]);
    expect(searchPlaces(entries, '   ')).toEqual([]);
    const withMarks = [...entries, ...markerEntries([{ id: 'm1', name: 'Picnic spot', regionId: 'coast', x: 1, z: 2, lat: 0, lon: 0 }], session.regions)];
    expect(searchPlaces(withMarks, 'picnic')[0]).toMatchObject({ type: 'marker', typeLabel: 'Your placemark', regionName: coast.name });
    // every result points at a real place inside its region
    for (const e of entries.filter((x) => x.type !== 'region')) {
      expect(Math.abs(e.x)).toBeLessThanOrEqual(800);
      expect(Math.abs(e.z)).toBeLessThanOrEqual(800);
    }
  });

  it('indexes created maps too', () => {
    const doc = createMapDoc({ template: 'island', seed: 'idx', name: 'Cinder Isle' });
    const s = new Session(newWorldRecord('map', { name: 'Cinder Isle', seed: 'idx' }), { doc, persist: false });
    const entries = regionPlaces(s.worldFor('main'), s.region('main'));
    expect(searchPlaces(entries, 'cinder')[0].type).toBe('city');
    expect(searchPlaces(entries, 'pier').length).toBeGreaterThan(0);
    expect(searchPlaces(entries, 'bakery')[0].typeLabel).toBe('Bakery');
  });
});

describe('street-level network', () => {
  it('joins footpaths and roads into one network the camera can walk', () => {
    const world = generateRegion('maple-green-421');
    const nav = buildStreetNav(world);
    expect(nav.ids.length).toBeGreaterThan(world.graph.nodeOrder.length);
    const city = world.landmarks.find((l) => l.id === 'city');
    const start = nearestNavNode(nav, city.x, city.z);
    expect(start).toBeTruthy();
    // from the city centre you can reach both suburbs along streets and regional roads
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) for (const e of nav.adj[stack.pop()]) if (!seen.has(e.to)) {
      seen.add(e.to);
      stack.push(e.to);
    }
    for (const id of ['n1', 'n2']) {
      const d = world.districts.find((x) => x.id === id);
      expect(seen.has(nearestNavNode(nav, d.center.x, d.center.z))).toBe(true);
    }
    // heading picks the street you are facing, and never an edge behind you
    const node = nav.ids.find((id) => nav.adj[id].length >= 3);
    for (const e of nav.adj[node]) {
      const n = nav.nodes[node];
      const m = nav.nodes[e.to];
      const heading = Math.atan2(m.x - n.x, m.z - n.z);
      const pick = pickEdge(nav, node, heading);
      const pm = nav.nodes[pick.to];
      expect(Math.sin(heading) * (pm.x - n.x) + Math.cos(heading) * (pm.z - n.z)).toBeGreaterThan(0);
    }
  });
});
