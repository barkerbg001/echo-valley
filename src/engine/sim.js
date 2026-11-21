// Fixed-tick simulation for a regional world (or a single legacy neighbourhood).
// Plain JS, no DOM/WebGL dependencies.
import { generateWorld, placeFromPlot, shopBuilding } from './generate.js';
import { generateRegion, HAZARD_RADIUS } from './region.js';
import { generatePopulation, generateRegionPopulation } from './population.js';
import { planDay, ERRAND_REASONS } from './schedule.js';
import { findPath, distancesFrom } from './graph.js';
import { subRng, hashString } from './rng.js';
import { SHOP_TYPES, PLAYER_SHOP_TYPES } from './catalog.js';
import { WeatherSystem } from './weather.js';
import { VolcanoSystem } from './volcano.js';
import { vehicleMethods, segIndex, pointAt } from './vehicles.js';
import { animalMethods } from './animals.js';
import { catchupMethods } from './catchup.js';
import {
  TICK_SECONDS, WALK_SPEED, DAY, START_TIME, SAVE_VERSION, weekday, timeOfDay, formatClock, formatDayTime,
} from './constants.js';

const ACTIVITY_LABELS = {
  home: 'At home',
  work: 'Working',
  school: 'At school',
  commute: 'Away — working in the city',
  park: 'Relaxing in the park',
  shopping: 'Shopping',
  walking: 'Walking',
  waiting: 'Waiting',
  outing: 'Out for the day',
  hike: 'Hiking',
  driving: 'Driving',
  riding: 'In a taxi',
};
const OUTDOOR = new Set(['park', 'outing', 'hike']);

export class SaveError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SaveError';
  }
}

export class Simulation {
  /** Create a regional world from a seed, warmed up to Monday 06:30. */
  static create(seed, { startTime = START_TIME, style = 'coastal', names = null } = {}) {
    const world = generateRegion(seed, { style, names });
    const pop = generateRegionPopulation(world);
    const sim = new Simulation(world, pop);
    sim.runUntil(startTime);
    sim.events = [];
    sim.log(`Welcome to ${world.names.city} and its neighbourhoods (seed “${world.seed}”).`);
    return sim;
  }

  /** A simulation over a prebuilt world (custom maps). The world is used as-is, never regenerated. */
  static fromWorld(world, pop, { startTime = START_TIME, warm = true } = {}) {
    const sim = new Simulation(world, pop);
    if (warm) sim.runUntil(startTime);
    else sim.coarseJump(Math.floor(startTime / TICK_SECONDS) * TICK_SECONDS); // settle everyone for that time of day
    sim.events = [];
    sim.log(`Welcome to ${world.names.city}.`);
    return sim;
  }

  /** The original single-neighbourhood world (used for legacy saves and focused tests). */
  static createNeighbourhood(seed, { startTime = START_TIME } = {}) {
    const world = generateWorld(seed);
    const pop = generatePopulation(world);
    const sim = new Simulation(world, pop);
    sim.runUntil(startTime);
    sim.events = [];
    sim.log(`Welcome to the neighbourhood (seed “${world.seed}”).`);
    return sim;
  }

  constructor(world, pop, { restoring = false, state = null } = {}) {
    this.world = world;
    this.seed = world.seed;
    this.region = world.kind === 'region';
    this.graph = world.graph;
    this.places = world.places;
    this.parks = {};
    this.hubs = {};
    for (const p of world.plots) {
      const key = p.district ?? 'main';
      if (p.kind === 'park') this.parks[key] = p.id;
      if (p.kind === 'hub') this.hubs[key] = p.id;
    }
    this.parkId = this.parks.main ?? this.parks.n1 ?? null;
    this.hubId = this.hubs.main ?? this.hubs.n1;
    this.households = pop.households;
    this.residents = pop.residents;
    this.byId = {};
    for (const r of this.residents) this.byId[r.id] = r;
    this.t = 0;
    this.acc = 0;
    this.closures = new Set();
    this.hazards = new Set();
    this.blocked = new Set();
    this.openedShops = [];
    this.events = [];
    this.visits = {};
    this.visitLog = [];
    this.graphVersion = 0;
    this.travelCache = new Map();
    this.listeners = new Set();
    this.stats = { weatherSkips: 0, weatherEarlyHome: 0, hazardReroutes: 0, drives: 0, taxis: 0, arrivals: {} };
    this.computeComponents();
    this.weather = this.region ? new WeatherSystem(this.seed, state?.weather) : null;
    this.volcano = this.region && world.volcano ? new VolcanoSystem(this.seed, state?.volcano, { dormant: !!world.volcano.dormant }) : null;
    this.volcanoState = this.volcano ? this.volcano.statusAt(0) : { status: 'quiet' };
    this.vehicles = [];
    this.vehicleById = {};
    this.spotOcc = {};
    this.animals = [];
    if (!restoring) {
      for (const r of this.residents) this.initResident(r);
      this.planAll(0);
      this.initVehicles();
      this.initAnimals();
    }
  }

  computeComponents() {
    // Walking networks (ignoring closures): each district, the coast and the wilderness.
    this.comp = {};
    let c = 0;
    for (const id of this.graph.nodeOrder) {
      if (this.comp[id] !== undefined) continue;
      const stack = [id];
      this.comp[id] = c;
      while (stack.length) {
        const n = stack.pop();
        for (const { to } of this.graph.adj[n]) {
          if (this.comp[to] === undefined) {
            this.comp[to] = c;
            stack.push(to);
          }
        }
      }
      c++;
    }
  }

  parkFor(r) {
    if (r.parkId !== undefined) return r.parkId;
    return this.parks[r.districtId ?? 'main'] ?? this.parkId;
  }

  hubFor(r) {
    return this.hubs[r.districtId ?? 'main'] ?? this.hubId;
  }

  districtName(id) {
    return this.world.districts?.find((d) => d.id === id)?.name ?? id ?? this.world.names?.city ?? '';
  }

  // ---------------------------------------------------------------------------
  // Time

  /** Advance by game seconds (from playback). Runs whole ticks; keeps the remainder. */
  advance(gameSeconds, maxTicks = 600) {
    this.acc += gameSeconds;
    let n = 0;
    while (this.acc >= TICK_SECONDS && n < maxTicks) {
      this.acc -= TICK_SECONDS;
      this.tick();
      n++;
    }
    if (n >= maxTicks) this.acc = Math.min(this.acc, TICK_SECONDS * 2); // drop backlog rather than spiral
    return n;
  }

  /** Interpolation factor between previous and current tick positions. */
  get alpha() {
    return Math.min(1, this.acc / TICK_SECONDS);
  }

  runUntil(time) {
    while (this.t + TICK_SECONDS <= time) this.tick();
    this.acc = 0;
  }

  runTicks(n) {
    for (let k = 0; k < n; k++) this.tick();
  }

  tick() {
    const prevDay = Math.floor(this.t / DAY);
    this.t += TICK_SECONDS;
    const day = Math.floor(this.t / DAY);
    if (day !== prevDay) this.planAll(day);
    if (this.volcano) this.updateHazards();
    const t = this.t;
    for (const r of this.residents) {
      // idle and settled: nothing to do until the next scheduled event
      if (r.wakeAt > t && !r.travel && !r.waiting && !r.inVehicle && r.px === r.x && r.pz === r.z) continue;
      r.px = r.x;
      r.pz = r.z;
      this.updateResident(r);
    }
    if (this.region) {
      this.updateVehicles();
      for (const v of this.vehicles) {
        if (!v.driverId && !v.passengers.length) continue;
        for (const id of v.driverId ? [v.driverId, ...v.passengers] : v.passengers) {
          const r = this.byId[id];
          if (!r || r.inVehicle !== v.id) continue;
          r.px = v.px;
          r.pz = v.pz;
          r.x = v.x;
          r.z = v.z;
        }
      }
      this.updateAnimals();
    }
  }

  planAll(d) {
    for (const r of this.residents) {
      const items = planDay(this, r, d);
      r.agenda.push(...items);
      r.agenda.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
      r.wakeAt = 0;
      r.plan = [...r.plan.filter((p) => p.status === 'pending' && p.at >= d * DAY - DAY), ...items.map((i) => ({ ...i, status: 'pending' }))].slice(-14);
    }
  }

  // ---------------------------------------------------------------------------
  // Volcano hazard

  updateHazards() {
    const st = this.volcano.statusAt(this.t);
    this.volcanoState = st;
    const last = this.volcano.last;
    if (st.status === last) return;
    this.volcano.last = st.status;
    const name = this.world.volcano.name;
    if (st.status === 'active') {
      const h = this.world.hazard;
      const ids = this.graph.edgeOrder.filter((id) => {
        const e = this.graph.edges[id];
        if (e.kind !== 'trail') return false;
        const a = this.graph.nodes[e.a];
        const b = this.graph.nodes[e.b];
        return [a, b, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }].some((p) => Math.hypot(p.x - h.x, p.z - h.z) < h.r);
      });
      const onTrail = this.residents.filter((r) => r.travel && r.travel.edges.slice(r.travel.i).some((e) => ids.includes(e))).length;
      for (const id of ids) this.hazards.add(id);
      this.refreshBlocked();
      // Anyone already up at the crater leaves straight away.
      for (const r of this.residents) {
        if (r.loc && !r.travel && this.inHazard(this.places[r.loc]?.entrance)) {
          r.activity = { ...r.activity, endsAt: this.t, returnTo: r.homeId, reason: 'Evacuating — the volcano is erupting' };
          r.wakeAt = 0;
          this.remember(r, `Evacuated ${this.places[r.loc].name} as ${name} erupted`);
          this.stats.hazardReroutes++;
        }
      }
      const trails = [...new Set(ids.map((id) => this.graph.edges[id].label))].join(' and ');
      this.log(`🌋 ${name} is erupting! ${trails} closed within ${HAZARD_RADIUS} m of the crater.${onTrail ? ` ${onTrail} hiker${onTrail === 1 ? '' : 's'} turned back.` : ''}`, { kind: 'volcano', status: 'active' });
      this.graphChanged();
    } else {
      if (last === 'active' && this.hazards.size) {
        this.hazards.clear();
        this.refreshBlocked();
        this.log(`${name} has calmed down — the crater trails have reopened.`, { kind: 'volcano', status: st.status });
        this.graphChanged();
      } else if (st.status === 'restless') this.log(`${name} is restless — steam and tremors around the crater.`, { kind: 'volcano', status: 'restless' });
      else this.log(`${name} has settled back to quiet.`, { kind: 'volcano', status: 'quiet' });
    }
  }

  refreshBlocked() {
    this.blocked = new Set([...this.closures, ...this.hazards]);
  }

  inHazard(nodeId) {
    const n = nodeId && this.graph.nodes[nodeId];
    const h = this.world.hazard;
    return !!(n && h && this.hazards.size && Math.hypot(n.x - h.x, n.z - h.z) < h.r);
  }

  /** Closed edges that apply to a walk starting at `anchor` (evacuees may use hazard-closed trails to get out). */
  blockedFor(anchor) {
    return this.inHazard(anchor) ? this.closures : this.blocked;
  }

  // ---------------------------------------------------------------------------
  // Residents

  initResident(r) {
    const home = this.places[r.homeId];
    const n = this.graph.nodes[home.entrance];
    r.loc = r.homeId;
    r.node = home.entrance;
    r.x = r.px = n.x;
    r.z = r.pz = n.z;
    r.spot = null;
    r.travel = null;
    r.waiting = null;
    r.inVehicle = null;
    r.journey = null;
    r.agenda = [];
    r.plan = [];
    r.history = [];
    r.activity = { type: 'home', placeId: r.homeId, reason: 'At home', since: 0, endsAt: null, returnTo: null };
  }

  updateResident(r) {
    if (r.inVehicle) return; // riding: agenda resumes after arrival
    // Idle residents sleep until their next scheduled event (cheap fast-forward).
    if (!r.travel && !r.waiting && r.wakeAt > this.t) return;
    while (r.agenda.length && r.agenda[0].at <= this.t) {
      const item = r.agenda.shift();
      this.startItem(r, item);
      if (r.inVehicle) return;
    }
    if (this.weather && r.loc && !r.travel && OUTDOOR.has(r.activity.type) && r.activity.endsAt != null && this.t % 300 === 0) {
      const wx = this.weather.at(r.x, r.z, this.t).state;
      if (wx === 'rain' || wx === 'storm') {
        r.activity = { ...r.activity, endsAt: this.t, reason: `${wx === 'storm' ? 'A storm' : 'Rain'} rolled in — cutting the visit short` };
        this.stats.weatherEarlyHome++;
        this.remember(r, `${wx === 'storm' ? 'Storm' : 'Rain'} cut the visit to ${this.places[r.loc]?.name} short`);
      }
    }
    if (!r.travel && !r.waiting && r.activity.endsAt != null && this.t >= r.activity.endsAt) this.startReturn(r);
    if (r.waiting && this.t >= r.waiting.retryAt) this.retryWaiting(r);
    if (r.travel) this.move(r);
    if (!r.travel && !r.waiting && !r.inVehicle) {
      let w = r.agenda.length ? r.agenda[0].at : Infinity;
      if (r.activity.endsAt != null) w = Math.min(w, r.activity.endsAt, OUTDOOR.has(r.activity.type) && this.weather ? Math.ceil((this.t + 1) / 300) * 300 : Infinity);
      r.wakeAt = w;
    } else r.wakeAt = 0;
  }

  /** Wake a resident so external changes (closures, sandbox) are noticed next tick. */
  wake(r) {
    r.wakeAt = 0;
  }

  setPlanStatus(r, itemId, status) {
    const p = r.plan.find((x) => x.id === itemId);
    if (p) p.status = status;
  }

  startItem(r, item) {
    let target;
    if (item.activity === 'shopping') {
      const from = this.currentAnchorNode(r);
      const choice = this.chooseShop(item.category, from, item.dwell, r);
      if (!choice) {
        this.setPlanStatus(r, item.id, 'skipped');
        this.remember(r, `Wanted to go shopping (${item.category}) but nothing suitable was open or reachable`);
        return;
      }
      target = {
        placeId: choice.place.id, activity: 'shopping', category: item.category, dwell: item.dwell, returnTo: item.returnTo,
        reason: choice.reason, itemId: item.id,
      };
    } else {
      target = { placeId: item.placeId, activity: item.activity, dwell: item.dwell ?? null, returnTo: item.returnTo ?? null, reason: item.reason, itemId: item.id };
    }
    // Weather: outdoor plans are dropped when it is raining at the destination.
    if (this.weather && OUTDOOR.has(target.activity)) {
      const dest = this.places[target.placeId];
      const n = dest && this.graph.nodes[dest.entrance];
      const wx = n ? this.weather.at(n.x, n.z, this.t).state : 'clear';
      if (wx === 'rain' || wx === 'storm') {
        this.setPlanStatus(r, item.id, 'skipped');
        this.stats.weatherSkips++;
        this.remember(r, `Skipped ${target.reason.toLowerCase()} — ${wx} at ${dest.name}`);
        if (r.loc === r.homeId) r.activity = { ...r.activity, reason: `Staying in — ${wx} at ${dest.name}` };
        return;
      }
    }
    this.setPlanStatus(r, item.id, 'started');
    r.waiting = null;
    if (!r.travel && r.loc === target.placeId) {
      r.activity = { type: target.activity, placeId: target.placeId, reason: target.reason, since: this.t, endsAt: target.dwell ? this.t + target.dwell : null, returnTo: target.returnTo };
      return;
    }
    this.goTo(r, target);
  }

  homeTarget(r, reason) {
    return { placeId: r.homeId, activity: 'home', reason, dwell: null, returnTo: null };
  }

  startReturn(r) {
    const back = r.activity.returnTo ?? r.homeId;
    const prev = r.activity;
    r.activity = { ...prev, endsAt: null };
    if (back === r.loc) return;
    const place = this.places[back];
    if (back === r.homeId) {
      this.goTo(r, this.homeTarget(r, `Finished ${ACTIVITY_LABELS[prev.type]?.toLowerCase() ?? 'out'} — heading home`));
    } else {
      this.goTo(r, { placeId: back, activity: place.kind === 'school' ? 'school' : 'work', reason: `Heading back to ${place.name}`, dwell: null, returnTo: null });
    }
  }

  /** Graph node the resident's next route would start from. */
  currentAnchorNode(r) {
    if (r.travel) {
      const tr = r.travel;
      const next = tr.pts[tr.i + 1];
      if (next?.node) return next.node;
      return tr.pts[tr.i].node ?? r.node;
    }
    if (r.waiting) return r.waiting.node;
    return this.places[r.loc]?.entrance ?? r.node;
  }

  /**
   * Begin travelling to target. Works from home/places, mid-route (reroute) and waiting.
   * Never teleports: the route always starts at the resident's current position.
   * Destinations in another walking network are reached by car or taxi.
   */
  goTo(r, target) {
    const cur = { x: r.x, z: r.z, node: null };
    let prefix;
    let prefixEdges;
    let anchor;
    if (r.travel) {
      const tr = r.travel;
      const e = tr.edges[tr.i];
      const next = tr.pts[tr.i + 1];
      if (e && this.closures.has(e)) {
        // Standing on a segment that just closed: leave it by the nearest end.
        const E = this.graph.edges[e];
        const na = this.graph.nodes[E.a];
        const nb = this.graph.nodes[E.b];
        anchor = Math.hypot(na.x - r.x, na.z - r.z) <= Math.hypot(nb.x - r.x, nb.z - r.z) ? E.a : E.b;
        prefix = [cur, this.nodePt(anchor)];
        prefixEdges = [e];
      } else if (e && this.hazards.has(e)) {
        // On a trail closed by the eruption: head for the end further from the crater.
        const E = this.graph.edges[e];
        const h = this.world.hazard;
        const na = this.graph.nodes[E.a];
        const nb = this.graph.nodes[E.b];
        anchor = Math.hypot(na.x - h.x, na.z - h.z) >= Math.hypot(nb.x - h.x, nb.z - h.z) ? E.a : E.b;
        prefix = [cur, this.nodePt(anchor)];
        prefixEdges = [e];
      } else if (next?.node) {
        anchor = next.node;
        prefix = [cur, next];
        prefixEdges = [e];
      } else {
        // On the short off-network leg to/from a standing spot.
        const back = tr.pts[tr.i];
        anchor = back.node ?? r.node;
        prefix = [cur, this.nodePt(anchor)];
        prefixEdges = [null];
      }
    } else if (r.waiting) {
      anchor = r.waiting.node;
      prefix = [cur];
      prefixEdges = [];
      if (Math.hypot(this.graph.nodes[anchor].x - r.x, this.graph.nodes[anchor].z - r.z) > 0.01) {
        prefix.push(this.nodePt(anchor));
        prefixEdges.push(null);
      }
    } else {
      const place = this.places[r.loc];
      anchor = place?.entrance ?? r.node;
      prefix = [cur];
      prefixEdges = [];
      if (r.spot) {
        prefix.push(this.nodePt(anchor));
        prefixEdges.push(null);
      } else {
        prefix[0] = this.nodePt(anchor);
      }
    }
    const dest = this.places[target.placeId];
    // Cross-network trip: walk to the car or taxi rank first.
    let leg = null;
    let goal = dest?.entrance;
    if (this.region && dest && this.comp[anchor] !== this.comp[dest.entrance]) {
      leg = this.chooseRide(r, anchor, dest);
      if (!leg) {
        this.handleUnreachable(r, target, anchor, prefix, prefixEdges, 'no car or taxi');
        return false;
      }
      goal = leg.node;
    } else if (this.world.driveFar && dest && r.drives) {
      // Custom maps: one walking network, so car owners drive when the trip is long.
      const far = this.driveLeg(r, anchor, dest, target);
      if (far) {
        leg = far;
        goal = far.node;
      }
    }
    const path = dest ? findPath(this.graph, anchor, goal, this.blockedFor(anchor)) : null;
    r.waiting = null;
    if (!path) {
      this.handleUnreachable(r, target, anchor, prefix, prefixEdges);
      return false;
    }
    const pts = [...prefix];
    const edges = [...prefixEdges];
    for (let k = 1; k < path.nodes.length; k++) {
      pts.push(this.nodePt(path.nodes[k]));
      edges.push(path.edges[k - 1]);
    }
    if (pts.length === 1 || pts[pts.length - 1].node !== goal) {
      pts.push(this.nodePt(goal));
      edges.push(null);
    }
    // Standing spot inside parks, beaches, lookouts and the taxi rank.
    let spot = null;
    if (!leg && dest.spots?.length && (OUTDOOR.has(target.activity) || (target.activity === 'work' && dest.kind === 'hub'))) {
      spot = dest.spots[hashString(`${r.id}|${Math.floor(this.t / 600)}`) % dest.spots.length];
      pts.push({ x: spot.x, z: spot.z, node: null });
      edges.push(null);
    }
    const leaving = !r.travel && r.loc;
    r.travel = { pts, edges, i: 0, s: 0, target, spot, length: path.length, leg };
    r.loc = null;
    r.spot = null;
    if (leaving || !r.activity || r.activity.type !== 'walking') {
      r.activity = { type: 'walking', placeId: target.placeId, reason: target.reason, since: this.t, endsAt: null, returnTo: null };
    } else {
      r.activity = { ...r.activity, placeId: target.placeId, reason: target.reason };
    }
    return true;
  }

  /** How to reach another district: the household car (if parked nearby) or a taxi rank. */
  chooseRide(r, anchor, dest) {
    const comp = this.comp[anchor];
    const parking = this.world.parking;
    if (r.drives) {
      const car = this.vehicleById[`car-${r.householdId}`];
      if (car && car.state === 'parked' && car.spot) {
        const s = parking.spots[car.spot];
        if (this.comp[s.pedNode] === comp) return { kind: 'car', vehicleId: car.id, node: s.pedNode, spotId: car.spot };
      }
    }
    const from = this.rankIn(comp);
    const to = this.rankIn(this.comp[dest.entrance]);
    if (from && to) return { kind: 'taxi', node: parking.spots[from.spotId].pedNode, spotId: from.spotId, destSpot: to.spotId };
    return null;
  }

  /** Car leg for a long trip inside one walking network, or null when walking is the better choice. */
  driveLeg(r, anchor, dest, target) {
    const a = this.graph.nodes[anchor];
    const b = this.graph.nodes[dest.entrance];
    if (!a || !b || Math.hypot(a.x - b.x, a.z - b.z) < this.world.driveFar) return null;
    const car = this.vehicleById[`car-${r.householdId}`];
    if (!car || car.state !== 'parked' || !car.spot) return null;
    const from = this.world.parking.spots[car.spot];
    const toId = this.parkingFor(target.placeId, r);
    const to = toId && this.world.parking.spots[toId];
    if (!from || !to || toId === car.spot || this.comp[from.pedNode] !== this.comp[anchor]) return null;
    const pn = this.graph.nodes[from.pedNode];
    if (Math.hypot(pn.x - a.x, pn.z - a.z) > 160) return null; // the car is not close by
    if (!this.roadPath(from.roadNode, to.roadNode)) return null;
    return { kind: 'car', vehicleId: car.id, node: from.pedNode, spotId: car.spot };
  }

  board(r, leg, target) {
    const dest = this.places[target.placeId];
    let v;
    let toSpot;
    if (leg.kind === 'car') {
      v = this.vehicleById[leg.vehicleId];
      toSpot = this.parkingFor(target.placeId, r);
      if (!v || v.state !== 'parked' || !toSpot) {
        r.loc = null;
        this.handleUnreachable(r, target, leg.node, [{ x: r.x, z: r.z }], [], 'no parking');
        return;
      }
      if (!this.startDrive(v, v.spot, toSpot, `${r.first} driving to ${dest.name}`)) {
        this.handleUnreachable(r, target, leg.node, [{ x: r.x, z: r.z }], [], 'road closed');
        return;
      }
      v.driverId = r.id;
      this.stats.drives++;
      r.activity = { type: 'driving', placeId: target.placeId, reason: target.reason, since: this.t, endsAt: null, returnTo: null };
      this.remember(r, `Set off by car for ${dest.name}`);
    } else {
      v = this.addVehicle({ id: `taxi-${this.taxiSeq++}`, kind: 'taxi', color: '#f2c94c', homeRank: leg.spotId, state: 'parked', spot: leg.spotId, name: 'Minibus taxi' });
      if (!this.startDrive(v, leg.spotId, leg.destSpot, `Taxi to ${this.places[this.world.parking.spots[leg.destSpot].placeId].name}`)) {
        this.removeVehicle(v);
        this.handleUnreachable(r, target, leg.node, [{ x: r.x, z: r.z }], [], 'road closed');
        return;
      }
      v.passengers = [r.id];
      this.stats.taxis++;
      r.activity = { type: 'riding', placeId: target.placeId, reason: target.reason, since: this.t, endsAt: null, returnTo: null };
      this.remember(r, `Caught a taxi towards ${dest.name}`);
    }
    r.inVehicle = v.id;
    r.journey = { target, vehicleId: v.id, kind: leg.kind };
    r.travel = null;
    r.loc = null;
    r.waiting = null;
  }

  alight(r, v) {
    if (!r) return;
    const spot = this.world.parking.spots[v.spot];
    const target = r.journey?.target;
    r.inVehicle = null;
    r.journey = null;
    r.x = v.x;
    r.z = v.z;
    r.px = r.x;
    r.pz = r.z;
    r.node = spot.pedNode;
    r.loc = null;
    r.spot = { x: r.x, z: r.z };
    this.remember(r, `Parked at ${this.places[spot.placeId]?.name ?? 'the kerb'}`);
    if (target) this.goTo(r, target);
    else this.goTo(r, this.homeTarget(r, 'Heading home'));
    r.spot = null;
  }

  nodePt(id) {
    const n = this.graph.nodes[id];
    return { x: n.x, z: n.z, node: id };
  }

  handleUnreachable(r, target, anchor, prefix, prefixEdges, why = null) {
    const dest = this.places[target.placeId];
    const name = dest?.name ?? 'destination';
    const isHome = target.placeId === r.homeId;
    const hazard = this.hazards.size > 0 && dest && ['lookout', 'lake'].includes(dest.kind);
    // Hikes switch to another reachable spot in the same wilderness.
    if (!isHome && target.activity === 'hike') {
      for (const alt of ['lake', 'lookout']) {
        if (alt === target.placeId || !this.places[alt]) continue;
        if (this.comp[this.places[alt].entrance] !== this.comp[anchor]) continue;
        if (!findPath(this.graph, anchor, this.places[alt].entrance, this.blockedFor(anchor))) continue;
        const reason = `${name} is cut off${hazard ? ' — the eruption closed the trail' : ''}, heading to ${this.places[alt].name} instead`;
        this.remember(r, reason);
        if (hazard) this.stats.hazardReroutes++;
        this.goTo(r, { ...target, placeId: alt, reason });
        return;
      }
    }
    // Leisure trips fall back to going home straight away.
    if (!isHome && ['shopping', 'park', 'outing', 'hike'].includes(target.activity)) {
      const home = this.places[r.homeId];
      const homeOk = this.comp[home.entrance] === this.comp[anchor] ? !!findPath(this.graph, anchor, home.entrance, this.blockedFor(anchor)) : this.region;
      if (homeOk) {
        this.remember(r, `Couldn't find an open route to ${name}${why ? ` (${why})` : ''}`);
        if (hazard) this.stats.hazardReroutes++;
        if (r.loc === r.homeId && !r.travel) {
          r.activity = { type: 'home', placeId: r.homeId, reason: `Stayed home — no open route to ${name}`, since: this.t, endsAt: null, returnTo: null };
          return;
        }
        r.waiting = null;
        this.goTo(r, this.homeTarget(r, `No open route to ${name}${hazard ? ' (volcanic closure)' : ''} — heading home instead`));
        return;
      }
    }
    // Otherwise wait (at the nearest network node) and retry periodically and on any change.
    const reason = `Waiting — every route to ${name} is closed${why ? ` (${why})` : ''}`;
    r.waiting = { target, node: anchor, since: this.t, retryAt: this.t + 60, giveUpAt: this.t + 30 * 60 };
    const indoors = !r.travel && r.loc;
    if (!indoors && prefix.length > 1) {
      r.travel = { pts: prefix, edges: prefixEdges, i: 0, s: 0, target: { kind: 'wait', placeId: target.placeId, reason }, spot: null, length: 0 };
      r.loc = null;
    } else if (!indoors) {
      r.travel = null;
    }
    r.activity = { type: 'waiting', placeId: target.placeId, reason, since: this.t, endsAt: null, returnTo: null, indoors: !!indoors };
    this.remember(r, `Route to ${name} blocked — waiting`);
  }

  retryWaiting(r) {
    const w = r.waiting;
    if (!w) return;
    const dest = this.places[w.target.placeId];
    const crossing = this.region && dest && this.comp[w.node] !== this.comp[dest.entrance];
    const ok = dest && (crossing ? !!this.chooseRide(r, w.node, dest) : findPath(this.graph, w.node, dest.entrance, this.blocked));
    if (ok) {
      const target = w.target;
      this.remember(r, `A route to ${dest.name} opened up`);
      r.waiting = null;
      this.goTo(r, target);
      return;
    }
    if (this.t >= w.giveUpAt && w.target.placeId !== r.homeId) {
      const home = this.places[r.homeId];
      const sameNet = this.comp[home.entrance] === this.comp[w.node];
      if (!sameNet || findPath(this.graph, w.node, home.entrance, this.blocked)) {
        r.waiting = null;
        this.remember(r, `Gave up on reaching ${dest?.name}`);
        if (r.loc === r.homeId && !r.travel) {
          r.activity = { type: 'home', placeId: r.homeId, reason: `Stayed home — couldn't reach ${dest?.name}`, since: this.t, endsAt: null, returnTo: null };
        } else {
          this.goTo(r, this.homeTarget(r, `Gave up on reaching ${dest?.name} — heading home`));
        }
        return;
      }
    }
    w.retryAt = this.t + 60;
  }

  move(r) {
    const tr = r.travel;
    let rem = WALK_SPEED * TICK_SECONDS * (r.traits?.walkJitter ?? 1);
    while (rem > 0) {
      const a = tr.pts[tr.i];
      const b = tr.pts[tr.i + 1];
      if (!b) {
        this.arrive(r);
        return;
      }
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (tr.s + rem >= L) {
        rem -= L - tr.s;
        tr.i++;
        tr.s = 0;
        if (b.node) r.node = b.node;
        if (tr.i >= tr.pts.length - 1) {
          r.x = b.x;
          r.z = b.z;
          this.arrive(r);
          return;
        }
      } else {
        tr.s += rem;
        rem = 0;
        const f = L > 0 ? tr.s / L : 1;
        r.x = a.x + (b.x - a.x) * f;
        r.z = a.z + (b.z - a.z) * f;
      }
    }
  }

  arrive(r) {
    const tr = r.travel;
    const target = tr.target;
    r.travel = null;
    const last = tr.pts[tr.pts.length - 1];
    r.x = last.x;
    r.z = last.z;
    if (target.kind === 'wait') {
      r.loc = null;
      r.activity = { type: 'waiting', placeId: target.placeId, reason: target.reason, since: this.t, endsAt: null, returnTo: null };
      return;
    }
    if (tr.leg) {
      this.board(r, tr.leg, target);
      return;
    }
    const place = this.places[target.placeId];
    r.node = place.entrance;
    r.loc = place.id;
    r.spot = tr.spot ? { x: tr.spot.x, z: tr.spot.z } : null;
    if (target.activity === 'shopping' && !this.isOpen(place, this.t)) {
      // Arrived after closing: try another shop, otherwise go home.
      const alt = this.chooseShop(target.category, place.entrance, target.dwell, r, place.id);
      this.remember(r, `${place.name} was closed on arrival`);
      if (alt) this.goTo(r, { ...target, placeId: alt.place.id, reason: `${place.name} had closed — trying ${alt.place.name}` });
      else this.goTo(r, this.homeTarget(r, `${place.name} had closed — heading home`));
      return;
    }
    r.activity = {
      type: target.activity, placeId: place.id, reason: target.reason, since: this.t,
      endsAt: target.dwell ? this.t + target.dwell : null, returnTo: target.returnTo ?? null,
    };
    this.visits[place.id] = (this.visits[place.id] ?? 0) + 1;
    this.stats.arrivals[place.kind] = (this.stats.arrivals[place.kind] ?? 0) + 1;
    if (target.itemId) this.setPlanStatus(r, target.itemId, 'done');
    this.remember(r, `Arrived at ${place.name}`);
    if (place.playerBuilt) {
      this.visitLog.push({ t: this.t, residentId: r.id, placeId: place.id });
      if (this.visitLog.length > 300) this.visitLog.shift();
      this.log(`${r.name} visited the new ${place.name}.`, { residentId: r.id, placeId: place.id });
    }
  }

  remember(r, text) {
    r.history.push({ t: this.t, text });
    if (r.history.length > 12) r.history.shift();
  }

  log(text, extra = {}) {
    this.events.push({ t: this.t, text, ...extra });
    if (this.events.length > 60) this.events.shift();
  }

  // ---------------------------------------------------------------------------
  // Destinations

  isOpen(place, time) {
    if (!place?.hours) return true;
    const h = place.hours[weekday(time)];
    if (!h) return false;
    const tod = timeOfDay(time);
    return tod >= h[0] && tod < h[1];
  }

  shopsFor(category) {
    return Object.values(this.places)
      .filter((p) => p.kind === 'shop' && p.category === category)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  dwellRange(category) {
    const meta = Object.values(SHOP_TYPES).find((m) => m.category === category);
    return meta ? meta.dwell : [10, 20];
  }

  categoryOpenWindow(category, wd) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of this.shopsFor(category)) {
      const h = p.hours[wd];
      if (!h) continue;
      lo = Math.min(lo, h[0]);
      hi = Math.max(hi, h[1]);
    }
    return lo < hi ? [lo, hi] : null;
  }

  /** Pick the nearest (by route distance) shop that will be open on arrival and for the visit. */
  chooseShop(category, fromNode, dwell = 600, r = null, exclude = null) {
    const dist = distancesFrom(this.graph, fromNode, this.blocked);
    let best = null;
    let considered = 0;
    for (const p of this.shopsFor(category)) {
      if (p.id === exclude) continue;
      const d = dist[p.entrance];
      if (d === undefined) continue;
      const eta = this.t + d / WALK_SPEED;
      if (!this.isOpen(p, eta) || !this.isOpen(p, eta + Math.max(60, dwell - 60))) continue;
      considered++;
      if (!best || d < best.d - 1e-6) best = { place: p, d };
    }
    if (!best) return null;
    const label = (SHOP_TYPES[best.place.shopType]?.label ?? 'shop').toLowerCase();
    const what = ERRAND_REASONS[category] ?? 'Shopping';
    const more = considered > 1 ? `nearest open ${label}` : `the only open ${label}`;
    best.reason = `${what} at ${best.place.name} — ${more} (${Math.round(best.d)} m walk)${best.place.playerBuilt ? ', new in town' : ''}`;
    return best;
  }

  estimateTravel(fromPlaceId, toPlaceId) {
    const key = `${fromPlaceId}|${toPlaceId}|${this.graphVersion}`;
    let v = this.travelCache.get(key);
    if (v === undefined) {
      const a = this.places[fromPlaceId];
      const b = this.places[toPlaceId];
      if (a && b && this.region && this.comp[a.entrance] !== this.comp[b.entrance]) {
        const na = this.graph.nodes[a.entrance];
        const nb = this.graph.nodes[b.entrance];
        v = Math.round((Math.hypot(na.x - nb.x, na.z - nb.z) * 1.35) / 10 + 420);
      } else {
        const p = a && b ? findPath(this.graph, a.entrance, b.entrance, this.blocked) : null;
        v = p ? Math.round(p.length / WALK_SPEED) : 900;
      }
      if (this.travelCache.size > 5000) this.travelCache.clear();
      this.travelCache.set(key, v);
    }
    return v;
  }

  // ---------------------------------------------------------------------------
  // Interventions

  edgeById(id) {
    return this.graph.edges[id] ?? this.world.roads?.edges[id] ?? null;
  }

  closableEdges() {
    return this.graph.edgeOrder.filter((id) => this.graph.edges[id].closable);
  }

  closableRoads() {
    return this.world.roads ? this.world.roads.edgeOrder.filter((id) => this.world.roads.edges[id].closable) : [];
  }

  residentsUsingEdge(edgeId) {
    return this.residents.filter((r) => r.travel && r.travel.edges.slice(r.travel.i).includes(edgeId)).map((r) => r.id);
  }

  vehiclesUsingEdge(edgeId) {
    return this.vehicles.filter((v) => v.state === 'driving' && v.route && v.route.keys.slice(segIndex(v.route, v.d)).some((k) => k && k.slice(0, -1) === edgeId)).map((v) => v.id);
  }

  closeEdge(edgeId) {
    const e = this.edgeById(edgeId);
    if (!e || !e.closable) throw new Error(`Edge ${edgeId} cannot be closed`);
    if (this.closures.has(edgeId)) return { affected: [], vehicles: [] };
    const affected = this.residentsUsingEdge(edgeId);
    const vehicles = this.vehiclesUsingEdge(edgeId);
    this.closures.add(edgeId);
    this.refreshBlocked();
    this.graphChanged(edgeId);
    const parts = [];
    if (affected.length || !vehicles.length) parts.push(`${affected.length} walker${affected.length === 1 ? '' : 's'}`);
    if (vehicles.length) parts.push(`${vehicles.length} vehicle${vehicles.length === 1 ? '' : 's'}`);
    this.log(`Closed ${e.label.toLowerCase()}. ${parts.join(' and ')} rerouted.`, { edgeId });
    for (const id of affected) this.remember(this.byId[id], `Rerouted — ${e.label.toLowerCase()} closed`);
    return { affected, vehicles };
  }

  reopenEdge(edgeId) {
    if (!this.closures.has(edgeId)) return false;
    this.closures.delete(edgeId);
    this.refreshBlocked();
    this.graphChanged();
    this.log(`Reopened ${this.edgeById(edgeId).label.toLowerCase()}.`, { edgeId });
    return true;
  }

  toggleEdge(edgeId) {
    return this.closures.has(edgeId) ? this.reopenEdge(edgeId) : this.closeEdge(edgeId);
  }

  graphChanged(changedEdge = null) {
    this.graphVersion++;
    this.travelCache.clear();
    for (const r of this.residents) {
      r.wakeAt = 0;
      if (r.inVehicle) continue;
      if (r.waiting) this.retryWaiting(r);
      else if (r.travel) this.goTo(r, r.travel.target);
    }
    if (this.region) this.roadsChanged(changedEdge && this.world.roads.edges[changedEdge] ? changedEdge : null);
    this.emit();
  }

  vacantPlots() {
    return this.world.plots.filter((p) => p.kind === 'vacant');
  }

  openShop(plotId, type = 'corner', { silent = false } = {}) {
    const plot = this.world.plots.find((p) => p.id === plotId);
    if (!plot || plot.kind !== 'vacant') throw new Error('That plot is not available for a shop');
    if (!PLAYER_SHOP_TYPES.includes(type)) throw new Error(`Unknown shop type ${type}`);
    const meta = SHOP_TYPES[type];
    const rng = subRng(this.seed, 'player-shop', plotId, type);
    plot.kind = 'shop';
    plot.shopType = type;
    plot.playerBuilt = true;
    const used = new Set(Object.values(this.places).map((p) => p.name));
    plot.name = meta.names.find((n) => !used.has(n)) ?? `${plot.street} ${meta.label}`;
    plot.building = shopBuilding(plot.rect, plot.face, rng, meta.color);
    plot.vacantLook = null;
    // Move the entrance node to the new shop door and refresh the connector length.
    const door = this.graph.nodes[plot.door];
    door.x = plot.building.door.x;
    door.z = plot.building.door.z;
    for (const { edge } of this.graph.adj[plot.door]) {
      const E = this.graph.edges[edge];
      const a = this.graph.nodes[E.a];
      const b = this.graph.nodes[E.b];
      E.length = Math.hypot(a.x - b.x, a.z - b.z);
      E.label = `Entrance to ${plot.name}`;
    }
    const place = placeFromPlot(plot);
    if (plot.district) place.district = plot.district;
    this.places[plot.id] = place;
    this.openedShops.push({ plotId, type, t: this.t });
    if (!silent) {
      this.log(`${plot.name} opened at ${plot.address} (${meta.label}, ${formatClock(meta.hours[0]?.[0] ?? 0)}–${formatClock(meta.hours[0]?.[1] ?? 0)}).`, { placeId: plot.id });
      this.graphChanged();
    } else {
      this.graphVersion++;
      this.travelCache.clear();
    }
    return place;
  }

  // ---------------------------------------------------------------------------
  // Sandbox scenarios (regional worlds)

  landmark(id) {
    return this.world.landmarks?.find((l) => l.id === id) ?? null;
  }

  triggerStorm(targetId = 'n1') {
    const lm = this.landmark(targetId) ?? this.landmark('n1') ?? this.world.landmarks?.[1] ?? { x: 0, z: 0, name: this.world.names?.city ?? 'the map' };
    const cell = this.weather.forceStorm({ x: lm.x, z: lm.z }, this.t, `Storm over ${lm.name}`);
    this.log(`⛈ A storm is sweeping in over ${lm.name}.`, { kind: 'weather', cellId: cell.id });
    return cell;
  }

  clearWeather() {
    this.weather.clear(this.t, 6);
    this.log('☀ Skies cleared across the region.', { kind: 'weather' });
  }

  triggerEruption(opts = {}) {
    if (!this.volcano) return null;
    const e = this.volcano.forceEruption(this.t, opts);
    this.updateHazards();
    this.log(`Tremors under ${this.world.volcano.name} — an eruption is building.`, { kind: 'volcano' });
    return e;
  }

  /** Send a car-owning resident who is at home on a hike to the crater lookout right now. */
  sendHiker() {
    const cands = this.residents.filter((r) => r.drives && r.loc === r.homeId && !r.travel && !r.inVehicle && this.vehicleById[`car-${r.householdId}`]?.state === 'parked');
    const r = cands[0];
    if (!r || !this.places.lookout) return null;
    const item = { id: `${r.id}-hike-${this.t}`, at: this.t, activity: 'hike', placeId: 'lookout', dwell: 40 * 60, returnTo: r.homeId, reason: 'Hiking up to the crater lookout' };
    r.plan.push({ ...item, status: 'pending' });
    this.startItem(r, item);
    this.log(`${r.name} set off to hike up ${this.world.volcano.name}.`, { residentId: r.id });
    return r.id;
  }

  regionStatus() {
    if (!this.region) return null;
    const w = this.world;
    const spots = w.statusAreas ?? [
      ...w.districts.map((d) => ({ id: d.id, name: d.name, x: d.center.x, z: d.center.z })),
      { id: 'beach', name: w.names.beach, x: w.beach.center.x, z: w.beach.center.z },
      { id: 'wild', name: w.names.forest, x: w.trailhead.x, z: w.trailhead.z },
      { id: 'volcano', name: w.volcano.name, x: w.volcano.x, z: w.volcano.z },
    ];
    return {
      areas: spots.map((s) => ({ ...s, weather: this.weather.at(s.x, s.z, this.t).state })),
      volcano: w.volcano ? { name: w.volcano.name, status: this.volcanoState.status, until: this.volcanoState.until, dormant: !!w.volcano.dormant } : null,
      cells: this.weather.activeCells(this.t),
      hazards: this.hazards.size,
      closures: this.closures.size,
    };
  }

  // ---------------------------------------------------------------------------
  // Queries for the UI

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn(this);
  }

  isVisible(r) {
    if (r.inVehicle) return false;
    if (r.travel) return true;
    if (r.activity.type === 'waiting' && !r.activity.indoors) return true;
    if (r.loc && r.spot && (OUTDOOR.has(r.activity.type) || r.activity.type === 'work')) return true;
    return false;
  }

  activityLabel(r) {
    if (r.inVehicle) {
      const dest = this.places[r.journey?.target.placeId];
      return r.journey?.kind === 'taxi' ? `In a taxi to ${dest?.name}` : `Driving to ${dest?.name}`;
    }
    if (r.travel) {
      const dest = this.places[r.travel.target.placeId];
      if (r.travel.target.kind === 'wait') return 'Waiting for a route';
      if (r.travel.leg?.kind === 'car') return `Walking to the car (then driving to ${dest?.name})`;
      if (r.travel.leg?.kind === 'taxi') return `Walking to the taxi rank (bound for ${dest?.name})`;
      return `Walking to ${dest?.name ?? 'somewhere'}`;
    }
    const place = this.places[r.activity.placeId];
    switch (r.activity.type) {
      case 'home': return 'At home';
      case 'work': return `Working at ${place?.name}`;
      case 'school': return `At ${place?.name}`;
      case 'commute': return 'Away — working in the city';
      case 'park': return `Relaxing in ${place?.name}`;
      case 'shopping': return `Shopping at ${place?.name}`;
      case 'outing': return `Visiting ${place?.name}`;
      case 'hike': return `Hiking at ${place?.name}`;
      case 'waiting': return 'Waiting — route blocked';
      default: return ACTIVITY_LABELS[r.activity.type] ?? r.activity.type;
    }
  }

  residentInfo(id) {
    const r = this.byId[id];
    if (!r) return null;
    const hh = this.households.find((h) => h.id === r.householdId);
    const home = this.places[r.homeId];
    const destId = r.inVehicle ? r.journey?.target.placeId : r.travel ? r.travel.target.placeId : r.waiting ? r.waiting.target.placeId : r.activity.placeId;
    const dest = this.places[destId];
    const work = r.workplaceId ? this.places[r.workplaceId] : null;
    const car = this.vehicleById[`car-${r.householdId}`];
    const v = r.inVehicle ? this.vehicleById[r.inVehicle] : null;
    let workName = null;
    if (work) {
      if (r.role === 'commuter' && !r.cityJob) workName = 'Works in the city (via the taxi rank)';
      else workName = r.cityJob ? `${work.name}, ${this.districtName('city')}` : work.name;
    }
    return {
      id: r.id, name: r.name, age: r.age, role: r.role, color: r.color, cityJob: !!r.cityJob,
      district: r.districtId ? this.districtName(r.districtId) : null,
      household: { id: hh.id, name: `${hh.surname} household`, members: hh.members.map((m) => ({ id: m, name: this.byId[m].name, role: this.byId[m].role })) },
      home: { id: home.id, name: home.address },
      workplace: work ? { id: work.id, name: workName } : r.schoolId ? { id: r.schoolId, name: this.places[r.schoolId].name } : null,
      activity: this.activityLabel(r),
      activityType: r.inVehicle ? (r.journey?.kind === 'taxi' ? 'riding' : 'driving') : r.travel ? (r.travel.target.kind === 'wait' ? 'waiting' : 'walking') : r.activity.type,
      destination: dest ? { id: dest.id, name: dest.name } : null,
      reason: r.waiting ? r.activity.reason : r.inVehicle ? r.journey?.target.reason : r.travel ? r.travel.target.reason : r.activity.reason,
      waiting: !!r.waiting,
      visible: this.isVisible(r),
      vehicle: v ? { id: v.id, name: v.kind === 'taxi' ? 'Minibus taxi' : 'Family car', status: v.status } : null,
      car: r.drives && car ? { id: car.id } : null,
      plan: r.plan.map((p) => ({ id: p.id, time: formatDayTime(p.at), at: p.at, activity: p.activity, reason: p.reason, status: p.status, place: p.placeId ? this.places[p.placeId]?.name : null, category: p.category })),
      history: r.history.slice().reverse().map((h) => ({ time: formatDayTime(h.t), text: h.text })),
      route: v?.route ? [{ x: v.x, z: v.z }, ...v.route.pts.slice(segIndex(v.route, v.d) + 1).map((p) => ({ x: p.x, z: p.z }))] : this.remainingRoute(r),
      routeEdges: r.travel ? r.travel.edges.slice(r.travel.i).filter(Boolean) : [],
    };
  }

  remainingRoute(r) {
    if (!r.travel) return null;
    const tr = r.travel;
    return [{ x: r.x, z: r.z }, ...tr.pts.slice(tr.i + 1).map((p) => ({ x: p.x, z: p.z }))];
  }

  placeInfo(id) {
    const plot = this.world.plots.find((p) => p.id === id);
    if (!plot) return null;
    const place = this.places[id];
    const base = { id, kind: plot.kind, name: plot.name ?? (plot.kind === 'vacant' ? 'Vacant plot' : plot.address), address: plot.address, district: plot.district ? this.districtName(plot.district) : null };
    if (plot.kind === 'vacant') return { ...base, vacant: true, description: 'An empty plot. Use “Open a shop” to build here.' };
    const inside = this.residents.filter((r) => r.loc === id && !r.travel).map((r) => ({ id: r.id, name: r.name, activity: this.activityLabel(r) }));
    const heading = this.residents.filter((r) => (r.travel && r.travel.target.placeId === id) || (r.inVehicle && r.journey?.target.placeId === id)).map((r) => ({ id: r.id, name: r.name }));
    const info = { ...base, inside, heading, visits: this.visits[id] ?? 0 };
    const pos = this.graph.nodes[place?.entrance];
    if (this.weather && pos) info.weather = this.weather.at(pos.x, pos.z, this.t).state;
    if (plot.kind === 'house') {
      const hh = this.households.find((h) => h.homeId === id);
      info.description = hh ? `Home of the ${hh.surname} household${hh.carOwner ? ' · owns a car' : ''}` : 'House';
      info.groups = [{ title: 'Residents', people: hh ? hh.members.map((m) => ({ id: m, name: this.byId[m].name, detail: roleLabel(this.byId[m]) })) : [] }];
    } else if (plot.kind === 'shop') {
      const meta = SHOP_TYPES[place.shopType];
      info.description = `${meta.label}${place.playerBuilt ? ' (opened by you)' : ''}`;
      info.hours = place.hours.map((h, i) => ({ day: i, hours: h ? `${formatClock(h[0])}–${formatClock(h[1])}` : 'Closed' }));
      info.openNow = this.isOpen(place, this.t);
      info.groups = [{ title: 'Staff', people: this.residents.filter((r) => r.workplaceId === id).map((r) => ({ id: r.id, name: r.name, detail: r.shift?.kind === 'early' ? 'Early shift' : r.shift?.kind === 'late' ? 'Late shift' : 'Full day' })) }];
      if (place.playerBuilt) {
        const visitors = this.visitLog.filter((v) => v.placeId === id).slice(-8).reverse();
        info.groups.push({ title: 'Recent customers', people: visitors.map((v) => ({ id: v.residentId, name: this.byId[v.residentId].name, detail: formatDayTime(v.t) })) });
      }
    } else if (plot.kind === 'office' || plot.kind === 'civic') {
      info.description = plot.kind === 'civic' ? 'Town Hall — council offices, weekdays 09:00–16:30' : `${this.world.custom ? 'Workplace' : 'Offices'} — weekdays 08:30–17:30`;
      info.hours = place.hours.map((h, i) => ({ day: i, hours: h ? `${formatClock(h[0])}–${formatClock(h[1])}` : 'Closed' }));
      info.openNow = this.isOpen(place, this.t);
      info.groups = [{ title: this.world.custom ? 'Staff' : 'Staff (commute in)', people: this.residents.filter((r) => r.workplaceId === id).map((r) => ({ id: r.id, name: r.name, detail: `${this.districtName(r.districtId)}${r.drives ? ' · drives' : ' · taxi'}` })) }];
    } else if (plot.kind === 'carpark') {
      const ids = this.world.parking?.lots[id] ?? [];
      const parked = this.vehicles.filter((v) => v.state === 'parked' && ids.includes(v.spot));
      info.description = `Car park · ${parked.length}/${ids.length} bays in use`;
      info.groups = [{ title: 'Parked cars', people: parked.map((v) => ({ id: v.ownerId, name: `${this.byId[v.ownerId]?.surname ?? ''} family car`, detail: this.byId[v.ownerId]?.name })) }];
    } else if (plot.kind === 'school') {
      info.description = 'School — lessons weekdays 08:00 to 14:30/15:00';
      info.groups = [
        { title: 'Teachers', people: this.residents.filter((r) => r.role === 'teacher' && r.workplaceId === id).map((r) => ({ id: r.id, name: r.name, detail: 'Teacher' })) },
        { title: 'Students', people: this.residents.filter((r) => r.schoolId === id).map((r) => ({ id: r.id, name: r.name, detail: `Age ${r.age}` })) },
      ];
    } else if (plot.kind === 'park') {
      info.description = 'Public park — open all day';
    } else if (plot.kind === 'hub') {
      info.description = this.region ? 'Taxi rank — minibus taxis run between the neighbourhoods and the city' : 'Taxi rank — commuters catch taxis to the city here';
      info.groups = [
        { title: 'Rank marshals', people: this.residents.filter((r) => r.role === 'marshal' && r.workplaceId === id).map((r) => ({ id: r.id, name: r.name, detail: r.shift.kind === 'night' ? 'Night shift' : 'Early shift' })) },
      ];
      if (!this.region) info.groups.push({ title: 'Commuters', people: this.residents.filter((r) => r.role === 'commuter').map((r) => ({ id: r.id, name: r.name, detail: r.activity.type === 'commute' ? 'In the city' : '' })) });
    } else if (plot.kind === 'beach') {
      info.description = 'Sandy beach — popular on dry weekends';
    } else if (plot.kind === 'harbour') {
      info.description = 'Harbour and pier — boats moor at the end of the pier';
    } else if (plot.kind === 'lake') {
      info.description = 'Lake in the hills — reached by the trail from the trailhead car park';
    } else if (plot.description) {
      info.description = plot.description;
    } else if (plot.kind === 'lookout') {
      const closed = this.hazards.size > 0;
      info.description = closed ? 'Crater lookout — CLOSED: trails near the summit are shut during the eruption' : 'Crater lookout on the volcano’s rim — reached by the Crater and Ridge trails';
    }
    return info;
  }

  // ---------------------------------------------------------------------------
  // Persistence

  serialize() {
    return {
      version: SAVE_VERSION,
      kind: this.region ? 'region' : 'neighbourhood',
      savedAt: null,
      seed: this.seed,
      gen: this.world.custom ? { custom: true } : this.world.style && this.world.style !== 'coastal' || this.world.nameOverride ? { style: this.world.style, names: this.world.nameOverride ?? null } : undefined,
      t: this.t,
      acc: this.acc,
      closures: [...this.closures],
      hazards: [...this.hazards],
      openedShops: this.openedShops.slice(),
      households: this.households,
      residents: this.residents.map((r) => ({ ...r })),
      visits: { ...this.visits },
      visitLog: this.visitLog.slice(),
      events: this.events.slice(),
      stats: this.stats,
      vehicles: this.vehicles.map((v) => ({ ...v })),
      animals: this.animals.map((a) => ({ ...a })),
      spotOcc: { ...this.spotOcc },
      taxiSeq: this.taxiSeq ?? 0,
      weather: this.weather?.serialize() ?? null,
      volcano: this.volcano?.serialize() ?? null,
    };
  }

  /** `world` (optional) is a prebuilt world to restore onto — required for custom maps. */
  static restore(raw, { world: given = null } = {}) {
    if (!raw || typeof raw !== 'object') throw new SaveError('Save is empty');
    if (raw.version !== SAVE_VERSION) throw new SaveError(`Unsupported save version ${raw.version} (older single-neighbourhood saves are not supported)`);
    if (typeof raw.seed !== 'string' || !Number.isFinite(raw.t) || !Array.isArray(raw.residents)) throw new SaveError('Save is missing required fields');
    const data = JSON.parse(JSON.stringify(raw));
    const legacy = data.kind === 'neighbourhood';
    if (data.gen?.custom && !given) throw new SaveError('This save belongs to a custom map and needs its map data');
    const world = given ?? (legacy ? generateWorld(data.seed) : generateRegion(data.seed, { style: data.gen?.style ?? 'coastal', names: data.gen?.names ?? null }));
    const sim = new Simulation(world, { households: data.households, residents: data.residents }, { restoring: true, state: data });
    for (const s of data.openedShops ?? []) sim.openShop(s.plotId, s.type, { silent: true });
    sim.openedShops = (data.openedShops ?? []).slice();
    for (const id of data.closures ?? []) {
      if (!sim.edgeById(id)?.closable) throw new SaveError(`Save references unknown path ${id}`);
      sim.closures.add(id);
    }
    for (const id of data.hazards ?? []) if (sim.graph.edges[id]) sim.hazards.add(id);
    sim.refreshBlocked();
    sim.t = data.t;
    sim.acc = Number.isFinite(data.acc) ? data.acc : 0;
    sim.visits = data.visits ?? {};
    sim.visitLog = data.visitLog ?? [];
    sim.events = data.events ?? [];
    if (data.stats) sim.stats = { ...sim.stats, ...data.stats };
    for (const r of sim.residents) {
      if (!sim.places[r.homeId]) throw new SaveError(`Resident ${r.id} has an unknown home`);
      if (!Number.isFinite(r.x) || !Number.isFinite(r.z)) throw new SaveError(`Resident ${r.id} has an invalid position`);
      if (r.travel && (!Array.isArray(r.travel.pts) || r.travel.pts.length < 2)) throw new SaveError(`Resident ${r.id} has a broken route`);
      r.inVehicle ??= null;
      r.journey ??= null;
    }
    if (sim.region) {
      sim.vehicles = data.vehicles ?? [];
      sim.vehicleById = Object.fromEntries(sim.vehicles.map((v) => [v.id, v]));
      sim.spotOcc = data.spotOcc ?? {};
      sim.taxiSeq = data.taxiSeq ?? 0;
      sim.animals = data.animals ?? [];
      for (const r of sim.residents) if (r.inVehicle && !sim.vehicleById[r.inVehicle]) throw new SaveError(`Resident ${r.id} is in a missing vehicle`);
      if (sim.volcano) sim.volcanoState = sim.volcano.statusAt(sim.t);
    }
    sim.graphVersion++;
    return sim;
  }
}

Object.assign(Simulation.prototype, vehicleMethods, animalMethods, catchupMethods);

export function roleLabel(r) {
  switch (r.role) {
    case 'worker': return r.title ?? (r.cityJob ? 'Shop worker in the city' : 'Shop worker');
    case 'teacher': return 'Teacher';
    case 'marshal': return 'Taxi rank marshal';
    case 'commuter': return 'Commutes to the city';
    case 'student': return `Student, ${r.age}`;
    case 'retiree': return `Retired, ${r.age}`;
    case 'homemaker': return 'Works from home';
    default: return r.role;
  }
}

export { pointAt, segIndex };
