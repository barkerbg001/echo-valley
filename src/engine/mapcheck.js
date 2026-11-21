// Map validation: actionable warnings for a map document and the world built from it.
// Each issue: { id, level: 'error' | 'warn' | 'info', text, x, z, fix?: { label, type, ... } }.
import { component, findPath } from './graph.js';
import { heightAt } from './terrain.js';
import { BUILDING_KINDS, PATH_KINDS, MAX_BRIDGE, buildingRect, checkBuilding, findUnjoinedCrossings, docHeight, cellsNear, CELLS } from './custommap.js';

const label = (b) => b.name || BUILDING_KINDS[b.kind].label;

export function validateMap(doc, world) {
  const issues = [];
  const add = (level, id, text, x, z, fix = null) => issues.push({ id, level, text, x, z, fix });
  const H = (x, z) => heightAt(world.terrain, x, z);
  const plotById = Object.fromEntries(world.plots.map((p) => [p.id, p]));

  // --- placement
  for (const b of doc.buildings) {
    const c = checkBuilding(doc, b, b.id);
    if (!c.ok) {
      const r = buildingRect(b);
      const flooded = [[r.x0, r.z0], [r.x1, r.z1], [r.x0, r.z1], [r.x1, r.z0], [b.x, b.z]].some(([x, z]) => H(x, z) < 0.4);
      add('error', `place:${b.id}`, flooded ? `${label(b)} is flooded — raise the ground, lower the sea level or move it` : `${label(b)}: ${c.reason}`, b.x, b.z, flooded ? { label: 'Raise the ground', type: 'raise', buildingId: b.id } : null);
    }
    const at = world.info.buildings[b.id];
    if (!at?.attached) add('error', `access:${b.id}`, `${label(b)} has no access — no road or path within 45 m of its entrance`, b.x, b.z, { label: 'Select it', type: 'select', buildingId: b.id });
    if (b.kind === 'pier' && at && at.navigable === false) add('warn', `pier:${b.id}`, `${label(b)} has no navigable water in front of it (boats need 2.2 m of depth) — no boats will sail`, b.x, b.z);
  }

  // --- paths: water, bridges, grades, missing junctions
  for (const path of doc.paths) {
    for (let k = 1; k < path.nodes.length; k++) {
      const a = doc.nodes[path.nodes[k - 1]];
      const b = doc.nodes[path.nodes[k]];
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      if (H(a.x, a.z) < 0.3 || H(b.x, b.z) < 0.3) {
        add('error', `flood:${path.id}:${k}`, `${path.name} ends under water — its ${PATH_KINDS[path.kind].label.toLowerCase()} is flooded and stranded`, mid.x, mid.z, { label: 'Remove this path', type: 'removePath', pathId: path.id });
        continue;
      }
      let run = 0;
      let longest = 0;
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(1, Math.ceil(L / 4));
      for (let s = 0; s <= n; s++) {
        if (H(a.x + ((b.x - a.x) * s) / n, a.z + ((b.z - a.z) * s) / n) < 0.3) {
          run += L / n;
          longest = Math.max(longest, run);
        } else run = 0;
      }
      if (longest > MAX_BRIDGE) add('error', `bridge:${path.id}:${k}`, `${path.name} crosses ${Math.round(longest)} m of water — too far to bridge (limit ${MAX_BRIDGE} m)`, mid.x, mid.z, { label: 'Remove this path', type: 'removePath', pathId: path.id });
    }
  }
  for (const x of findUnjoinedCrossings(doc)) {
    const A = doc.paths.find((p) => p.id === x.a);
    const B = doc.paths.find((p) => p.id === x.b);
    add('warn', `cross:${x.a}:${x.b}:${Math.round(x.x)}`, `${A.name} and ${B.name} cross without a junction — traffic can’t turn between them`, x.x, x.z, { label: A.kind === 'road' && B.kind === 'road' ? 'Add a junction' : 'Add a crossing', type: 'join', a: x.a, b: x.b });
  }

  // --- connectivity
  const pedComp = {};
  const roadComp = {};
  let n = 0;
  for (const id of world.graph.nodeOrder) if (pedComp[id] === undefined) {
    for (const m of component(world.graph, id)) pedComp[m] = n;
    n++;
  }
  for (const id of world.roads.nodeOrder) if (roadComp[id] === undefined) {
    for (const m of component(world.roads, id)) roadComp[m] = n;
    n++;
  }
  const attached = doc.buildings.filter((b) => world.info.buildings[b.id]?.attached);
  const homes = attached.filter((b) => b.kind === 'house');
  const dests = attached.filter((b) => ['shop', 'office', 'school'].includes(b.kind));
  // districts: groups of buildings on separate walking networks
  const groups = new Map();
  for (const b of attached) {
    const c = pedComp[plotById[b.id].entrance];
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c).push(b);
  }
  if (groups.size > 1) {
    const sorted = [...groups.values()].sort((a, b) => b.length - a.length);
    const main = sorted[0];
    for (const g of sorted.slice(1)) {
      // nearest pair of path nodes between this group and the main network → suggested link
      const link = nearestLink(doc, world, pedComp, pedComp[plotById[g[0].id].entrance], pedComp[plotById[main[0].id].entrance]);
      const names = g.slice(0, 2).map(label).join(' and ') + (g.length > 2 ? ` and ${g.length - 2} more` : '');
      add('error', `island:${g[0].id}`, `Disconnected: ${names} ${g.length === 1 ? 'is' : 'are'} cut off from the rest of the map — no road or path joins them${link ? ` (the gap is ${Math.round(link.d)} m)` : ''}`, link ? (link.a.x + link.b.x) / 2 : g[0].x, link ? (link.a.z + link.b.z) / 2 : g[0].z,
        link ? { label: 'Connect with a road', type: 'connect', a: link.a, b: link.b } : null);
    }
  }
  // can each home's residents drive to work? (reported when walking works but roads don't join)
  const spotOf = (id) => world.parking.spots[world.parking.homeSpot[id] ?? world.parking.placeSpot[id]];
  let noDrive = 0;
  let firstNoDrive = null;
  for (const h of homes) {
    const hs = spotOf(h.id);
    const walk = dests.filter((d) => pedComp[plotById[d.id].entrance] === pedComp[plotById[h.id].entrance]);
    if (!walk.length || !hs) continue;
    const drivable = walk.some((d) => spotOf(d.id) && roadComp[spotOf(d.id).roadNode] === roadComp[hs.roadNode]);
    if (!drivable && walk.every((d) => Math.hypot(d.x - h.x, d.z - h.z) > world.driveFar)) {
      noDrive++;
      firstNoDrive ??= h;
    }
  }
  if (noDrive) add('warn', 'nodrive', `${noDrive} home${noDrive === 1 ? '' : 's'} can only reach work on foot — the roads between them and any workplace don’t join up`, firstNoDrive.x, firstNoDrive.z);

  // --- habitats and population
  let drowned = 0;
  let hx = 0;
  let hz = 0;
  for (let k = 0; k < CELLS; k++) {
    if (!doc.habitat[k] || doc.habitat[k] === 4) continue;
    if (world.terrain.heights[k] < 0.5) {
      drowned++;
      const i = k % 161;
      hx = -800 + i * 10;
      hz = -800 + ((k - i) / 161) * 10;
    }
  }
  if (drowned > 4) add('warn', 'habitat', `${drowned * 100} m² of wildlife habitat is under water and won’t be used`, hx, hz);
  if (!doc.buildings.some((b) => b.kind === 'house')) add('info', 'nohomes', 'No homes yet — place a home so someone lives here', 0, 0);
  else if (!dests.length) add('info', 'nowork', 'No shops, workplaces or schools — residents will have nowhere to go', 0, 0);
  if (!doc.paths.length && doc.buildings.length) add('info', 'nopaths', 'No roads or paths — draw one so buildings can be reached', 0, 0);
  const order = { error: 0, warn: 1, info: 2 };
  return issues.sort((a, b) => order[a.level] - order[b.level]);
}

function nearestLink(doc, world, comp, ca, cb) {
  let best = null;
  const A = world.graph.nodeOrder.filter((id) => comp[id] === ca && world.graph.nodes[id].kind !== 'door');
  const B = world.graph.nodeOrder.filter((id) => comp[id] === cb && world.graph.nodes[id].kind !== 'door');
  for (const a of A) for (const b of B) {
    const na = world.graph.nodes[a];
    const nb = world.graph.nodes[b];
    const d = Math.hypot(na.x - nb.x, na.z - nb.z);
    if (!best || d < best.d) best = { d, a: { x: na.x, z: na.z }, b: { x: nb.x, z: nb.z } };
  }
  return best;
}

/** What a new sea level would flood or strand: counts and the cells that change sides. */
export function previewSeaLevel(doc, level) {
  const delta = level - doc.seaLevel;
  const flooded = [];
  const exposed = [];
  for (let k = 0; k < CELLS; k++) {
    const now = doc.heights[k] - doc.seaLevel;
    const then = doc.heights[k] - level;
    if (now >= 0 && then < 0) flooded.push(k);
    else if (now < 0 && then >= 0) exposed.push(k);
  }
  const wet = (x, z) => heightAt(doc, x, z) - level < 0.4;
  const buildings = doc.buildings.filter((b) => {
    const r = buildingRect(b);
    return [[r.x0, r.z0], [r.x1, r.z1], [r.x0, r.z1], [r.x1, r.z0], [b.x, b.z]].some(([x, z]) => wet(x, z));
  });
  let pathMetres = 0;
  for (const path of doc.paths) for (let k = 1; k < path.nodes.length; k++) {
    const a = doc.nodes[path.nodes[k - 1]];
    const b = doc.nodes[path.nodes[k]];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(L / 5));
    for (let s = 0; s < n; s++) if (wet(a.x + ((b.x - a.x) * (s + 0.5)) / n, a.z + ((b.z - a.z) * (s + 0.5)) / n)) pathMetres += L / n;
  }
  return { delta, flooded, exposed, buildings: buildings.map((b) => ({ id: b.id, name: label(b) })), pathMetres: Math.round(pathMetres) };
}

/** Commute summary for a simulation over a custom world: who can reach work, and how. */
export function commuteReport(sim) {
  const out = [];
  const w = sim.world;
  for (const r of sim.residents) {
    if (!r.workplaceId && !r.schoolId) continue;
    const destId = r.workplaceId ?? r.schoolId;
    const home = sim.places[r.homeId];
    const dest = sim.places[destId];
    const walk = findPath(sim.graph, home.entrance, dest.entrance, sim.blocked);
    const hs = w.parking.spots[w.parking.homeSpot[r.homeId]];
    const ds = w.parking.spots[w.parking.placeSpot?.[destId]];
    const road = r.drives && hs && ds ? findPath(w.roads, hs.roadNode, ds.roadNode, sim.blocked) : null;
    const straight = Math.hypot(sim.graph.nodes[home.entrance].x - sim.graph.nodes[dest.entrance].x, sim.graph.nodes[home.entrance].z - sim.graph.nodes[dest.entrance].z);
    const mode = road && straight >= (w.driveFar ?? Infinity) ? 'drive' : walk ? 'walk' : road ? 'drive' : 'none';
    out.push({ id: r.id, name: r.name, homeId: r.homeId, destId, destName: dest.name, mode, metres: Math.round(mode === 'drive' ? road.length : walk?.length ?? 0), roadEdges: mode === 'drive' ? road.edges : [], next: r.agenda.find((i) => i.placeId === destId)?.at ?? null });
  }
  return out;
}
void docHeight; void cellsNear;
