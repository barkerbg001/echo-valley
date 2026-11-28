// Vehicles: household cars, taxis, ambient city traffic and boats.
// Installed onto Simulation.prototype as a mixin. Cars move along road-graph polylines with
// 1 s substeps, keep spacing to the car ahead, and yield at junctions using node locks.
import { findPath } from './graph.js';
import { subRng, hashString } from './rng.js';
import { CAR_SPEED, BOAT_SPEED, TICK_SECONDS, formatClock } from './constants.js';
import { weatherSpeedFactor } from './weather.js';

const SUBSTEPS = 1;
const MIN_GAP = 7.5;
const LOCK_RADIUS = 9;
const SLIP_AFTER = 45; // seconds stuck before slipping through (deadlock breaker)
const CAR_COLORS = ['#c0392b', '#2e86de', '#f5f5f0', '#27ae60', '#8e44ad', '#f39c12', '#34495e', '#d35400', '#16a085', '#7f8c8d'];

export function routeFromPath(roads, path, startPt, endPt, startKey = null) {
  // Build a polyline with per-segment keys (directed edge ids) and node markers.
  const pts = [];
  const keys = [];
  const kinds = [];
  const push = (p, key, kind) => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last.x - p.x, last.z - p.z) < 0.01) {
      if (p.node) last.node = p.node;
      return;
    }
    if (pts.length) {
      keys.push(key);
      kinds.push(kind);
    }
    pts.push({ x: p.x, z: p.z, node: p.node ?? null });
  };
  push(startPt, null, 'street');
  for (let k = 0; k < path.edges.length; k++) {
    const e = roads.edges[path.edges[k]];
    const forward = e.a === path.nodes[k];
    const ep = forward ? e.pts : e.pts.slice().reverse();
    const key = `${e.id}${forward ? '>' : '<'}`;
    ep.forEach((p, n) => {
      const node = n === 0 ? path.nodes[k] : n === ep.length - 1 ? path.nodes[k + 1] : null;
      push({ x: p.x, z: p.z, node }, n === 0 ? startKey ?? key : key, e.kind);
    });
  }
  if (!path.edges.length) push({ ...roads.nodes[path.nodes[0]], node: path.nodes[0] }, startKey, 'street');
  push(endPt, null, 'street');
  if (pts.length < 2) {
    // start, junction and destination coincide: keep a valid (zero-length) segment
    pts.push({ x: endPt.x, z: endPt.z, node: null });
    keys.push(null);
    kinds.push('street');
  }
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
  return { pts, keys, kinds, cum, length: cum[cum.length - 1], edges: path.edges.slice() };
}

export function pointAt(route, d) {
  const { pts, cum } = route;
  if (d <= 0) return { x: pts[0].x, z: pts[0].z, seg: 0, heading: heading(pts[0], pts[1] ?? pts[0]) };
  let k = 1;
  while (k < cum.length - 1 && cum[k] < d) k++;
  const a = pts[k - 1];
  const b = pts[k];
  const L = cum[k] - cum[k - 1] || 1;
  const f = Math.min(1, Math.max(0, (d - cum[k - 1]) / L));
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, seg: k - 1, heading: heading(a, b) };
}

function heading(a, b) {
  return Math.atan2(b.x - a.x, b.z - a.z);
}

export const vehicleMethods = {
  initVehicles() {
    this.vehicles = [];
    this.vehicleById = {};
    this.spotOcc = {};
    this.taxiSeq = 0;
    if (!this.region) return;
    const w = this.world;
    // Household cars, parked at the kerb in front of each owning home.
    for (const hh of this.households) {
      if (!hh.carOwner) continue;
      const spotId = w.parking.homeSpot[hh.homeId];
      const color = CAR_COLORS[hashString(hh.id) % CAR_COLORS.length];
      this.addVehicle({ id: `car-${hh.id}`, kind: 'car', color, householdId: hh.id, ownerId: hh.carOwner, homeSpot: spotId, state: 'parked', spot: spotId });
    }
    // Ambient city traffic: loops between random city junctions.
    let cityNodes = w.roads.nodeOrder.filter((id) => w.roads.nodes[id].district === 'city');
    if (!cityNodes.length) cityNodes = w.roads.nodeOrder.slice();
    const rng = subRng(this.seed, 'traffic');
    const trafficN = cityNodes.length < 2 ? 0 : w.traffic?.cars ?? 7;
    for (let k = 0; k < trafficN; k++) {
      const start = rng.pick(cityNodes);
      const v = this.addVehicle({ id: `traffic-${k}`, kind: 'traffic', color: rng.pick(['#e8e8e0', '#555b66', '#b33939', '#2d6a9f', '#e1b12c']), state: 'parked', spot: null, at: start, trips: 0 });
      v.x = w.roads.nodes[start].x;
      v.z = w.roads.nodes[start].z;
      this.nextTrafficTrip(v);
    }
    // Delivery vans on the regional roads.
    let gateways = w.roads.nodeOrder.filter((id) => ['city', 'n1', 'n2'].includes(w.roads.nodes[id].district));
    if (!gateways.length) gateways = cityNodes;
    const vanN = gateways.length < 2 ? 0 : w.traffic?.vans ?? 2;
    for (let k = 0; k < vanN; k++) {
      const start = rng.pick(gateways);
      const v = this.addVehicle({ id: `van-${k}`, kind: 'van', color: '#f4f1e8', state: 'parked', spot: null, at: start, trips: 0 });
      v.x = w.roads.nodes[start].x;
      v.z = w.roads.nodes[start].z;
      this.nextTrafficTrip(v);
    }
    // Boats in the harbour.
    for (let k = 0; k < (w.boatRoute?.length >= 2 ? 2 : 0); k++) {
      const b = this.addVehicle({ id: `boat-${k}`, kind: 'boat', color: k ? '#d64541' : '#f2f2ea', name: k ? 'Fishing boat Kittiwake' : 'Harbour ferry Seaspray', state: 'docked', wp: 0, until: this.t + k * 1500, purpose: 'Moored at the pier' });
      const p = w.boatRoute[0];
      b.x = p.x + k * 6;
      b.z = p.z;
      b.px = b.x;
      b.pz = b.z;
    }
  },

  addVehicle(v) {
    const full = { x: 0, z: 0, px: 0, pz: 0, heading: 0, d: 0, dPrev: 0, speed: 0, route: null, holding: null, waited: 0, status: 'Parked', driverId: null, passengers: [], ...v };
    if (full.spot) {
      const s = this.world.parking.spots[full.spot];
      full.x = full.px = s.x;
      full.z = full.pz = s.z;
      full.heading = s.rot;
      this.spotOcc[full.spot] = full.id;
    }
    this.vehicles.push(full);
    this.vehicleById[full.id] = full;
    return full;
  },

  removeVehicle(v) {
    this.vehicles = this.vehicles.filter((x) => x !== v);
    delete this.vehicleById[v.id];
  },

  /** Plan a road route between two road nodes, honouring closures. */
  roadPath(from, to) {
    // Cached per closure state: ambient traffic re-plans constantly between a few junctions.
    if (this._roadCacheV !== this.graphVersion) {
      this._roadCache = new Map();
      this._roadCacheV = this.graphVersion;
    }
    const key = `${from}|${to}`;
    if (this._roadCache.has(key)) return this._roadCache.get(key);
    const p = findPath(this.world.roads, from, to, this.blocked);
    if (this._roadCache.size > 4000) this._roadCache.clear();
    this._roadCache.set(key, p);
    return p;
  },

  /** Pick a free parking spot for a destination place (null if none in that walking network). */
  parkingFor(placeId, driver) {
    const w = this.world;
    const place = this.places[placeId];
    if (!place) return null;
    if (driver && placeId === driver.homeId) return w.parking.homeSpot[placeId] ?? null;
    if (w.parking.placeSpot?.[placeId]) return w.parking.placeSpot[placeId];
    const comp = this.comp[place.entrance];
    // nearest lot / rank in the same walking network
    let best = null;
    for (const [lotId, spotIds] of Object.entries(w.parking.lots)) {
      const s0 = w.parking.spots[spotIds[0]];
      if (this.comp[s0.pedNode] !== comp) continue;
      const pn = this.graph.nodes[s0.pedNode];
      const en = this.graph.nodes[place.entrance];
      const d = Math.hypot(pn.x - en.x, pn.z - en.z);
      if (!best || d < best.d) best = { lotId, d };
    }
    if (best) {
      const free = w.parking.lots[best.lotId].find((id) => !this.spotOcc[id]);
      return free ?? w.parking.lots[best.lotId][hashString(driver?.id ?? 'x') % w.parking.lots[best.lotId].length];
    }
    // fall back to a kerb spot near the destination (e.g. visiting another neighbourhood)
    return null;
  },

  rankIn(comp) {
    for (const [plotId, spotId] of Object.entries(this.world.parking.rankSpot)) {
      if (this.comp[this.places[plotId].entrance] === comp) return { plotId, spotId };
    }
    return null;
  },

  /** Start a car/taxi drive from one spot to another. Returns false if no road route exists. */
  startDrive(v, fromSpotId, toSpotId, purpose) {
    const w = this.world;
    const a = w.parking.spots[fromSpotId] ?? { x: v.x, z: v.z, roadNode: v.at };
    const b = w.parking.spots[toSpotId];
    const path = this.roadPath(a.roadNode, b.roadNode);
    if (!path) return false;
    if (v.spot && this.spotOcc[v.spot] === v.id) delete this.spotOcc[v.spot];
    v.spot = null;
    v.route = routeFromPath(w.roads, path, { x: v.x, z: v.z }, { x: b.x, z: b.z });
    v.d = 0;
    v.dPrev = 0;
    v._seg = 0;
    v.speed = 0;
    v.state = 'driving';
    v.destSpot = toSpotId;
    v.purpose = purpose;
    v.departedAt = this.t;
    v.status = 'Driving';
    v.waited = 0;
    v.roadWait = null;
    if (!w.parking.spots[toSpotId].shared) this.spotOcc[toSpotId] ??= v.id; // reserve
    return true;
  },

  nextTrafficTrip(v) {
    const w = this.world;
    const rng = subRng(this.seed, 'traffic', v.id, v.trips++);
    this._trafficPools ??= {};
    let pool = (this._trafficPools[v.kind] ??= w.roads.nodeOrder.filter((id) => (v.kind === 'van' ? ['city', 'n1', 'n2'].includes(w.roads.nodes[id].district) : w.roads.nodes[id].district === 'city')));
    if (!pool.length) pool = this._trafficPools[v.kind] = w.roads.nodeOrder.slice();
    for (let k = 0; k < 6; k++) {
      const to = rng.pick(pool);
      if (to === v.at) continue;
      const path = this.roadPath(v.at, to);
      if (!path) continue;
      const n = w.roads.nodes[to];
      v.route = routeFromPath(w.roads, path, { x: v.x, z: v.z }, { x: n.x, z: n.z });
      v.d = 0;
      v.dPrev = 0;
      v._seg = 0;
      v.state = 'driving';
      v.target = to;
      v.purpose = v.kind === 'van' ? `Delivering to ${districtName(this, n.district)}` : w.custom ? 'Driving through town' : 'Driving around the city centre';
      v.status = 'Driving';
      return true;
    }
    v.state = 'waiting';
    v.status = 'Waiting — no open road';
    v.retryAt = this.t + 120;
    return false;
  },

  updateVehicles() {
    if (!this.vehicles.length) return;
    for (const v of this.vehicles) {
      v.px = v.x;
      v.pz = v.z;
      v.dPrev = v.d;
    }
    const dt = TICK_SECONDS / SUBSTEPS;
    if (this.vehicles.some((v) => v.state === 'driving')) for (let s = 0; s < SUBSTEPS; s++) this.vehicleSubstep(dt);
    for (const v of this.vehicles) {
      if (v.kind === 'boat') this.updateBoat(v);
      else if (v.state === 'waiting' && v.retryAt && this.t >= v.retryAt) this.retryVehicle(v);
    }
  },

  vehicleSubstep(dt) {
    const driving = this.vehicles.filter((v) => v.state === 'driving' && v.route);
    // index by current directed segment key
    const byKey = new Map();
    for (const v of driving) {
      const seg = segIndexFrom(v.route, v.d, v._seg ?? 0);
      v._seg = seg;
      v._segPos = v.d - v.route.cum[seg];
      const key = v.route.keys[seg] ?? `${v.id}-free`;
      v._key = key;
      if (!byKey.has(key)) byKey.set(key, []);
      byKey.get(key).push(v);
    }
    const locks = new Map();
    for (const v of driving) if (v.holding) locks.set(v.holding, v.id);
    for (const v of driving) {
      const r = v.route;
      const seg = v._seg;
      const segLen = r.cum[seg + 1] - r.cum[seg];
      const remainingSeg = segLen - v._segPos;
      const kind = r.kinds[seg] === 'regional' ? 'regional' : 'street';
      if (v._wxT !== this.t) {
        v._wx = this.weather ? this.weather.at(v.x, v.z, this.t).state : 'clear';
        v._wxT = this.t;
      }
      const wx = v._wx;
      const factor = weatherSpeedFactor(wx);
      const limit = CAR_SPEED[kind] * factor * (v.kind === 'van' ? 0.85 : 1);
      v.speed = Math.min(limit, v.speed + 3 * dt);
      let adv = v.speed * dt;
      let reason = factor < 1 ? `Slowed by ${wx}` : 'Driving';
      // spacing to the vehicle ahead on the same directed segment
      for (const o of byKey.get(v._key) ?? []) {
        if (o === v || o._segPos <= v._segPos) continue;
        const gap = o._segPos - v._segPos - MIN_GAP;
        if (gap < adv) {
          adv = Math.max(0, gap);
          reason = 'Queueing behind traffic';
        }
      }
      if (remainingSeg < adv + MIN_GAP + 4 && r.keys[seg + 1]) {
        for (const o of byKey.get(r.keys[seg + 1]) ?? []) {
          const gap = remainingSeg + o._segPos - MIN_GAP;
          if (gap < adv) {
            adv = Math.max(0, gap);
            reason = 'Queueing behind traffic';
          }
        }
      }
      // junction yielding: lock the node at the end of this segment
      const endNode = r.pts[seg + 1]?.node;
      if (endNode && this.world.roads.adj[endNode]?.length >= 3 && seg + 1 < r.pts.length - 1 && remainingSeg < Math.max(LOCK_RADIUS, adv + 4)) {
        const holder = locks.get(endNode);
        if (holder && holder !== v.id) {
          adv = Math.min(adv, Math.max(0, remainingSeg - 3));
          reason = 'Giving way at the junction';
        } else if (!holder) {
          locks.set(endNode, v.id);
          if (v.holding && v.holding !== endNode) locks.delete(v.holding);
          v.holding = endNode;
        }
      }
      if (adv < 0.05) {
        v.waited += dt;
        if (v.waited > SLIP_AFTER) adv = Math.min(2, v.speed * dt);
        v.speed = Math.min(v.speed, 2);
      } else v.waited = 0;
      v.d = Math.min(r.length, v.d + adv);
      // release a lock once clear of the junction
      if (v.holding) {
        let idx = -1;
        for (let n = Math.max(1, seg - 1); n < Math.min(r.pts.length, seg + 4); n++) if (r.pts[n].node === v.holding) {
          idx = n;
          break;
        }
        if (idx < 0 || v.d > r.cum[idx] + LOCK_RADIUS) {
          locks.delete(v.holding);
          v.holding = null;
        }
      }
      const p = pointAtSeg(r, v.d, seg);
      v.x = p.x;
      v.z = p.z;
      v.heading = p.heading;
      v.status = reason;
      if (v.d >= r.length - 1e-6) this.vehicleArrived(v);
    }
  },

  vehicleArrived(v) {
    if (v.holding) v.holding = null;
    const route = v.route;
    v.speed = 0;
    if (v.kind === 'traffic' || v.kind === 'van') {
      v.at = v.target;
      // brief stop (drop-off / delivery) before the next trip
      const pause = subRng(this.seed, 'traffic-stop', v.id, v.trips).int(20, v.kind === 'van' ? 300 : 120);
      v.state = 'waiting';
      v.retryAt = this.t + pause;
      v.status = v.kind === 'van' ? 'Making a delivery' : 'Stopped to drop someone off';
      return;
    }
    if (v.roadWait) {
      // reached the last open junction before a closure
      v.state = 'waiting';
      v.status = `Waiting — ${v.roadWait}`;
      v.retryAt = this.t + 60;
      return;
    }
    const spot = this.world.parking.spots[v.destSpot];
    v.route = null;
    v.state = 'parked';
    v.spot = v.destSpot;
    v.x = spot.x;
    v.z = spot.z;
    v.heading = spot.rot;
    this.spotOcc[v.spot] = v.id;
    v.status = 'Parked';
    const riders = [v.driverId, ...v.passengers].filter(Boolean);
    v.driverId = v.kind === 'taxi' ? v.driverId : null;
    v.passengers = [];
    for (const rid of riders) {
      if (v.kind === 'taxi' && rid === v.driverId) continue;
      this.alight(this.byId[rid], v);
    }
    if (v.kind === 'taxi') {
      if (v.returning) {
        delete this.spotOcc[v.spot];
        this.removeVehicle(v);
        return;
      }
      // head back to the home rank
      delete this.spotOcc[v.spot];
      v.returning = true;
      if (!this.startDrive(v, v.spot, v.homeRank, 'Returning to the taxi rank')) this.removeVehicle(v);
    }
  },

  retryVehicle(v) {
    v.retryAt = null;
    if (v.kind === 'traffic' || v.kind === 'van') {
      this.nextTrafficTrip(v);
      return;
    }
    const dest = this.world.parking.spots[v.destSpot];
    const atNode = v.route?.pts.at(-1)?.node ?? v.waitNode;
    this.rerouteVehicle(v, atNode, dest);
  },

  /** Reroute after a closure: finish the current segment, then take a new path. */
  rerouteVehicle(v, fromNode = null, dest = null) {
    const w = this.world;
    dest ??= w.parking.spots[v.destSpot];
    if (!dest) return;
    let start;
    let prefix;
    if (v.state === 'driving' && v.route) {
      const seg = segIndex(v.route, v.d);
      // continue to the next node on the route (even across a just-closed segment)
      let k = seg + 1;
      while (k < v.route.pts.length - 1 && !v.route.pts[k].node) k++;
      start = v.route.pts[k].node;
      prefix = { pts: v.route.pts.slice(seg + 1, k + 1), key: v.route.keys[seg], kinds: v.route.kinds.slice(seg, k) };
      if (!start) return;
    } else {
      start = fromNode;
      prefix = { pts: [], kinds: [] };
    }
    const path = findPath(w.roads, start, dest.roadNode, this.blocked);
    const cur = { x: v.x, z: v.z };
    if (!path) {
      // drive to the last reachable node and wait there
      const pts = [cur, ...prefix.pts];
      v.route = buildSimpleRoute(pts, v.route?.keys?.[segIndex(v.route, v.d)] ?? null);
      v.d = 0;
      v.dPrev = 0;
      v._seg = 0;
      v.roadWait = 'road ahead closed';
      v.waitNode = start;
      v.state = pts.length > 1 ? 'driving' : 'waiting';
      v.status = 'Road closed — finding a way round';
      if (v.state === 'waiting') v.retryAt = this.t + 60;
      this.noteDisruption(v, 'Road closed — waiting for it to reopen');
      return;
    }
    const tail = routeFromPath(w.roads, path, w.roads.nodes[start], { x: dest.x, z: dest.z });
    const pts = [cur, ...prefix.pts, ...tail.pts.slice(1)];
    const keys = [v.route?.keys?.[segIndex(v.route, v.d)] ?? null];
    for (let k = 1; k < prefix.pts.length; k++) keys.push(keys[0]);
    keys.push(...tail.keys);
    const kinds = [...(prefix.kinds.length ? prefix.kinds : ['street']), ...tail.kinds];
    while (kinds.length < keys.length) kinds.push('street');
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
    const before = v.route?.length ? v.route.length - v.d : 0;
    v.route = { pts, keys: keys.slice(0, pts.length - 1), kinds: kinds.slice(0, pts.length - 1), cum, length: cum.at(-1), edges: path.edges };
    v.d = 0;
    v.dPrev = 0;
    v._seg = 0;
    v.state = 'driving';
    v.roadWait = null;
    if (before && v.route.length > before + 20) this.noteDisruption(v, `Detour: +${Math.round(v.route.length - before)} m`);
  },

  noteDisruption(v, text) {
    v.disruption = { t: this.t, text };
    const who = v.driverId ? this.byId[v.driverId] : null;
    if (who) this.remember(who, text);
  },

  /** Called after closures change: reroute any vehicle whose remaining route uses a closed edge. */
  roadsChanged(changedEdge = null) {
    for (const v of this.vehicles) {
      if (v.kind === 'boat') continue;
      if (v.state === 'waiting') {
        this.retryVehicle(v);
        continue;
      }
      if (v.state !== 'driving' || !v.route) continue;
      const seg = segIndex(v.route, v.d);
      const rest = v.route.keys.slice(seg + 1).map((k) => k && k.slice(0, -1));
      const hit = changedEdge ? rest.includes(changedEdge) : rest.some((e) => e && this.blocked.has(e));
      if (hit || (!changedEdge && v.roadWait)) {
        if (v.kind === 'traffic' || v.kind === 'van') {
          const n = v.route.pts.slice(seg + 1).find((p) => p.node);
          if (n) {
            v.route = buildSimpleRoute([{ x: v.x, z: v.z }, ...v.route.pts.slice(seg + 1, v.route.pts.indexOf(n) + 1)], v.route.keys[seg]);
            v.d = 0;
            v.dPrev = 0;
            v._seg = 0;
            v.target = n.node;
          }
        } else this.rerouteVehicle(v);
      }
    }
  },

  updateBoat(b) {
    const w = this.world;
    const route = w.boatRoute;
    const pier = route[0];
    const storm = this.weather?.at(b.x, b.z, this.t).state === 'storm';
    if (b.state === 'docked') {
      if (storm) {
        b.purpose = 'Sheltering in the harbour from the storm';
        b.until = Math.max(b.until, this.t + 600);
        return;
      }
      if (this.t >= b.until) {
        b.state = 'sailing';
        b.wp = 1;
        b.purpose = b.kind === 'boat' && b.id === 'boat-0' ? 'Harbour cruise along the coast' : 'Heading out to the fishing grounds';
      }
      return;
    }
    let target = storm ? pier : route[b.wp % route.length];
    if (storm && b.purpose !== 'Returning to harbour — storm warning') b.purpose = 'Returning to harbour — storm warning';
    let rem = BOAT_SPEED * TICK_SECONDS * (storm ? 1.2 : 1);
    while (rem > 0) {
      const dx = target.x - b.x;
      const dz = target.z - b.z;
      const L = Math.hypot(dx, dz);
      if (L <= rem) {
        b.x = target.x;
        b.z = target.z;
        rem -= L;
        if (storm || b.wp % route.length === 0) {
          b.state = 'docked';
          b.until = this.t + 20 * 60;
          b.purpose = storm ? 'Sheltering in the harbour from the storm' : `Moored at the pier until ${formatClock(this.t + 1200)}`;
          b.wp = 0;
          return;
        }
        b.wp++;
        target = route[b.wp % route.length];
      } else {
        b.x += (dx / L) * rem;
        b.z += (dz / L) * rem;
        b.heading = Math.atan2(dx, dz);
        rem = 0;
      }
    }
  },

  vehicleInfo(id) {
    const v = this.vehicleById[id];
    if (!v) return null;
    const label = { car: 'Car', taxi: 'Minibus taxi', traffic: 'City traffic', van: 'Delivery van', boat: 'Boat' }[v.kind];
    const driver = v.driverId ? this.byId[v.driverId] : null;
    const owner = v.ownerId ? this.byId[v.ownerId] : null;
    const dest = v.destSpot ? this.places[this.world.parking.spots[v.destSpot]?.placeId] : null;
    const wx = this.weather?.at(v.x, v.z, this.t);
    return {
      id: v.id, kind: v.kind, label, name: v.name ?? (owner ? `${owner.surname} family car` : label), color: v.color,
      state: v.state, status: v.kind === 'boat' ? v.purpose : v.state === 'parked' ? `Parked${v.spot ? ` at ${this.places[this.world.parking.spots[v.spot]?.placeId]?.name ?? 'the kerb'}` : ''}` : v.status,
      purpose: v.purpose ?? null,
      driver: driver ? { id: driver.id, name: driver.name } : null,
      passengers: v.passengers.map((p) => ({ id: p, name: this.byId[p].name })),
      destination: dest ? { id: dest.id, name: dest.name } : null,
      speedKmh: v.state === 'driving' ? Math.round(((v.d - v.dPrev) / TICK_SECONDS) * 3.6) : 0,
      remaining: v.route ? Math.round(v.route.length - v.d) : 0,
      disruption: v.disruption && this.t - v.disruption.t < 3600 ? v.disruption.text : null,
      weather: wx?.state ?? 'clear',
      route: v.route ? v.route.pts.slice(segIndex(v.route, v.d) + 1).map((p) => ({ x: p.x, z: p.z })) : null,
    };
  },
};

export function segIndexFrom(route, d, hint = 0) {
  const { cum } = route;
  let k = Math.max(1, Math.min(hint + 1, cum.length - 1));
  if (cum[k - 1] > d) k = 1;
  while (k < cum.length - 1 && cum[k] < d) k++;
  return k - 1;
}

function pointAtSeg(route, d, hint) {
  const k = segIndexFrom(route, d, hint) + 1;
  const { pts, cum } = route;
  const a = pts[k - 1];
  const b = pts[k];
  const L = cum[k] - cum[k - 1] || 1;
  const f = Math.min(1, Math.max(0, (d - cum[k - 1]) / L));
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, heading: heading(a, b) };
}

export function segIndex(route, d) {
  const { cum } = route;
  let k = 1;
  while (k < cum.length - 1 && cum[k] < d) k++;
  return k - 1;
}

function buildSimpleRoute(pts, key) {
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
  return { pts: pts.map((p) => ({ x: p.x, z: p.z, node: p.node ?? null })), keys: pts.slice(1).map(() => key), kinds: pts.slice(1).map(() => 'street'), cum, length: cum.at(-1), edges: [] };
}

function districtName(sim, id) {
  return sim.world.districts?.find((d) => d.id === id)?.name ?? 'the region';
}
