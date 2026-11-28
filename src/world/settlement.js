// Local scale: the plan of one settlement — streets, lots, buildings, residents, harbour, trails.
// A plan is generated whole from the settlement's id (never per chunk), so every chunk that shows
// part of a town sees the same town whatever order chunks are loaded in.
import { subRng, hashString } from '../engine/rng.js';
import { FIRST_NAMES, SURNAMES } from '../engine/catalog.js';
import { dx, wrapX } from './chart.js';

const SHOPS = [['grocer', 'Grocer', 'groceries'], ['bakery', 'Bakery', 'bread'], ['cafe', 'Café', 'coffee'], ['pharmacy', 'Pharmacy', 'pharmacy'], ['hardware', 'Hardware', 'hardware'], ['books', 'Bookshop', 'books']];
const HOUSE_COLORS = ['#f4d6a0', '#e8b4a0', '#c9dbb2', '#f2e8cf', '#b8d4e3', '#e6c7d9', '#f6c98a', '#d9c3a5'];
const ROOFS = ['#b5523b', '#8c4a3a', '#5f6f7a', '#a0663c', '#6d5a4b', '#3f5e5a'];
const OFFICE_COLORS = ['#c9d3da', '#b7c4cf', '#d8d2c6', '#a9b8c2', '#cfc6b8'];

export function buildPlan(world, s) {
  const rng = subRng(world.seed, 'plan', s.id);
  const level = s.elev;
  const plan = { id: s.id, site: s, level, nodes: [], adj: [], streets: [], lots: [], residents: [], trails: [], footpaths: [], station: null, riders: [], harbour: null, workplaces: [], byLot: {} };
  const H = (x, z) => world.heightNoRoads(x, z);
  // the town is laid out on the land as it is without the railway, so a line never changes a plan
  const HR = (x, z, info) => (world.heightNoRail ? world.heightNoRail(x, z, info) : world.height(x, z, info));
  const lot = (o) => {
    const l = { id: `${s.id}:b${plan.lots.length}`, settlement: s.id, ...o, x: wrapX(o.x) };
    plan.lots.push(l);
    plan.byLot[l.id] = l;
    return l;
  };
  if (s.remote) {
    const kind = s.kind;
    const l = lot({ kind, x: s.x, z: s.z, yaw: rng.float(0, 6.28), w: kind === 'station' ? 14 : 7, d: kind === 'station' ? 9 : 7, h: kind === 'lighthouse' ? 17 : 4, color: kind === 'lighthouse' ? '#f6f1e6' : '#b5523b', roof: '#5f6f7a', name: s.name, node: 0 });
    plan.nodes.push({ id: `${s.id}:n0`, x: s.x, z: s.z });
    plan.adj.push([]);
    l.door = { x: s.x + 6, z: s.z };
    const keepers = kind === 'hut' ? 0 : kind === 'lighthouse' ? 1 : 2;
    for (let k = 0; k < keepers; k++) plan.residents.push({ id: `${s.id}:r${k}`, name: `${rng.pick(FIRST_NAMES)} ${rng.pick(SURNAMES)}`, age: rng.int(28, 62), home: 0, role: 'keeper', work: null, settlement: s.id });
    return plan;
  }
  // street grid, turned to meet the first road that arrives
  const rd = s.roads.length ? world.roadById[s.roads[0]] : null;
  let theta = rng.float(0, Math.PI);
  if (rd) {
    const near = rd.a === s.id ? rd.pts[Math.min(3, rd.pts.length - 1)] : rd.pts[Math.max(0, rd.pts.length - 4)];
    theta = Math.atan2(near.z - s.z, dx(s.x, near.x));
  }
  const ux = Math.cos(theta);
  const uz = Math.sin(theta);
  const B = s.kind === 'city' ? 86 : s.kind === 'town' ? 78 : 72;
  const n = Math.floor((s.radius - 24) / B);
  const at = (a, b) => ({ x: s.x + ux * a * B - uz * b * B, z: s.z + uz * a * B + ux * b * B });
  const nodeAt = new Map();
  const addNode = (a, b) => {
    const p = at(a, b);
    if (Math.hypot(a, b) * B > s.radius - 22 || H(p.x, p.z) < 1.3) return -1;
    nodeAt.set(`${a},${b}`, plan.nodes.length);
    plan.nodes.push({ id: `${s.id}:n${a}_${b}`, x: wrapX(p.x), z: p.z, a, b });
    plan.adj.push([]);
    return plan.nodes.length - 1;
  };
  addNode(0, 0);
  for (let ring = 1; ring <= n; ring++) for (let b = -ring; b <= ring; b++) for (let a = -ring; a <= ring; a++) {
    if (Math.max(Math.abs(a), Math.abs(b)) !== ring) continue;
    // villages are a main street and a cross street, not a full grid
    if (s.kind === 'village' && a !== 0 && b !== 0) continue;
    addNode(a, b);
  }
  const names = rng.shuffle(['High Street', 'Mill Lane', 'Chapel Street', 'Orchard Row', 'Kestrel Road', 'Linden Walk', 'Station Road', 'Fern Close', 'Rowan Drive', 'Willow Avenue', 'Quay Lane', 'Market Street', 'Birch Lane', 'Harbour Street']);
  const link = (i, j, name) => {
    if (i < 0 || j < 0) return;
    const len = Math.hypot(dx(plan.nodes[i].x, plan.nodes[j].x), plan.nodes[j].z - plan.nodes[i].z);
    plan.adj[i].push({ to: j, len });
    plan.adj[j].push({ to: i, len });
    plan.streets.push({ id: `${s.id}:st${plan.streets.length}`, a: i, b: j, name });
  };
  for (const [key, i] of nodeAt) {
    const [a, b] = key.split(',').map(Number);
    link(i, nodeAt.get(`${a + 1},${b}`) ?? -1, names[(b + 20) % names.length]);
    link(i, nodeAt.get(`${a},${b + 1}`) ?? -1, names[(a + 27) % names.length]);
  }
  // drop anything the grid left unreachable from the centre (e.g. across an inlet)
  const reach = new Set([0]);
  for (const q = [0]; q.length;) for (const e of plan.adj[q.pop()]) if (!reach.has(e.to)) {
    reach.add(e.to);
    q.push(e.to);
  }
  plan.streets = plan.streets.filter((st) => reach.has(st.a));

  // lots along both sides of every street
  const taken = [];
  const free = (x, z, r) => !taken.some((t) => Math.hypot(dx(t.x, x), z - t.z) < r + t.r);
  const info = {};
  for (const st of plan.streets) {
    const A = plan.nodes[st.a];
    const Bn = plan.nodes[st.b];
    const ex = dx(A.x, Bn.x);
    const ez = Bn.z - A.z;
    const L = Math.hypot(ex, ez);
    const tx = ex / L;
    const tz = ez / L;
    for (const side of [-1, 1]) for (let d = 22; d <= L - 20; d += 24) {
      const x = A.x + tx * d - tz * side * 17;
      const z = A.z + tz * d + tx * side * 17;
      if (Math.hypot(dx(s.x, x), z - s.z) > s.radius - 8 || H(x, z) < 1.5 || !free(x, z, 8.5)) continue;
      info.road = null;
      HR(x, z, info);
      if (info.road && info.roadDist < 15) continue; // keep the through road clear
      taken.push({ x, z, r: 8.5 });
      const door = { x: wrapX(x + tz * side * 8), z: z - tx * side * 8 };
      const node = d < L / 2 ? st.a : st.b;
      lot({ kind: 'house', x, z, yaw: Math.atan2(-tz * side, tx * side) + Math.PI / 2, w: 11, d: 9, h: 3 + (hashString(`${s.id}|h|${plan.lots.length}`) % 2) * 3, color: rng.pick(HOUSE_COLORS), roof: rng.pick(ROOFS), node, door, street: st.name, rc: Math.hypot(dx(s.x, x), z - s.z) });
    }
  }
  // the centre becomes shops, workplaces, a school and a park; everything else stays housing
  const central = plan.lots.slice().sort((p, q) => p.rc - q.rc || (p.id < q.id ? -1 : 1));
  const want = s.kind === 'city' ? { shop: 12, office: 16, school: 2, park: 3, civic: 1 } : s.kind === 'town' ? { shop: 6, office: 5, school: 1, park: 1, civic: 1 } : { shop: 2, office: 1, school: 0, park: 1, civic: 0 };
  const order = [];
  for (const [k, c] of Object.entries(want)) for (let q = 0; q < c; q++) order.push(k);
  const mix = subRng(world.seed, 'zoning', s.id).shuffle(order);
  mix.forEach((kind, q) => {
    const l = central[q];
    if (!l) return;
    l.kind = kind;
    if (kind === 'shop') {
      const t = SHOPS[q % SHOPS.length];
      Object.assign(l, { shop: t[0], name: `${s.name} ${t[1]}`, h: 5, color: '#f3e3c3', roof: '#9a8f86', w: 12, d: 10 });
    } else if (kind === 'office') Object.assign(l, { name: `${rng.pick(['Tidewater', 'Lantern', 'Meridian', 'Anchor', 'Basalt', 'Northwind', 'Quarry', 'Summit', 'Kiln', 'Harbour'])} ${rng.pick(['Works', 'House', 'Studios', 'Trust', 'Yard', 'Offices'])}`, h: s.kind === 'city' ? rng.int(12, 34) : rng.int(6, 10), color: rng.pick(OFFICE_COLORS), roof: '#7d838a', w: 13, d: 12 });
    else if (kind === 'school') Object.assign(l, { name: `${s.name} School`, h: 7, color: '#e8c39e', roof: '#7a4a3a', w: 15, d: 12 });
    else if (kind === 'civic') Object.assign(l, { name: `${s.name} Town Hall`, h: 11, color: '#e9dcc3', roof: '#5f6f7a', w: 14, d: 12 });
    else Object.assign(l, { name: `${s.name} ${rng.pick(['Green', 'Park', 'Gardens', 'Common'])}`, h: 0, w: 15, d: 15 });
  });
  plan.workplaces = plan.lots.filter((l) => ['shop', 'office', 'school', 'civic'].includes(l.kind)).map((l) => plan.lots.indexOf(l));
  const schools = plan.lots.filter((l) => l.kind === 'school').map((l) => plan.lots.indexOf(l));
  plan.parks = plan.lots.filter((l) => l.kind === 'park').map((l) => plan.lots.indexOf(l));
  plan.shops = plan.lots.filter((l) => l.kind === 'shop').map((l) => plan.lots.indexOf(l));

  // harbour: the nearest reachable shore gets a pier and a boat loop in navigable water
  if (s.coastal) {
    let best = null;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (let d = 60; d < s.radius + 500; d += 12) {
        const x = s.x + Math.cos(a) * d;
        const z = s.z + Math.sin(a) * d;
        if (H(x, z) < -0.3) {
          if ((!best || d < best.d) && H(x + Math.cos(a) * 60, z + Math.sin(a) * 60) < -2.5) best = { a, d };
          break;
        }
      }
    }
    if (best) {
      const p = (d, side = 0) => ({ x: wrapX(s.x + Math.cos(best.a) * d - Math.sin(best.a) * side), z: s.z + Math.sin(best.a) * d + Math.cos(best.a) * side });
      const nav = (q) => H(q.x, q.z) < -2.5;
      const loop = [p(best.d + 62), p(best.d + 190, 90), p(best.d + 300, 260), p(best.d + 180, 380), p(best.d + 90, 170)];
      const route = loop.every(nav) ? loop : [p(best.d + 62), p(best.d + 150)].every(nav) ? [p(best.d + 62), p(best.d + 150)] : null;
      plan.harbour = { a: p(best.d - 14), b: p(best.d + 52), route, angle: best.a };
      // a quay path from the nearest street node to the pier
      let near = 0;
      plan.nodes.forEach((nd, i) => {
        if (reach.has(i) && Math.hypot(dx(nd.x, plan.harbour.a.x), plan.harbour.a.z - nd.z) < Math.hypot(dx(plan.nodes[near].x, plan.harbour.a.x), plan.harbour.a.z - plan.nodes[near].z)) near = i;
      });
      plan.harbour.node = near;
    }
  }
  // a walking trail out to a viewpoint beyond the edge of town
  for (let k = 0; k < (s.kind === 'village' ? 1 : 2); k++) {
    const a = rng.float(0, Math.PI * 2);
    const far = { x: s.x + Math.cos(a) * (s.radius + rng.int(380, 700)), z: s.z + Math.sin(a) * (s.radius + rng.int(380, 700)) };
    let from = 0;
    plan.nodes.forEach((nd, i) => {
      if (reach.has(i) && Math.hypot(dx(nd.x, far.x), far.z - nd.z) < Math.hypot(dx(plan.nodes[from].x, far.x), far.z - plan.nodes[from].z)) from = i;
    });
    const A = plan.nodes[from];
    const pts = [0, 0.33, 0.66, 1].map((t, q) => ({ x: wrapX(A.x + dx(A.x, far.x) * t + (q === 1 || q === 2 ? Math.sin(a) * 40 * (q === 1 ? 1 : -1) : 0)), z: A.z + (far.z - A.z) * t - (q === 1 || q === 2 ? Math.cos(a) * 40 * (q === 1 ? 1 : -1) : 0) }));
    let ok = true;
    for (let q = 1; q < pts.length && ok; q++) for (let t = 0; t <= 1; t += 0.1) if (HR(pts[q - 1].x + dx(pts[q - 1].x, pts[q].x) * t, pts[q - 1].z + (pts[q].z - pts[q - 1].z) * t) < 0.8) ok = false;
    if (ok) plan.trails.push({ id: `${s.id}:t${k}`, node: from, name: `${s.name} ${k ? 'Ridge' : 'Lookout'} Trail`, pts });
  }

  // households
  const houses = plan.lots.filter((l) => l.kind === 'house');
  const surnames = rng.shuffle(SURNAMES);
  const adults = [];
  houses.forEach((house, hk) => {
    const hi = plan.lots.indexOf(house);
    const size = [1, 2, 2, 3, 3, 4][hashString(`${s.id}|hh|${hk}`) % 6];
    for (let m = 0; m < size; m++) {
      const child = m >= 2;
      const age = child ? rng.int(6, 17) : m === 0 && size === 1 && rng.chance(0.3) ? rng.int(66, 86) : rng.int(22, 64);
      const r = { id: `${s.id}:r${plan.residents.length}`, name: `${rng.pick(FIRST_NAMES)} ${surnames[hk % surnames.length]}`, age, home: hi, role: child ? (schools.length ? 'student' : 'child') : age > 65 ? 'retiree' : 'adult', work: child && schools.length ? schools[hk % schools.length] : null, settlement: s.id };
      plan.residents.push(r);
      if (r.role === 'adult') adults.push(r);
    }
  });
  // one adult in six commutes by road to a neighbouring settlement; half the rest work locally
  const links = s.roads.map((id) => world.roadById[id]).filter(Boolean);
  adults.forEach((r, k) => {
    const pick = hashString(`${r.id}|job`) % 100;
    if (links.length && (k % 6 === 0 || pick < 4)) {
      const road = links[k % links.length];
      r.role = 'commuter';
      r.road = road.id;
      r.workAt = road.a === s.id ? road.b : road.a;
      r.slot = k;
    } else if (plan.workplaces.length && pick < 62) {
      r.role = 'worker';
      r.work = plan.workplaces[k % plan.workplaces.length];
    } else r.role = 'home';
  });

  // the railway station at the edge of town: a footpath from the nearest street corner to the
  // platform, a `station` node the street network can route to, and the residents who use the train.
  // Added after everything else and without touching the plan's random stream, so the town itself
  // (streets, lots, people, their ids, roles and car commutes) is the same with or without a line.
  const st = world.rail?.stations.find((q) => q.settlement === s.id);
  if (st) {
    let near = 0;
    let best = Infinity;
    plan.nodes.forEach((nd, i) => {
      const d = Math.hypot(dx(nd.x, st.entrance.x), st.entrance.z - nd.z);
      if (reach.has(i) && d < best) {
        best = d;
        near = i;
      }
    });
    const node = plan.nodes.length;
    plan.nodes.push({ id: `${s.id}:station`, x: st.entrance.x, z: st.entrance.z, station: st.id });
    plan.adj.push([{ to: near, len: best }]);
    plan.adj[near].push({ to: node, len: best });
    plan.station = { id: st.id, name: st.name, node, street: near, entrance: st.entrance, platform: st.platform };
    plan.footpaths.push({ id: `${s.id}:fp0`, kind: 'footpath', station: st.id, node: near, name: `${st.name} footpath`, pts: [{ x: plan.nodes[near].x, z: plan.nodes[near].z }, { x: st.entrance.x, z: st.entrance.z }, { x: st.platform.x, z: st.platform.z }] });
    const others = world.rail.stations.filter((q) => q.id !== st.id);
    for (const r of plan.residents) {
      const q = hashString(`${r.id}|rail`);
      const to = others[(q >>> 12) % others.length];
      // people who work from home take a job down the line; some of the retired go out for the day by train
      if (r.role === 'home' && q % 100 < 22) r.rail = { kind: 'commute', line: world.rail.id, from: st.id, to: to.id, toSettlement: to.settlement, slot: q >>> 8 };
      else if (r.role === 'retiree' && q % 100 < 60) r.rail = { kind: 'outing', line: world.rail.id, from: st.id, to: to.id, toSettlement: to.settlement, slot: q >>> 8 };
    }
    plan.riders = plan.residents.filter((r) => r.rail);
  }
  return plan;
}

/** Shortest street path between two plan nodes: node indices from → to. */
export function streetPath(plan, from, to) {
  if (from === to) return [from];
  plan.pathCache ??= new Map();
  const key = from * 4096 + to;
  let out = plan.pathCache.get(key);
  if (out) return out;
  const dist = new Float64Array(plan.nodes.length).fill(Infinity);
  const prev = new Int32Array(plan.nodes.length).fill(-1);
  const done = new Uint8Array(plan.nodes.length);
  dist[from] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < dist.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === to) break;
    done[u] = 1;
    for (const e of plan.adj[u]) if (dist[u] + e.len < dist[e.to]) {
      dist[e.to] = dist[u] + e.len;
      prev[e.to] = u;
    }
  }
  out = [];
  for (let u = to; u !== -1; u = prev[u]) out.push(u);
  out.reverse();
  if (out[0] !== from) out = [from, to];
  if (plan.pathCache.size > 4000) plan.pathCache.clear();
  plan.pathCache.set(key, out);
  return out;
}
