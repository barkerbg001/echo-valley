// Time semantics for regions that were not being simulated.
//
// A region only ticks while it is the active view. When it is reopened, `fastForwardTo` brings it
// to the world clock with a bounded amount of work:
//   - gaps up to EXACT_CATCHUP are simulated tick by tick (exact);
//   - longer gaps are "coarse": everyone is put where their day plan says they should be at
//     (target − EXACT_CATCHUP), vehicles are parked, and only the last EXACT_CATCHUP is simulated.
// Closures, opened shops, visit counts, forced weather and forced eruptions are kept either way
// (weather and volcano state are pure functions of time).
import { TICK_SECONDS, DAY } from './constants.js';

export const EXACT_CATCHUP = 2 * 3600; // game seconds simulated exactly on re-entry (3,600 ticks)

export const catchupMethods = {
  /** Returns { mode: 'none' | 'exact' | 'coarse', skipped, simulated } (game seconds). */
  fastForwardTo(target, { exact = EXACT_CATCHUP, onProgress = null } = {}) {
    target = Math.floor(target / TICK_SECONDS) * TICK_SECONDS;
    const from = this.t;
    if (target <= from) return { mode: 'none', skipped: 0, simulated: 0 };
    let mode = 'exact';
    if (target - from > exact) {
      mode = 'coarse';
      this.coarseJump(Math.floor((target - exact) / TICK_SECONDS) * TICK_SECONDS);
    }
    const start = this.t;
    while (this.t + TICK_SECONDS <= target) {
      this.tick();
      if (onProgress && this.t % 600 === 0) onProgress((this.t - start) / (target - start));
    }
    this.acc = 0;
    if (mode === 'coarse') this.log(`Time moved on while you were away — ${Math.round((target - from) / 3600)} hours passed here.`, { kind: 'time' });
    return { mode, skipped: start - from, simulated: target - start };
  },

  /** Jump the clock to `at` without simulating: settle everyone into a plausible state for that time. */
  coarseJump(at) {
    const day = Math.floor(at / DAY);
    this.t = at;
    this.acc = 0;
    // vehicles: taxis vanish, cars go home, ambient traffic waits at a junction, boats dock
    this.vehicles = this.vehicles.filter((v) => v.kind !== 'taxi');
    this.vehicleById = Object.fromEntries(this.vehicles.map((v) => [v.id, v]));
    this.spotOcc = {};
    const parking = this.world.parking;
    const park = (v, spotId) => {
      const s = parking?.spots[spotId];
      Object.assign(v, { state: 'parked', route: null, d: 0, dPrev: 0, speed: 0, holding: null, waited: 0, roadWait: null, destSpot: null, driverId: null, passengers: [], status: 'Parked', spot: s ? spotId : null });
      if (s) {
        v.x = v.px = s.x;
        v.z = v.pz = s.z;
        v.heading = s.rot;
        if (!s.shared) this.spotOcc[spotId] = v.id;
      }
    };
    for (const v of this.vehicles) {
      if (v.kind === 'car') park(v, v.homeSpot);
      else if (v.kind === 'boat') {
        const p = this.world.boatRoute[0];
        Object.assign(v, { state: 'docked', wp: 0, until: at + 600, purpose: 'Moored at the pier', x: p.x, z: p.z, px: p.x, pz: p.z });
      } else {
        const n = this.world.roads.nodes[v.target ?? v.at] ?? this.world.roads.nodes[v.at];
        if (n) Object.assign(v, { at: n.id, x: n.x, z: n.z, px: n.x, pz: n.z });
        Object.assign(v, { state: 'waiting', route: null, d: 0, dPrev: 0, speed: 0, holding: null, retryAt: at + 30, status: 'Stopped' });
      }
    }
    // hazards are re-derived from the volcano on the next tick
    this.hazards.clear();
    if (this.volcano) this.volcano.last = 'quiet';
    this.refreshBlocked();
    this.graphVersion++;
    this.travelCache.clear();
    // residents: where does today's plan say they are right now?
    for (const r of this.residents) {
      const history = r.history ?? [];
      this.initResident(r);
      r.history = history;
    }
    this.planAll(day);
    for (const r of this.residents) {
      let where = { placeId: r.homeId, type: 'home', reason: 'At home' };
      const past = r.agenda.filter((i) => i.at < at);
      for (const item of past) {
        if (item.dwell) continue; // short visits are over by now
        if (item.activity === 'home') where = { placeId: r.homeId, type: 'home', reason: 'At home' };
        else if (['work', 'school'].includes(item.activity) && this.places[item.placeId]) where = { placeId: item.placeId, type: item.activity, reason: item.reason };
      }
      r.agenda = r.agenda.filter((i) => i.at >= at);
      for (const p of r.plan) if (p.at < at && p.status === 'pending') p.status = 'done';
      const place = this.places[where.placeId];
      const n = this.graph.nodes[place.entrance];
      r.loc = place.id;
      r.node = place.entrance;
      r.x = r.px = n.x;
      r.z = r.pz = n.z;
      r.activity = { type: where.type, placeId: place.id, reason: where.reason, since: at, endsAt: null, returnTo: null };
      r.wakeAt = 0;
      // a driver who is away at work has the car with them
      if (r.drives && place.id !== r.homeId) {
        const car = this.vehicleById[`car-${r.householdId}`];
        const spot = car && this.parkingFor(place.id, r);
        if (car && spot && spot !== car.spot) {
          if (car.spot && this.spotOcc[car.spot] === car.id) delete this.spotOcc[car.spot];
          park(car, spot);
        }
      }
    }
    for (const g of this.animals) {
      g.target = null;
      g.until = at;
      g.px = g.x;
      g.pz = g.z;
    }
  },
};
