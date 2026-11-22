// The living world on one clock.
//
// Every agent's state is a pure function of (seed, overlay, world time): each resident has a
// deterministic plan for each day, each trip is a timed path, and a position is read off the path.
// So an agent keeps its identity, destination and progress whether or not anything near it is
// loaded, costs nothing while nobody is looking, and resumes exactly after a save — the save only
// needs the clock (plus the storms and eruptions the player forced). The railway (rail.js) works the
// same way: the train's position and every passenger's stage are read off the clock.
import { subRng, hashString } from '../engine/rng.js';
import { dayEpisode } from '../engine/volcano.js';
import { dx, wrapX, W, toLatLon } from './chart.js';
import { buildPlan, streetPath } from './settlement.js';
import { BIOME } from './manifest.js';
import { trainState, timetable, departures, railDay, railKinematics, rideProfile, seatPosition, platformSpot } from './rail.js';

export const DAY = 86400;
export const WORLD_START = 7 * DAY + 7.25 * 3600; // Monday 07:15 at the prime meridian
export const SPEED = { walk: 1.4, street: 8, road: 16, boat: 4.5 };
const PLAN_CACHE = 14;
const TRIP_CACHE = 6000;
export const tzOf = (x) => Math.round((((wrapX(x) / W - 0.5) * DAY) / 60)) * 60;

/** A timed path: points with cumulative seconds. */
function timed(pts) {
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(dx(pts[k - 1].x, pts[k].x), pts[k].z - pts[k - 1].z) / (pts[k].v ?? SPEED.walk));
  return { pts, cum, dur: cum[cum.length - 1] };
}

function along(path, s) {
  const { pts, cum } = path;
  if (s <= 0) return { x: pts[0].x, z: pts[0].z, y: pts[0].y, heading: 0, seg: 0, mode: pts[1]?.m ?? 'walk' };
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < s) lo = mid + 1;
    else hi = mid;
  }
  const a = pts[lo - 1];
  const b = pts[lo];
  const f = Math.min(1, (s - cum[lo - 1]) / (cum[lo] - cum[lo - 1] || 1));
  const ex = dx(a.x, b.x);
  return { x: wrapX(a.x + ex * f), z: a.z + (b.z - a.z) * f, y: a.y !== undefined && b.y !== undefined ? a.y + (b.y - a.y) * f : undefined, heading: Math.atan2(ex, b.z - a.z), seg: lo - 1, mode: b.m ?? 'walk' };
}

export class WorldSim {
  constructor(world, state = {}) {
    this.world = world;
    this.t = Number.isFinite(state.t) ? state.t : WORLD_START;
    this.forced = { storms: state.forced?.storms ?? [], eruptions: state.forced?.eruptions ?? [] };
    this.trips = new Map();
    this.wind = (hashString(`${world.seed}|wind`) / 4294967296) * Math.PI * 2;
  }

  serialize() {
    return { version: 1, t: this.t, forced: this.forced };
  }

  advance(seconds) {
    this.t += seconds;
  }

  plan(id) {
    const cache = this.world.plans;
    let p = cache.get(id);
    if (p) {
      cache.delete(id);
      cache.set(id, p);
      return p;
    }
    p = buildPlan(this.world, this.world.byId[id]);
    cache.set(id, p);
    while (cache.size > PLAN_CACHE) cache.delete(cache.keys().next().value);
    return p;
  }

  localTime(x, t = this.t) {
    return t + tzOf(x);
  }

  // ---------------------------------------------------------------- paths
  walkPath(plan, a, b) {
    const A = plan.lots[a];
    const B = plan.lots[b];
    const nodes = streetPath(plan, A.node, B.node).map((i) => ({ x: plan.nodes[i].x, z: plan.nodes[i].z, v: SPEED.walk, m: 'walk', st: 1 }));
    return timed([{ x: A.door.x, z: A.door.z }, ...nodes, { x: B.door.x, z: B.door.z, v: SPEED.walk, m: 'walk' }]);
  }

  walkTo(plan, a, target) {
    const A = plan.lots[a];
    const nodes = streetPath(plan, A.node, target.node).map((i) => ({ x: plan.nodes[i].x, z: plan.nodes[i].z, v: SPEED.walk, m: 'walk', st: 1 }));
    return timed([{ x: A.door.x, z: A.door.z }, ...nodes, ...target.pts.map((p) => ({ x: p.x, z: p.z, v: SPEED.walk, m: 'walk' }))]);
  }

  /** Door to door by car: streets to the centre, the road between the settlements, streets to the door. */
  drivePath(planA, a, planB, b, road) {
    const A = planA.lots[a];
    const B = planB.lots[b];
    const out = [{ x: A.door.x, z: A.door.z }];
    for (const i of streetPath(planA, A.node, 0)) out.push({ x: planA.nodes[i].x, z: planA.nodes[i].z, y: planA.level, v: SPEED.street, m: 'drive' });
    const pts = road.a === planA.id ? road.pts : road.pts.slice().reverse();
    for (let k = 1; k < pts.length - 1; k++) out.push({ x: pts[k].x, z: pts[k].z, y: pts[k].y, v: SPEED.road, m: 'drive', road: road.id });
    for (const i of streetPath(planB, 0, B.node)) out.push({ x: planB.nodes[i].x, z: planB.nodes[i].z, y: planB.level, v: SPEED.street, m: 'drive' });
    out.push({ x: B.door.x, z: B.door.z, v: SPEED.walk, m: 'walk' });
    return timed(out);
  }

  reversed(path) {
    const pts = path.pts.slice().reverse().map((p, k, arr) => ({ ...p, v: k === 0 ? undefined : path.pts[path.pts.length - k].v, m: k === 0 ? undefined : path.pts[path.pts.length - k].m, road: arr[k].road }));
    return timed(pts);
  }

  // ---------------------------------------------------------------- daily plans
  /** Trips for one resident on one local day: [{ dep, path, to, purpose, mode, stay, visibleStay }] in local seconds. */
  tripsFor(r, day) {
    const key = `${r.id}|${day}|${this.world.version}`;
    let out = this.trips.get(key);
    if (out) return out;
    out = [];
    const plan = this.plan(r.settlement);
    const rng = subRng(this.world.seed, 'day', r.id, day);
    const base = day * DAY;
    const wd = ((day % 7) + 7) % 7;
    const weekend = wd >= 5;
    const home = plan.lots[r.home];
    const leisure = (at) => {
      const opts = [];
      if (plan.parks?.length) opts.push(['park', plan.parks[rng.int(0, plan.parks.length - 1)]]);
      if (plan.shops?.length) opts.push(['shop', plan.shops[rng.int(0, plan.shops.length - 1)]]);
      if (plan.harbour) opts.push(['harbour', null]);
      if (plan.trails.length) opts.push(['trail', plan.trails[rng.int(0, plan.trails.length - 1)]]);
      if (!opts.length) return;
      const [kind, ref] = opts[rng.int(0, opts.length - 1)];
      const outdoor = kind !== 'shop';
      const wx = outdoor ? this.weatherAt(home.x, home.z, base + at - tzOf(home.x)).state : 'clear';
      if (wx === 'rain' || wx === 'storm') {
        out.push({ dep: base + at, skipped: true, purpose: `Stayed in — ${wx} put off a walk` });
        return;
      }
      const path = kind === 'harbour' ? this.walkTo(plan, r.home, { node: plan.harbour.node, pts: [plan.harbour.a, plan.harbour.b] })
        : kind === 'trail' ? this.walkTo(plan, r.home, { node: ref.node, pts: ref.pts })
          : this.walkPath(plan, r.home, ref);
      const stay = rng.int(20, 70) * 60;
      const label = kind === 'harbour' ? `${plan.site.name} pier` : kind === 'trail' ? ref.name : plan.lots[ref].name;
      out.push({ dep: base + at, path, to: label, purpose: kind === 'shop' ? `Shopping at ${label}` : `A walk to ${label}`, mode: 'walk', stay, visibleStay: outdoor });
      out.push({ dep: base + at + path.dur + stay, path: this.reversed(path), to: 'home', purpose: 'Heading home', mode: 'walk' });
    };
    if (r.rail && this.world.rail && this.railTrips(r, day, plan, out)) {
      // a day by train (rail commute or outing) replaces the usual walks
    } else if (r.role === 'commuter' && !weekend) {
      const road = this.world.bestRoad(r.settlement, r.workAt, r.road); // a shorter road drawn by the player wins
      const target = this.plan(r.workAt);
      if (road && target.workplaces.length) {
        const w = target.workplaces[r.slot % target.workplaces.length];
        const path = this.drivePath(plan, r.home, target, w, road);
        const dep = base + 8.5 * 3600 - path.dur - rng.int(0, 1500);
        const name = target.lots[w].name;
        out.push({ dep, path, to: `${name}, ${target.site.name}`, toSettlement: target.id, purpose: `Driving to work at ${name} in ${target.site.name}`, mode: 'drive', stay: 0 });
        const back = base + 17 * 3600 + rng.int(0, 2700);
        out.push({ dep: back, path: this.reversed(path), to: 'home', toSettlement: plan.id, purpose: `Driving home to ${plan.site.name}`, mode: 'drive' });
      }
    } else if ((r.role === 'worker' || r.role === 'student') && !weekend && r.work !== null) {
      const path = this.walkPath(plan, r.home, r.work);
      const start = r.role === 'student' ? 8 * 3600 : 8.5 * 3600;
      const end = r.role === 'student' ? 14.5 * 3600 : 17 * 3600;
      const name = plan.lots[r.work].name;
      out.push({ dep: base + start - path.dur - rng.int(60, 900), path, to: name, purpose: r.role === 'student' ? `Walking to ${name}` : `Walking to work at ${name}`, mode: 'walk' });
      out.push({ dep: base + end + rng.int(0, 1800), path: this.reversed(path), to: 'home', purpose: 'Heading home', mode: 'walk' });
      if (rng.chance(0.25)) leisure(end + 5400 + rng.int(0, 3600));
    } else if (r.role === 'keeper') {
      // a remote keeper's round: out along the shore or ridge and back
      const a = rng.float(0, 6.28);
      const p1 = { x: wrapX(home.x + Math.cos(a) * 90), z: home.z + Math.sin(a) * 90 };
      if (this.world.height(p1.x, p1.z) > 1) {
        const path = timed([{ x: home.x, z: home.z }, { ...p1, v: SPEED.walk, m: 'walk' }, { x: home.x, z: home.z, v: SPEED.walk, m: 'walk' }]);
        out.push({ dep: base + rng.int(9, 16) * 3600, path, to: 'the rounds', purpose: 'Walking the rounds', mode: 'walk' });
      }
    } else if (r.role !== 'child' || weekend) {
      leisure((weekend ? 10 : 9.5) * 3600 + rng.int(0, 5400));
      if (rng.chance(0.4)) leisure(15 * 3600 + rng.int(0, 5400));
    }
    out.sort((p, q) => p.dep - q.dep);
    // a later trip never starts before the earlier one has finished
    let free = -Infinity;
    for (const tr of out) {
      if (tr.skipped) continue;
      if (tr.dep < free && !tr.rail) tr.dep = free + 60;
      free = tr.dep + tr.path.dur + (tr.stay ?? 0);
    }
    if (this.trips.size > TRIP_CACHE) this.trips.clear();
    this.trips.set(key, out);
    return out;
  }

  // ---------------------------------------------------------------- the railway
  /** The train right now (or at world time t): see rail.js for the shape. null when the world has no line. */
  train(t = this.t) {
    return trainState(this.world.rail, t);
  }

  /** Every run of one line-local day (default: today). */
  timetable(day = null) {
    const rail = this.world.rail;
    return rail ? timetable(rail, day ?? railDay(rail, this.t)) : [];
  }

  /** Nearest station within r metres of a point, or null. */
  stationNear(x, z, r = 120) {
    let best = null;
    let bd = r;
    for (const st of this.world.rail?.stations ?? []) {
      const d = Math.hypot(dx(st.x, x), z - st.z);
      if (d <= bd) {
        best = st;
        bd = d;
      }
    }
    return best;
  }

  /** A station's board: next departures, the train if it is there, and who is on the platform. */
  station(id, t = this.t, count = 4) {
    const rail = this.world.rail;
    const st = rail?.stationById[id] ?? rail?.stations.find((q) => q.name === id);
    if (!st) return null;
    const train = trainState(rail, t);
    const here = !train.moving && train.standingAt === st.id;
    const waiting = [];
    for (const q of rail.stations) for (const r of this.plan(q.settlement).riders) {
      const s = this.stateOf(r, t);
      if (s.station === st.id && (s.stage === 'wait' || s.stage === 'board')) waiting.push({ id: r.id, name: r.name, to: s.trip.rail.to.town, time: s.trip.rail.time });
    }
    return {
      id: st.id, name: st.name, settlement: st.settlement, town: st.town, x: st.x, z: st.z, y: st.y, lat: st.lat, lon: st.lon, heading: st.heading, side: st.side, length: st.length, platform: st.platform, entrance: st.entrance,
      footpath: this.plan(st.settlement).footpaths[0]?.pts ?? [], line: rail.id, lineName: rail.name, local: this.localTime(st.x, t),
      train: { id: train.id, here, doorsOpen: here && train.doorsOpen, eta: here ? 0 : train.to === st.id && train.moving ? train.eta : null },
      departures: departures(rail, st.id, t, count), waiting,
    };
  }

  /** Door ⇄ platform on foot: streets to the station corner, the footpath, then along the platform. */
  stationWalk(plan, lot, spot, fromStation) {
    const A = plan.lots[lot];
    const pts = [{ x: A.door.x, z: A.door.z }, ...streetPath(plan, A.node, plan.station.node).map((i) => ({ x: plan.nodes[i].x, z: plan.nodes[i].z })), { x: spot.x, z: spot.z }];
    if (fromStation) pts.reverse();
    return timed(pts.map((p, k) => (k ? { x: p.x, z: p.z, v: SPEED.walk, m: 'walk' } : { x: p.x, z: p.z })));
  }

  /**
   * One journey by train as a single trip with timed stages (all times resident-local seconds):
   * walk-to-station → wait → board → ride → alight → walk-from-station.
   */
  railTrip(r, tz, planA, lotA, stA, d, planB, lotB, stB, label) {
    const rail = this.world.rail;
    const kin = railKinematics(rail);
    const q = hashString(`${r.id}|seat`);
    const car = q % kin.cars.length;
    const along = ((q >>> 4) % 161) / 10 - 8;
    const side = (q >>> 12) & 1 ? 0.9 : -0.9;
    // stand where your carriage stops
    const waitA = platformSpot(stA, kin.cars[car].off + along);
    const waitB = platformSpot(stB, kin.cars[car].off + along);
    const walkA = this.stationWalk(planA, lotA, waitA, false);
    const walkB = this.stationWalk(planB, lotB, waitB, true);
    const tDep = d.t + tz;
    const tArr = d.arrives + tz;
    // on the platform before the doors open (so the train is seen coming in), at least three minutes early
    const t1 = Math.max(tDep - 720, Math.min(tDep - 180, d.doorsFrom + tz - 30 - ((q >>> 16) % 170)));
    const t0 = t1 - walkA.dur;
    const t2 = Math.min(tDep - 30, Math.max(t1 + 5, d.doorsFrom + tz + 10 + ((q >>> 20) % 20)));
    const t3 = t2 + 15;
    const t6 = tArr + 6 + ((q >>> 24) % 10);
    const t7 = t6 + 12;
    const t8 = t7 + walkB.dur;
    const pts = [];
    const cum = [];
    walkA.pts.forEach((p, k) => {
      pts.push(p);
      cum.push(walkA.cum[k]);
    });
    for (const p of rideProfile(rail, stA.id, stB.id)) {
      pts.push({ x: p.x, z: p.z, y: p.y, m: 'train' });
      cum.push(tDep - t0 + p.dt);
    }
    walkB.pts.forEach((p, k) => {
      pts.push(k ? p : { ...p, m: 'walk' });
      cum.push(t7 - t0 + walkB.cum[k]);
    });
    const train = `train:${rail.id}`;
    return {
      dep: t0, path: { pts, cum, dur: t8 - t0 }, to: label.to, toSettlement: label.toSettlement, purpose: label.purpose, mode: 'rail', stay: label.stay ?? 0, visibleStay: label.visibleStay ?? false,
      rail: {
        line: rail.id, train, from: stA, to: stB, time: d.time, run: d.k, depWorld: d.t, arrWorld: d.arrives, tz, car, along, side, waitA, waitB, walkA, walkB, t0, t1, t2, t3, t6, t7, t8,
        stages: [
          { stage: 'walk-to-station', mode: 'walk', at: t0, end: t1, text: `Walking to ${stA.name}` },
          { stage: 'wait', mode: 'wait', at: t1, end: t2, text: `Waiting for the ${d.time} to ${stB.town}` },
          { stage: 'board', mode: 'walk', at: t2, end: t3, text: `Boarding the ${d.time} to ${stB.town}` },
          { stage: 'ride', mode: 'train', at: t3, end: t6, text: `On the train to ${stB.town} — the ${d.time} from ${stA.name}, arriving ${d.arrivesTime}` },
          { stage: 'alight', mode: 'walk', at: t6, end: t7, text: `Getting off at ${stB.name}` },
          { stage: 'walk-from-station', mode: 'walk', at: t7, end: t8, text: label.last },
        ],
      },
    };
  }

  /** A resident's day by train, if they have one today. Returns false to leave the day to the usual plan. */
  railTrips(r, day, plan, out) {
    const rail = this.world.rail;
    const stA = rail.stationById[r.rail.from];
    const stB = rail.stationById[r.rail.to];
    if (!stA || !stB || !plan.station) return false;
    const target = this.plan(stB.settlement);
    if (!target.station) return false;
    const home = plan.lots[r.home];
    const tz = tzOf(home.x);
    const w0 = day * DAY - tz; // world time of the resident's local midnight
    const weekend = ((day % 7) + 7) % 7 >= 5;
    const q = hashString(`${r.id}|rail`);
    const window = (st, to, from, until) => departures(rail, st.id, w0 + from * 3600, 60, to.id).filter((d) => d.t <= w0 + until * 3600);
    if (r.rail.kind === 'commute') {
      if (weekend || !target.workplaces.length) return false;
      const w = target.workplaces[r.rail.slot % target.workplaces.length];
      const name = target.lots[w].name;
      const am = window(stA, stB, 6.9, 8.4);
      const pm = window(stB, stA, 16.6, 18.4);
      if (!am.length || !pm.length) return false;
      out.push(this.railTrip(r, tz, plan, r.home, stA, am[(q >>> 4) % am.length], target, w, stB, { to: `${name}, ${target.site.name}`, toSettlement: target.id, purpose: `Taking the train to work at ${name} in ${target.site.name}`, last: `Walking to work at ${name}` }));
      out.push(this.railTrip(r, tz, target, w, stB, pm[(q >>> 9) % pm.length], plan, r.home, stA, { to: 'home', toSettlement: plan.id, purpose: `Taking the train home to ${plan.site.name}`, last: 'Walking home' }));
      return true;
    }
    // an outing: there and back by train, or not at all — nobody is left at the far end by the weather
    const o = hashString(`${r.id}|outing|${day}`);
    if (o % 3 !== 0) return false;
    const places = [...(target.parks ?? []), ...(target.shops ?? [])];
    const am = window(stA, stB, 9.4, 11.6);
    if (!places.length || !am.length) return false;
    const lot = places[(o >>> 6) % places.length];
    const name = target.lots[lot].name;
    const d = am[(o >>> 10) % am.length];
    const wx = this.weatherAt(home.x, home.z, d.t - 900).state;
    if (wx === 'rain' || wx === 'storm') {
      out.push({ dep: d.t + tz - 900, skipped: true, purpose: `Stayed in — ${wx} put off a day out in ${target.site.name}` });
      return true;
    }
    const park = target.lots[lot].kind === 'park';
    const stay = (60 + ((o >>> 14) % 90)) * 60;
    const going = this.railTrip(r, tz, plan, r.home, stA, d, target, lot, stB, { to: `${name}, ${target.site.name}`, toSettlement: target.id, purpose: `A day out by train to ${name} in ${target.site.name}`, last: `Walking to ${name}`, visibleStay: park });
    const probe = this.stationWalk(target, lot, stB.platform, false).dur;
    const back = departures(rail, stB.id, going.rail.t8 - tz + stay + probe + 400, 1, stA.id)[0];
    if (!back) return false;
    const coming = this.railTrip(r, tz, target, lot, stB, back, plan, r.home, stA, { to: 'home', toSettlement: plan.id, purpose: `Taking the train home to ${plan.site.name}`, last: 'Walking home' });
    going.stay = coming.dep - going.dep - going.path.dur;
    out.push(going, coming);
    return true;
  }

  /** Where someone is within a rail trip at resident-local time tl. */
  railState(r, tr, tl) {
    const R = tr.rail;
    const rail = this.world.rail;
    const s = tl - tr.dep;
    const base = { id: r.id, y: undefined, heading: 0, moving: true, visible: true, mode: 'walk', to: tr.to, toSettlement: tr.toSettlement ?? null, progress: s / tr.path.dur, remaining: tr.path.dur - s, trip: tr, road: null, line: R.line, train: null, aboard: null, seat: null, station: null };
    const stage = R.stages.find((q) => tl < q.end) ?? R.stages[R.stages.length - 1];
    base.stage = stage.stage;
    base.activity = stage.text;
    base.stageProgress = Math.max(0, Math.min(1, (tl - stage.at) / (stage.end - stage.at || 1)));
    base.stageRemaining = stage.end - tl;
    const lerp = (a, b, f) => ({ x: wrapX(a.x + dx(a.x, b.x) * f), z: a.z + (b.z - a.z) * f, heading: Math.atan2(dx(a.x, b.x), b.z - a.z) });
    if (stage.stage === 'walk-to-station' || stage.stage === 'walk-from-station') {
      const p = along(stage.stage === 'walk-to-station' ? R.walkA : R.walkB, tl - stage.at);
      return { ...base, x: p.x, z: p.z, heading: p.heading, station: stage.stage === 'walk-to-station' ? R.from.id : R.to.id };
    }
    if (stage.stage === 'wait') {
      // on the platform, facing the track
      return { ...base, x: R.waitA.x, z: R.waitA.z, y: R.from.y, heading: Math.atan2(dx(R.waitA.x, R.from.x), R.from.z - R.waitA.z), moving: false, mode: 'wait', station: R.from.id };
    }
    const train = trainState(rail, tl - R.tz);
    const p = seatPosition(train.cars[R.car], R.along, R.side);
    if (stage.stage === 'board') return { ...base, ...lerp(R.waitA, p, base.stageProgress), y: R.from.y, station: R.from.id, train: R.train };
    if (stage.stage === 'alight') return { ...base, ...lerp(p, R.waitB, base.stageProgress), y: R.to.y, station: R.to.id };
    const mins = Math.max(1, Math.ceil(train.eta / 60));
    return {
      ...base, x: p.x, z: p.z, y: p.y, heading: p.heading, moving: train.moving, visible: false, mode: 'train', train: R.train, aboard: R.train, seat: { car: R.car, along: R.along, side: R.side },
      activity: train.standingAt === R.to.id ? `On the train — arrived at ${R.to.name}` : `On the train to ${R.to.town} — next stop ${train.nextStop.name}, ${train.eta < 45 && train.moving ? 'arriving' : `${mins} min`}`,
    };
  }

  resident(id) {
    const sid = id.slice(0, id.indexOf(':'));
    if (!this.world.byId[sid]) return null;
    const plan = this.plan(sid);
    return plan.residents.find((r) => r.id === id) ?? null;
  }

  /** Where a resident is right now and what they are doing. Works anywhere on the planet. */
  stateOf(r, t = this.t) {
    const plan = this.plan(r.settlement);
    const home = plan.lots[r.home];
    const tl = t + tzOf(home.x);
    const day = Math.floor(tl / DAY);
    const trips = this.tripsFor(r, day);
    let at = { x: home.x, z: home.z, place: 'home' };
    let last = null;
    for (const tr of trips) {
      if (tr.skipped) {
        if (tl >= tr.dep) last = tr;
        continue;
      }
      if (tl < tr.dep) break;
      const s = tl - tr.dep;
      if (s < tr.path.dur) {
        if (tr.rail) return this.railState(r, tr, tl);
        const p = along(tr.path, s);
        return { id: r.id, x: p.x, z: p.z, y: p.y, heading: p.heading, moving: true, visible: true, mode: p.mode === 'drive' ? 'drive' : 'walk', activity: tr.purpose, to: tr.to, toSettlement: tr.toSettlement ?? null, progress: s / tr.path.dur, remaining: tr.path.dur - s, trip: tr, road: tr.path.pts[p.seg + 1]?.road ?? null, street: !!(tr.path.pts[p.seg].st && tr.path.pts[p.seg + 1]?.st) };
      }
      const end = tr.path.pts[tr.path.pts.length - 1];
      at = { x: end.x, z: end.z, place: tr.to, visibleStay: tr.visibleStay && s < tr.path.dur + (tr.stay ?? 0) };
      last = tr;
    }
    const activity = last?.skipped ? last.purpose : at.place === 'home' ? 'At home' : at.visibleStay ? `At ${at.place}` : r.role === 'student' ? `In class at ${at.place}` : `At ${at.place}`;
    return { id: r.id, x: at.x, z: at.z, heading: 0, moving: false, visible: !!at.visibleStay, mode: 'walk', activity, to: at.place, progress: 1, remaining: 0, trip: null, road: null };
  }

  /** Next departure of a resident at or after now (for "follow the next commuter"). */
  nextTrip(r, t = this.t, want = null) {
    const home = this.plan(r.settlement).lots[r.home];
    const tl = t + tzOf(home.x);
    for (let d = 0; d < 3; d++) {
      const tr = this.tripsFor(r, Math.floor(tl / DAY) + d).find((q) => !q.skipped && q.dep + q.path.dur > tl && (!want || want(q)));
      if (tr) return { ...tr, depWorld: tr.dep - tzOf(home.x) };
    }
    return null;
  }

  info(r, t = this.t) {
    const plan = this.plan(r.settlement);
    const st = this.stateOf(r, t);
    const home = plan.lots[r.home];
    const tl = t + tzOf(home.x);
    const day = Math.floor(tl / DAY);
    const rides = r.rail && this.world.rail ? r.rail : null;
    const far = r.role === 'commuter' ? [r.workAt, r.slot] : rides?.kind === 'commute' ? [rides.toSettlement, rides.slot] : null;
    const work = far ? (() => {
      const tp = this.plan(far[0]);
      return tp.workplaces.length ? `${tp.lots[tp.workplaces[far[1] % tp.workplaces.length]].name}, ${tp.site.name}` : null;
    })() : r.work !== null ? plan.lots[r.work].name : null;
    // a rail trip is listed stage by stage, so an inspector can show each one with its time and state
    const steps = [];
    for (const tr of this.tripsFor(r, day)) {
      if (tr.rail) for (const q of tr.rail.stages) steps.push({ at: q.at, end: q.end, text: q.text, stage: q.stage, mode: q.mode, train: tr.rail.train, state: tl >= q.end ? 'done' : tl >= q.at ? 'now' : 'later' });
      else steps.push({ at: tr.dep, text: tr.purpose, state: tr.skipped ? 'skipped' : tl >= tr.dep + (tr.path?.dur ?? 0) ? 'done' : tl >= tr.dep ? 'now' : 'later' });
    }
    return {
      id: r.id, name: r.name, age: r.age, role: rides?.kind === 'commute' ? `Commutes by train to ${this.world.byId[rides.toSettlement]?.name}` : { commuter: `Commutes by car to ${this.world.byId[r.workAt]?.name}`, worker: 'Works in town', student: 'Student', retiree: 'Retired', home: 'Works from home', child: 'Child', keeper: 'Keeper' }[r.role], settlement: plan.site.name, home: `${home.street ?? plan.site.name}`, work,
      activity: st.activity, mode: st.mode, moving: st.moving, progress: st.progress, remaining: st.remaining, to: st.to,
      plan: steps,
      route: st.trip ? st.trip.path.pts : null,
      stage: st.stage ?? null, train: st.train ?? null, aboard: st.aboard ?? null, seat: st.seat ?? null, station: st.station ?? null, visible: st.visible,
      rail: rides ? { ...rides, fromName: this.world.rail.stationById[rides.from]?.name, toName: this.world.rail.stationById[rides.to]?.name } : null,
    };
  }

  // ---------------------------------------------------------------- everything near a point
  /**
   * People, vehicles, boats and wildlife within `r` metres of (x, z) at the current time.
   * Only settlements and roads near the point are evaluated; the rest of the planet costs nothing.
   */
  nearby(x, z, r, out = { people: [], vehicles: [], boats: [], herds: [], trains: [] }) {
    out.people.length = out.vehicles.length = out.boats.length = out.herds.length = 0;
    out.trains ??= []; // callers that keep their own `out` from before the railway still work
    out.trains.length = 0;
    const world = this.world;
    const seenPlans = new Set();
    // the train, when it is in range, with the passengers riding in it
    const tr = this.train();
    const train = tr && Math.hypot(dx(tr.x, x), z - tr.z) < r ? { ...tr, passengers: [] } : null;
    if (train) out.trains.push(train);
    const consider = (sid) => {
      if (seenPlans.has(sid)) return;
      seenPlans.add(sid);
      const plan = this.plan(sid);
      for (const res of plan.residents) {
        const st = this.stateOf(res);
        if (st.aboard) {
          // riding: part of the train, never a loose pedestrian
          if (train && st.aboard === train.id) train.passengers.push({ id: res.id, name: res.name, car: st.seat.car, along: st.seat.along, side: st.seat.side, x: st.x, z: st.z, y: st.y, heading: st.heading, color: hashString(res.id) });
          continue;
        }
        if (!st.visible || Math.hypot(dx(st.x, x), z - st.z) > r) continue;
        (st.mode === 'drive' ? out.vehicles : out.people).push({ ...st, kind: st.mode === 'drive' ? 'car' : 'person', name: res.name, color: hashString(res.id) });
      }
      if (plan.harbour?.route && Math.hypot(dx(plan.site.x, x), z - plan.site.z) < r + 1500) {
        const b = this.boat(plan);
        if (Math.hypot(dx(b.x, x), z - b.z) < r) out.boats.push(b);
      }
    };
    for (const s of world.m.settlements) if (Math.hypot(dx(s.x, x), z - s.z) < r + s.radius + 300) consider(s.id);
    for (const road of world.roadsNear(x, z, r)) {
      // commuters between the two ends of any road passing by, and the delivery van that works it
      if (road.a) consider(road.a);
      if (road.b) consider(road.b);
      const van = this.van(road);
      if (van && Math.hypot(dx(van.x, x), z - van.z) < r) out.vehicles.push(van);
    }
    if (train) for (const st of world.rail.stations) consider(st.settlement);
    this.herdsNear(x, z, Math.min(r, 1400), out.herds);
    return out;
  }

  /** A delivery van shuttling along a road all day, pausing at each end. */
  van(road, t = this.t) {
    if (!road.a || !road.b || road.pts.length < 3) return null;
    road.timed ??= timed(road.pts.map((p, k) => ({ x: p.x, z: p.z, y: p.y, v: k ? SPEED.road * 0.85 : undefined })));
    const leg = road.timed.dur + 420;
    const phase = (hashString(`${this.world.seed}|van|${road.id}`) % 100000) / 100000;
    const u = ((t / leg + phase * 2) % 2 + 2) % 2;
    const fwd = u < 1;
    const s = (fwd ? u : u - 1) * leg;
    const moving = s < road.timed.dur;
    const p = along(road.timed, fwd ? Math.min(s, road.timed.dur) : road.timed.dur - Math.min(s, road.timed.dur));
    const to = this.world.byId[fwd ? road.b : road.a];
    return { id: `van:${road.id}`, kind: 'van', x: p.x, z: p.z, y: p.y, heading: fwd ? p.heading : p.heading + Math.PI, moving, visible: moving, mode: 'drive', name: 'Delivery van', activity: moving ? `Delivering to ${to.name}` : `Unloading in ${to.name}`, to: to.name, toSettlement: to.id, road: road.id, color: 0xf4f1e8, progress: Math.min(1, s / road.timed.dur) };
  }

  /** The harbour boat: out round the loop and back, staying moored in a storm. */
  boat(plan, t = this.t) {
    const h = plan.harbour;
    h.timed ??= timed([...h.route, h.route[0]].map((p, k) => ({ x: p.x, z: p.z, v: k ? SPEED.boat : undefined })));
    const cycle = h.timed.dur + 1500;
    const n = Math.floor(t / cycle);
    const s = t - n * cycle;
    const storm = this.weatherAt(h.route[0].x, h.route[0].z, n * cycle).state === 'storm';
    const sailing = !storm && s < h.timed.dur;
    const p = along(h.timed, sailing ? s : 0);
    return { id: `boat:${plan.id}`, kind: 'boat', x: p.x, z: p.z, y: 0.4, heading: p.heading, moving: sailing, visible: true, mode: 'boat', name: `${plan.site.name} ferry`, activity: storm ? 'Sheltering in harbour from the storm' : sailing ? 'Out on the harbour loop' : 'Moored at the pier', color: 0xf2f2ea };
  }

  /** Wildlife: herds live in 1.5 km cells chosen by the seed, in habitat that suits them. */
  herdsNear(x, z, r, out = []) {
    const S = 1536;
    const i0 = Math.floor((x - r) / S);
    const i1 = Math.floor((x + r) / S);
    const j0 = Math.floor((z - r) / S);
    const j1 = Math.floor((z + r) / S);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const hsh = hashString(`${this.world.seed}|herd|${(((i % 256) + 256) % 256)}|${j}`);
      if (hsh % 100 >= 34) continue;
      const hx = (i + 0.2 + ((hsh >>> 8) % 60) / 100) * S;
      const hz = (j + 0.2 + ((hsh >>> 14) % 60) / 100) * S;
      const smp = this.world.sample(hx, hz);
      const species = { [BIOME.grass]: 'deer', [BIOME.farmland]: 'deer', [BIOME.forest]: 'rabbit', [BIOME.heath]: 'goat', [BIOME.rock]: 'goat', [BIOME.tundra]: 'deer', [BIOME.beach]: 'gull', [BIOME.desert]: 'goat' }[smp.biome];
      if (!species || smp.site) continue;
      const herd = this.herd({ id: `herd:${(((i % 256) + 256) % 256)}:${j}`, species, hx: wrapX(hx), hz, hsh, biome: smp.biome });
      if (Math.hypot(dx(herd.x, x), z - herd.z) < r) out.push(herd);
    }
    return out;
  }

  herd(h, t = this.t) {
    const tl = t + tzOf(h.hx);
    const hour = ((tl % DAY) + DAY) % DAY / 3600;
    const slot = Math.floor(t / 1200);
    const spot = (n) => {
      const q = hashString(`${h.id}|${n}`);
      const a = ((q % 628) / 100);
      const d = 40 + ((q >>> 10) % 150);
      const x = h.hx + Math.cos(a) * d;
      const z = h.hz + Math.sin(a) * d;
      // only ever graze on ground that suits the species
      return this.world.height(x, z) > 1 ? { x, z } : { x: h.hx, z: h.hz };
    };
    const wx = this.weatherAt(h.hx, h.hz, t).state;
    const night = hour >= 21.5 || hour < 5.5;
    let erupting = null;
    for (const v of this.world.m.volcanoes) if (Math.hypot(dx(v.x, h.hx), h.hz - v.z) < 6000 && this.volcano(v, t).status === 'active') erupting = v;
    let a = spot(slot);
    let b = spot(slot + 1);
    let activity = 'Grazing';
    if (night) {
      a = b = spot(Math.floor((t - (hour < 12 ? hour + 2.5 : hour - 21.5) * 3600) / 1200));
      activity = 'Bedded down for the night';
    } else if (wx === 'rain' || wx === 'storm') {
      a = b = spot(Math.floor(t / 7200) * 6);
      activity = `Sheltering from the ${wx}`;
    }
    const f = night || wx === 'rain' || wx === 'storm' ? 0 : Math.min(1, ((t % 1200) / 1200) * 2.5);
    let x = a.x + (b.x - a.x) * f;
    let z = a.z + (b.z - a.z) * f;
    if (erupting) {
      const d = Math.hypot(dx(erupting.x, x), z - erupting.z) || 1;
      const away = { x: x + (dx(erupting.x, x) / d) * 420, z: z + ((z - erupting.z) / d) * 420 };
      if (this.world.height(away.x, away.z) > 1) {
        x = away.x;
        z = away.z;
      }
      activity = `Keeping clear of ${erupting.name}`;
    } else if (f > 0 && f < 1) activity = 'Moving to fresh grazing';
    return { id: h.id, kind: 'herd', species: h.species, x: wrapX(x), z, heading: Math.atan2(b.x - a.x, b.z - a.z), size: 3 + (h.hsh % 5), activity, moving: f > 0 && f < 1, name: { deer: 'Red deer herd', rabbit: 'Rabbit family', goat: 'Wild goat band', gull: 'Gull flock' }[h.species] };
  }

  // ---------------------------------------------------------------- weather and volcanoes
  /** Weather cells drift on the wind through continuous coordinates; this lists the ones that can reach a point. */
  cellsNear(x, z, t = this.t) {
    const S = 16384;
    const out = [];
    const day = Math.floor(t / DAY);
    const ci = Math.floor(wrapX(x) / S);
    const cj = Math.floor(z / S);
    const n = W / S;
    for (const d of [day - 1, day]) for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) {
      const ii = ((i % n) + n) % n;
      const q = hashString(`${this.world.seed}|wx|${d}|${ii}|${j}`);
      if (q % 100 >= 46) continue;
      const kind = q % 100 < 20 ? 'overcast' : q % 100 < 39 ? 'rain' : 'storm';
      const t0 = d * DAY + ((q >>> 8) % 72000);
      const life = 30000 + ((q >>> 4) % 20000);
      if (t < t0 || t > t0 + life) continue;
      const speed = 0.35 + ((q >>> 12) % 30) / 100;
      const x0 = (ii + ((q >>> 16) % 100) / 100) * S;
      const z0 = (j + ((q >>> 20) % 100) / 100) * S;
      const env = Math.min(1, (t - t0) / 1800, (t0 + life - t) / 1800);
      out.push({ id: `wx${d}-${ii}-${j}`, kind, x: wrapX(x0 + Math.cos(this.wind) * speed * (t - t0)), z: z0 + Math.sin(this.wind) * speed * (t - t0), r: 2200 + ((q >>> 6) % 2600), strength: { overcast: 0.4, rain: 0.68, storm: 0.95 }[kind] * Math.max(0, env) });
    }
    for (const s of this.forced.storms) {
      if (t < s.t0 || t > s.t1) continue;
      out.push({ id: s.id, kind: 'storm', x: wrapX(s.x + Math.cos(this.wind) * 0.4 * (t - s.t0 - 600)), z: s.z + Math.sin(this.wind) * 0.4 * (t - s.t0 - 600), r: 3000, strength: Math.min(1, (t - s.t0) / 600, (s.t1 - t) / 900), forced: true });
    }
    return out;
  }

  weatherAt(x, z, t = this.t) {
    let v = 0;
    for (const c of this.cellsNear(x, z, t)) {
      const d = Math.hypot(dx(c.x, x), z - c.z) / c.r;
      if (d < 1) v = Math.max(v, c.strength * (1 - d * d) * (1 - d * d) * (1 + d * d));
    }
    return { value: v, state: v >= 0.72 ? 'storm' : v >= 0.46 ? 'rain' : v >= 0.2 ? 'overcast' : 'clear' };
  }

  forceStorm(x, z) {
    const s = { id: `storm-${Math.round(this.t)}`, x: wrapX(x), z, t0: this.t, t1: this.t + 5400 };
    this.forced.storms = [...this.forced.storms.filter((q) => q.t1 > this.t), s];
    this.trips.clear(); // plans that depend on the weather are re-derived
    return s;
  }

  volcano(v, t = this.t) {
    const d = Math.floor(t / DAY);
    let best = { status: 'quiet', until: null };
    const rank = { quiet: 0, restless: 1, active: 2 };
    const eps = [dayEpisode(`${this.world.seed}|${v.id}`, d - 1), dayEpisode(`${this.world.seed}|${v.id}`, d), ...this.forced.eruptions.filter((e) => e.volcano === v.id)].filter(Boolean);
    for (const e of eps) {
      const rest = e.start + e.restless;
      const act = rest + e.active;
      const s = t >= e.start && t < rest ? ['restless', rest] : e.active && t >= rest && t < act ? ['active', act] : null;
      if (s && rank[s[0]] > rank[best.status]) best = { status: s[0], until: s[1] };
    }
    return best;
  }

  forceEruption(v) {
    this.forced.eruptions = [...this.forced.eruptions.filter((e) => e.start + e.restless + e.active > this.t), { volcano: v.id, start: this.t, restless: 480, active: 7200 }];
  }

  /** Summary for a point: local time, weather, nearest place, nearest volcano state. */
  status(x, z) {
    const near = this.world.nearestSettlement(x, z);
    const v = this.world.m.volcanoes.map((q) => ({ q, d: Math.hypot(dx(q.x, x), z - q.z) })).sort((a, b) => a.d - b.d)[0];
    const g = toLatLon(x, z);
    return { local: this.localTime(x), weather: this.weatherAt(x, z).state, near: near ? { id: near.s.id, name: near.s.name, kind: near.s.kind, d: near.d } : null, volcano: v && v.d < 12000 ? { name: v.q.name, ...this.volcano(v.q), d: v.d } : null, lat: g.lat, lon: g.lon };
  }
}
