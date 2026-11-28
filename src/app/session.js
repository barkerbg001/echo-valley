// A world being played: its regions, world clock and saves. Not a React component.
//
// Time: the world clock (`clock`, game seconds) is the single source of time for a world. A
// region's local time is clock + its time-zone offset. Only the region on screen is simulated;
// the others are caught up (bounded work, see engine/catchup.js) when they are reopened.
import { Simulation } from '../engine/sim.js';
import { generateRegion } from '../engine/region.js';
import { createPlanet, WORLD_START, DEFAULT_PLANET_SEED } from '../engine/planet.js';
import { buildCustomWorld, generateCustomPopulation, docStartTime, docHash } from '../engine/custommap.js';
import { regionPlaces, markerEntries, regionEntries } from '../engine/places.js';
import { localToGeo } from '../engine/geo.js';
import { TICK_SECONDS, START_TIME } from '../engine/constants.js';
import * as lib from '../persistence/library.js';

export const DEFAULT_WORLD_ID = 'planet-default';
const SIM_CACHE = 2; // regions kept in memory at once

export function defaultPlanetRecord() {
  const planet = createPlanet(DEFAULT_PLANET_SEED);
  return {
    id: DEFAULT_WORLD_ID, kind: 'planet', name: planet.name, seed: planet.seed, createdAt: Date.now(), lastPlayed: null, thumbnail: null, builtin: true,
    clock: planet.startClock, resume: null, placemarks: [], tours: [], favourites: [], recents: [],
  };
}

export const WORLD_ID = 'world-default';
export const WORLD_SEED = 'uniseed-prime';

/** The default continuous planet (generation 2: one surface, no separate regions). */
export function defaultWorldRecord() {
  return { id: WORLD_ID, kind: 'world', gen: 2, name: 'Uniseed Prime', seed: WORLD_SEED, createdAt: Date.now(), lastPlayed: null, thumbnail: null, builtin: true, resume: null, placemarks: [], tours: [], favourites: [], recents: [], overlay: { version: 1, roads: [] }, sim: null };
}

export function newWorldRecord(kind, { name, seed, style = null }) {
  return {
    id: lib.newId(kind === 'map' ? 'map' : 'w'), kind, name, seed, style, createdAt: Date.now(), lastPlayed: null, thumbnail: null,
    clock: null, resume: null, placemarks: [], tours: [], favourites: [], recents: [],
  };
}

export class Session {
  /** `rec` is a library world record; `doc` is its map document when rec.kind === 'map'. */
  constructor(rec, { doc = null, persist = true } = {}) {
    this.rec = { placemarks: [], tours: [], favourites: [], recents: [], ...rec };
    this.doc = doc;
    this.persist = persist;
    this.planet = rec.kind === 'planet' ? createPlanet(rec.seed) : null;
    this.regions = this.planet
      ? this.planet.regions
      : [{ id: 'main', name: rec.name, style: rec.style ?? 'coastal', seed: rec.seed, names: null, lat: 0, lon: 0, tz: 0, custom: rec.kind === 'map' }];
    this.clock = rec.clock ?? this.planet?.startClock ?? null;
    this.sims = new Map(); // regionId → Simulation (most recent last)
    this.worlds = new Map(); // regionId → generated world (for search, thumbnails)
    this.activeId = null;
    this.index = null;
  }

  get isPlanet() {
    return !!this.planet;
  }
  get sim() {
    return this.activeId ? this.sims.get(this.activeId) ?? null : null;
  }
  region(id) {
    return this.regions.find((r) => r.id === id) ?? null;
  }
  tours() {
    return [...(this.planet ? [this.planet.tour] : []), ...this.rec.tours];
  }

  /** The generated (static) world for a region, without a simulation. */
  worldFor(id) {
    if (this.sims.has(id)) return this.sims.get(id).world;
    if (!this.worlds.has(id)) {
      const r = this.region(id);
      this.worlds.set(id, r.custom ? buildCustomWorld(this.doc) : generateRegion(r.seed, { style: r.style, names: r.names }));
    }
    return this.worlds.get(id);
  }

  /** World clock right now (follows the active region while one is open). */
  now() {
    const sim = this.sim;
    if (sim) this.clock = sim.t - (this.region(this.activeId)?.tz ?? 0);
    return this.clock ?? WORLD_START;
  }

  /** Advance the world clock while in orbit. */
  advanceOrbit(seconds) {
    if (!this.sim) this.clock = (this.clock ?? WORLD_START) + seconds;
  }

  /**
   * Open a region for play: restore its save (or create it), then bring it to the world clock.
   * Returns { sim, catchup, fresh }.
   */
  async openRegion(id, { onProgress = null } = {}) {
    const region = this.region(id);
    if (!region) throw new Error(`Unknown region ${id}`);
    await this.closeRegion();
    let sim = this.sims.get(id) ?? null;
    let fresh = false;
    if (!sim) {
      const saved = this.persist ? await lib.loadRegion(this.rec.id, id).catch(() => null) : null;
      if (saved) {
        try {
          if (region.custom) {
            if (saved.docHash !== docHash(this.doc)) throw new Error('map changed since this save');
            sim = Simulation.restore(saved, { world: buildCustomWorld(this.doc) });
          } else sim = Simulation.restore(saved);
        } catch (err) {
          this.note = region.custom ? 'The map was edited since it was last played, so the town starts fresh.' : `The saved state of ${region.name} couldn’t be read (${err.message}); it starts fresh.`;
          sim = null;
        }
      }
      if (!sim) {
        fresh = true;
        if (region.custom) {
          const world = buildCustomWorld(this.doc);
          sim = Simulation.fromWorld(world, generateCustomPopulation(world), { startTime: docStartTime(this.doc), warm: false });
          applyScenario(sim, this.doc);
        } else sim = Simulation.create(region.seed, { style: region.style, names: region.names, startTime: START_TIME });
      }
    }
    this.sims.delete(id);
    this.sims.set(id, sim);
    this.worlds.delete(id);
    // single-region worlds own their clock; planets bring the region to the shared clock
    let catchup = { mode: 'none', skipped: 0, simulated: 0 };
    if (this.planet) {
      this.clock ??= WORLD_START;
      const target = Math.floor((this.clock + region.tz) / TICK_SECONDS) * TICK_SECONDS;
      if (target > sim.t) catchup = sim.fastForwardTo(target, { onProgress });
      if (fresh) {
        // a first visit is not "time passing while you were away"
        catchup = { mode: 'none', skipped: 0, simulated: 0 };
        sim.events = [];
        sim.log(`Welcome to ${sim.world.names.city} and its neighbourhoods.`);
      }
      else if (sim.t > target) this.clock = sim.t - region.tz; // the region was ahead (e.g. a long skip): the world follows
    } else this.clock = sim.t;
    this.activeId = id;
    // keep the cache bounded: save and drop the least recently used region
    while (this.sims.size > SIM_CACHE) {
      const [oldId] = this.sims.keys();
      if (oldId === id) break;
      await this.saveRegion(oldId);
      this.sims.delete(oldId);
    }
    return { sim, catchup, fresh };
  }

  /** Leave the active region (to orbit). Its state stays in memory and is saved. */
  async closeRegion() {
    if (!this.activeId) return;
    this.now();
    await this.saveRegion(this.activeId);
    this.activeId = null;
  }

  async saveRegion(id) {
    const sim = this.sims.get(id);
    if (!sim || !this.persist) return null;
    const data = sim.serialize();
    data.savedAt = Date.now();
    if (this.region(id)?.custom) data.docHash = docHash(this.doc);
    await lib.saveRegion(this.rec.id, id, data);
    return data.savedAt;
  }

  /** Save the active region and the world record (clock, resume point, the player's own data). */
  async save(resume = undefined, extra = {}) {
    if (!this.persist) return null;
    const at = this.activeId ? await this.saveRegion(this.activeId) : Date.now();
    const patch = { clock: this.now(), lastPlayed: Date.now(), placemarks: this.rec.placemarks, tours: this.rec.tours, favourites: this.rec.favourites, recents: this.rec.recents, ...extra };
    if (resume !== undefined) patch.resume = resume;
    Object.assign(this.rec, patch);
    const stored = await lib.patchWorld(this.rec.id, patch);
    if (!stored) await lib.putWorld(this.rec);
    await lib.setMeta('lastWorld', this.rec.id);
    return at;
  }

  /** Search index over every region (generated lazily, one region per call to stay responsive). */
  async buildIndex(yieldFn = () => Promise.resolve()) {
    const entries = this.isPlanet ? regionEntries(this.regions) : [];
    for (const r of this.regions) {
      entries.push(...regionPlaces(this.worldFor(r.id), r));
      await yieldFn();
    }
    this.index = entries;
    return entries;
  }

  searchEntries() {
    return [...(this.index ?? []), ...markerEntries(this.rec.placemarks, this.regions)];
  }

  addPlacemark({ name, regionId = null, x = null, z = null, lat = null, lon = null, elevation = null }) {
    const region = regionId ? this.region(regionId) : null;
    const geo = region && this.isPlanet ? localToGeo(region, x, z) : { lat: lat ?? 0, lon: lon ?? 0 };
    const m = { id: lib.newId('pm'), name: String(name).trim().slice(0, 60) || 'Placemark', regionId, x, z, lat: geo.lat, lon: geo.lon, elevation, createdAt: Date.now() };
    this.rec.placemarks = [...this.rec.placemarks, m];
    return m;
  }

  removePlacemark(id) {
    this.rec.placemarks = this.rec.placemarks.filter((m) => m.id !== id);
    this.rec.favourites = this.rec.favourites.filter((f) => f.key !== `m:${id}`);
  }

  toggleFavourite(entry) {
    const has = this.rec.favourites.some((f) => f.key === entry.key);
    this.rec.favourites = has ? this.rec.favourites.filter((f) => f.key !== entry.key) : [...this.rec.favourites, slim(entry)].slice(-40);
    return !has;
  }

  addRecent(entry) {
    this.rec.recents = [slim(entry), ...this.rec.recents.filter((r) => r.key !== entry.key)].slice(0, 8);
  }
}

const slim = ({ key, name, type, typeLabel, regionId, regionName, x, z, zoom, lat, lon, placeId, markerId, whole, landmark }) => ({ key, name, type, typeLabel, regionId, regionName, x, z, zoom, lat, lon, placeId, markerId, whole, landmark });

/** Starting weather and scenario chosen in the map editor. */
export function applyScenario(sim, doc) {
  const s = doc.settings ?? {};
  if (s.weather === 'clear') sim.weather.clear(sim.t, 24);
  if (s.weather === 'storm') sim.triggerStorm('town');
  if (s.scenario === 'eruption' && sim.volcano) sim.triggerEruption({ restlessMin: 10, activeMin: 150 });
  sim.events = sim.events.slice(-2);
}
