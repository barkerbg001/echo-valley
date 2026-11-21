// Procedural neighbourhood layout. Produces a single data structure that is used
// for rendering, picking and pedestrian navigation.
import { subRng, hashString } from './rng.js';
import { createGraph, addNode, addEdge, component } from './graph.js';
import {
  STREET_NAMES_H, STREET_NAMES_V, MAIN_STREET_NAMES, SCHOOL_NAMES, PARK_NAMES, HUB_NAMES,
  SHOP_TYPES, REQUIRED_SHOPS, OPTIONAL_SHOPS, HOUSE_STYLES, HOUSE_COLORS, ROOF_COLORS, SURNAMES,
  OFFICE_NAMES, OFFICE_COLORS, CITY_QUARTERS,
} from './catalog.js';

export const ROAD = 9; // carriageway width between blocks
export const WALK_INSET = 1.25; // sidewalk centre-line distance from the block edge
export const SIDEWALK = 2.5; // sidewalk band width (kerb to property line)
export const LOT_INSET = 2.7; // plots start this far inside the block edge
export const LANE_HALF = 1.8; // half width of a through-block footpath
export const MAX_ATTEMPTS = 6;

export class GenerationError extends Error {
  constructor(message, issues = []) {
    super(message);
    this.name = 'GenerationError';
    this.issues = issues;
  }
}

/**
 * Generate a validated world for a seed. Retries with derived seeds a bounded
 * number of times, then throws GenerationError.
 */
export function generateWorld(seed, { validate = validateWorld, maxAttempts = MAX_ATTEMPTS } = {}) {
  const seedStr = String(seed ?? '').trim() || 'neighbourhood';
  let lastIssues = [];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let world;
    try {
      world = buildWorld(seedStr, attempt);
    } catch (err) {
      lastIssues = [`Layout error: ${err.message}`];
      continue;
    }
    const issues = validate(world);
    if (issues.length === 0) return world;
    lastIssues = issues;
  }
  throw new GenerationError(`Could not generate a valid neighbourhood for seed "${seedStr}"`, lastIssues);
}

/**
 * Generate one validated district (neighbourhood or city) centred at (cx, cz) with ids
 * prefixed by `prefix`. Used by the regional generator.
 */
export function generateDistrict(seed, opts = {}, maxAttempts = MAX_ATTEMPTS) {
  let lastIssues = [];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let world;
    try {
      world = buildWorld(seed, attempt, opts);
    } catch (err) {
      lastIssues = [`Layout error: ${err.message}`];
      continue;
    }
    const issues = validateWorld(world);
    if (issues.length === 0) return world;
    lastIssues = issues;
  }
  throw new GenerationError(`Could not generate district "${opts.prefix ?? ''}" for seed "${seed}"`, lastIssues);
}

export function buildWorld(seed, attempt, { profile = 'neighbourhood', cx = 0, cz = 0, prefix = '', maxCols = 5 } = {}) {
  const city = profile === 'city';
  const P = prefix;
  const rng = subRng(seed, 'layout', attempt);
  let C;
  let R;
  let colW;
  let rowD;
  if (city) {
    C = 4;
    R = 3;
    colW = Array.from({ length: C }, () => rng.int(28, 36));
    rowD = Array.from({ length: R }, () => rng.int(26, 32));
  } else {
    C = Math.min(maxCols, rng.pick([4, 4, 5]));
    R = C === 5 ? 3 : rng.pick([3, 3, 4]);
    colW = Array.from({ length: C }, () => rng.int(32, 44));
    rowD = Array.from({ length: R }, () => rng.int(30, 40));
  }
  const totalW = colW.reduce((a, b) => a + b, 0) + ROAD * (C - 1);
  const totalD = rowD.reduce((a, b) => a + b, 0) + ROAD * (R - 1);
  const ox = cx - totalW / 2;
  const oz = cz - totalD / 2;

  // --- Streets ------------------------------------------------------------
  const mainRow = rng.int(0, R - 2); // main street runs below block row `mainRow`
  const hNames = rng.shuffle(STREET_NAMES_H);
  const vNames = rng.shuffle(STREET_NAMES_V);
  const mainName = rng.pick(MAIN_STREET_NAMES);
  const hStreets = []; // index 0..R (0 = northern perimeter)
  for (let k = 0; k <= R; k++) {
    hStreets.push({ id: `h${k}`, name: k === mainRow + 1 ? mainName : hNames[k % hNames.length], axis: 'x', main: k === mainRow + 1 });
  }
  const vStreets = [];
  for (let k = 0; k <= C; k++) vStreets.push({ id: `v${k}`, name: vNames[k % vNames.length], axis: 'z', main: false });

  // --- Blocks ---------------------------------------------------------------
  const blocks = [];
  let zc = oz;
  for (let j = 0; j < R; j++) {
    let xc = ox;
    for (let i = 0; i < C; i++) {
      blocks.push({ id: `${P}b${i}_${j}`, i, j, x0: xc, x1: xc + colW[i], z0: zc, z1: zc + rowD[j], zone: 'residential' });
      xc += colW[i] + ROAD;
    }
    zc += rowD[j] + ROAD;
  }
  const blockAt = (i, j) => blocks[j * C + i];
  const streetOf = (b, side) =>
    side === 'N' ? hStreets[b.j] : side === 'S' ? hStreets[b.j + 1] : side === 'W' ? vStreets[b.i] : vStreets[b.i + 1];

  // --- Zoning -------------------------------------------------------------------
  const stripLen = city ? C : Math.min(C - 1, rng.pick([2, 3]));
  const stripStart = city ? 0 : rng.int(0, C - stripLen);
  const commercial = new Set();
  for (let i = stripStart; i < stripStart + stripLen; i++) {
    blockAt(i, mainRow).zone = 'commercial';
    blockAt(i, mainRow).commercialSide = 'S';
    blockAt(i, mainRow + 1).zone = 'commercial';
    blockAt(i, mainRow + 1).commercialSide = 'N';
    commercial.add(blockAt(i, mainRow).id);
    commercial.add(blockAt(i, mainRow + 1).id);
  }
  const free = rng.shuffle(blocks.filter((b) => b.zone === 'residential'));
  if (city) {
    free.shift().zone = 'civic';
    free.shift().zone = 'carpark';
    for (const b of free) b.zone = 'office';
  } else {
    const park = free.shift();
    park.zone = 'park';
    // school: prefer a block not adjacent to the park
    free.sort((a, b) => adjacency(b, park) - adjacency(a, park));
    const school = free.find((b) => adjacency(b, park) === 0) || free[0];
    school.zone = 'school';
  }
  if (city) {
    for (const b of blocks) b.quarter = b.zone === 'commercial' ? CITY_QUARTERS[0] : b.i < C / 2 ? CITY_QUARTERS[1] : CITY_QUARTERS[2];
  }
  const hubEnd = rng.chance(0.5) ? stripStart : stripStart + stripLen - 1;
  const hubBlock = blockAt(hubEnd, rng.chance(0.5) ? mainRow : mainRow + 1);
  hubBlock.hub = hubEnd === stripStart ? 'start' : 'end';

  // --- Graph + plots ------------------------------------------------------------
  const g = createGraph();
  const plots = [];
  const props = [];
  const attach = {}; // blockId -> side -> [{t, node}]
  const addAttach = (b, side, t, node) => {
    attach[b.id] ??= { N: [], E: [], S: [], W: [] };
    attach[b.id][side].push({ t, node });
  };
  const lanes = [];
  const crossings = [];

  for (const b of blocks) {
    attach[b.id] = { N: [], E: [], S: [], W: [] };
    const I = WALK_INSET;
    addNode(g, `${b.id}_NW`, b.x0 + I, b.z0 + I, 'corner');
    addNode(g, `${b.id}_NE`, b.x1 - I, b.z0 + I, 'corner');
    addNode(g, `${b.id}_SE`, b.x1 - I, b.z1 - I, 'corner');
    addNode(g, `${b.id}_SW`, b.x0 + I, b.z1 - I, 'corner');
  }

  const lotMin = C * R >= 15 ? 17 : 14;
  let plotSeq = 0;
  const newPlot = (b, kind, rect, face, extra = {}) => {
    const plot = { id: `${P}p${plotSeq++}`, blockId: b.id, kind, rect, face, street: streetOf(b, face).name, ...extra };
    plots.push(plot);
    return plot;
  };

  // Shop allocation along the strip.
  const shopFrontages = [];

  for (const b of blocks) {
    const inner = { x0: b.x0 + LOT_INSET, x1: b.x1 - LOT_INSET, z0: b.z0 + LOT_INSET, z1: b.z1 - LOT_INSET };
    const brng = subRng(seed, 'block', attempt, b.id);
    if (b.zone === 'park') {
      const plot = newPlot(b, 'park', inner, 'N', { name: rng.pick(PARK_NAMES) });
      buildPark(g, b, plot, inner, brng, addAttach, props);
      continue;
    }
    if (b.zone === 'civic' || b.zone === 'carpark') {
      const sides = ['N', 'S', 'E', 'W'].filter((s) => !streetOf(b, s).main || b.zone === 'civic');
      const face = brng.pick(sides);
      const plot = newPlot(b, b.zone, inner, face, { name: b.zone === 'civic' ? 'Town Hall' : `${streetOf(b, face).name} Car Park` });
      plot.building = b.zone === 'civic' ? civicBuilding(inner, face, brng) : carparkLayout(inner, face);
      attachDoor(g, b, plot, addAttach);
      continue;
    }
    if (b.zone === 'school') {
      const sides = ['N', 'S', 'E', 'W'].filter((s) => !streetOf(b, s).main);
      const face = brng.pick(sides);
      const plot = newPlot(b, 'school', inner, face, { name: rng.pick(SCHOOL_NAMES) });
      plot.building = schoolBuilding(inner, face, brng);
      attachDoor(g, b, plot, addAttach);
      continue;
    }
    // Residential / commercial blocks are split into two back-to-back halves.
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    let axis;
    if (b.zone === 'commercial') axis = 'NS';
    else if (city) axis = w >= d ? 'NS' : 'EW';
    else axis = w >= d ? (brng.chance(0.8) ? 'NS' : 'EW') : brng.chance(0.8) ? 'EW' : 'NS';
    b.axis = axis;
    const halves =
      axis === 'NS'
        ? [
            { face: 'N', rect: { ...inner, z1: (inner.z0 + inner.z1) / 2 }, u0: inner.x0, u1: inner.x1 },
            { face: 'S', rect: { ...inner, z0: (inner.z0 + inner.z1) / 2 }, u0: inner.x0, u1: inner.x1 },
          ]
        : [
            { face: 'W', rect: { ...inner, x1: (inner.x0 + inner.x1) / 2 }, u0: inner.z0, u1: inner.z1 },
            { face: 'E', rect: { ...inner, x0: (inner.x0 + inner.x1) / 2 }, u0: inner.z0, u1: inner.z1 },
          ];
    // Optional through-block footpath for residential blocks.
    let lane = null;
    const span = halves[0].u1 - halves[0].u0;
    if (b.zone === 'residential' && span > 26 && brng.chance(0.55)) {
      const mid = (halves[0].u0 + halves[0].u1) / 2 + brng.float(-span * 0.15, span * 0.15);
      lane = mid;
      lanes.push({ block: b, axis, at: mid });
    }
    for (const half of halves) {
      const segments = lane === null ? [[half.u0, half.u1]] : [[half.u0, lane - LANE_HALF], [lane + LANE_HALF, half.u1]];
      const isShopHalf = b.zone === 'commercial' && half.face === b.commercialSide;
      for (const [s0, s1] of segments) {
        const len = s1 - s0;
        let widths;
        if (isShopHalf) {
          let hubW = 0;
          if (b.hub) hubW = 17;
          const shopsSpan = len - hubW;
          const n = Math.max(1, Math.round(shopsSpan / brng.float(13, 17)));
          widths = jitterWidths(brng, shopsSpan, n);
          if (b.hub === 'start') widths.unshift(hubW);
          if (b.hub === 'end') widths.push(hubW);
        } else if (city) {
          const n = Math.max(1, Math.round(len / brng.float(13, 18)));
          widths = jitterWidths(brng, len, n);
        } else {
          const n = Math.max(1, Math.round(len / brng.float(lotMin, lotMin + 5)));
          widths = jitterWidths(brng, len, n);
        }
        let u = s0;
        widths.forEach((wd, k) => {
          const rect = lotRect(half, u, u + wd);
          u += wd;
          if (isShopHalf) {
            const isHub = b.hub && ((b.hub === 'start' && k === 0) || (b.hub === 'end' && k === widths.length - 1));
            if (isHub) {
              const plot = newPlot(b, 'hub', rect, half.face, { name: rng.pick(HUB_NAMES) });
              plot.building = hubBuilding(rect, half.face);
              plot.spots = hubSpots(plot.building);
              attachDoor(g, b, plot, addAttach);
            } else {
              const plot = newPlot(b, 'shop', rect, half.face);
              shopFrontages.push(plot);
            }
          } else if (city) {
            const plot = newPlot(b, 'office', rect, half.face, { name: officeName(rng, plots) });
            plot.building = officeBuilding(rect, half.face, brng, b.zone === 'commercial' ? 0.7 : 1);
            attachDoor(g, b, plot, addAttach);
          } else {
            const plot = newPlot(b, 'house', rect, half.face);
            plot.building = houseBuilding(rect, half.face, brng);
            attachDoor(g, b, plot, addAttach);
          }
        });
      }
    }
    if (lane !== null) {
      // Footpath connects both sidewalks through the block.
      const [sa, sb] = axis === 'NS' ? ['N', 'S'] : ['W', 'E'];
      const na = laneEndpoint(g, b, sa, lane);
      const nb = laneEndpoint(g, b, sb, lane);
      addAttach(b, sa, lane, na.id);
      addAttach(b, sb, lane, nb.id);
      addEdge(g, `f_${b.id}`, na.id, nb.id, 'footpath', { closable: true, label: `Footpath through ${streetOf(b, sa).name} block` });
    }
  }

  // Assign shop types along the strip: required first, then optional, a couple vacant.
  const shopPlots = rng.shuffle(shopFrontages);
  const types = [...REQUIRED_SHOPS, ...rng.shuffle(OPTIONAL_SHOPS)];
  const vacantShops = shopPlots.length > REQUIRED_SHOPS.length + 2 ? 1 : 0;
  while (types.length < shopPlots.length - vacantShops) types.push(rng.pick(['cafe', 'grocer', 'bakery', 'butcher']));
  shopPlots.forEach((plot, k) => {
    if (k >= shopPlots.length - vacantShops) {
      plot.kind = 'vacant';
      return;
    }
    const type = types[k];
    plot.shopType = type;
    const meta = SHOP_TYPES[type];
    plot.name = shopName(rng, meta, plots);
    const srng = subRng(seed, 'shop', attempt, plot.id);
    plot.building = shopBuilding(plot.rect, plot.face, srng, meta.color);
  });
  for (const plot of shopPlots) {
    if (plot.kind === 'vacant') plot.building = null;
    const b = blocks.find((x) => x.id === plot.blockId);
    attachDoor(g, b, plot, addAttach, plot.kind === 'vacant');
  }

  // A few residential lots stay vacant so the player can open a corner shop.
  const houses = plots.filter((p) => p.kind === 'house');
  const vacateN = houses.length > 30 ? 3 : 2;
  const vrng = subRng(seed, 'vacant', attempt);
  const shuffledHouses = vrng.shuffle(houses);
  for (let k = 0; k < vacateN && k < shuffledHouses.length; k++) {
    const p = shuffledHouses[k];
    p.kind = 'vacant';
    p.building = null;
    // vacant plots keep their door/sidewalk connector so a future shop is connected
  }

  // --- Sidewalk rings ----------------------------------------------------------------
  // Mid-block crossings on long street segments.
  const xrng = subRng(seed, 'crossings', attempt);
  const crossingCandidates = [];
  for (let j = 0; j < R; j++) {
    for (let i = 0; i < C - 1; i++) {
      const a = blockAt(i, j);
      const b = blockAt(i + 1, j);
      crossingCandidates.push({ id: `${P}x_v${i + 1}_${j}_n`, a: `${a.id}_NE`, b: `${b.id}_NW`, street: vStreets[i + 1].name });
      crossingCandidates.push({ id: `${P}x_v${i + 1}_${j}_s`, a: `${a.id}_SE`, b: `${b.id}_SW`, street: vStreets[i + 1].name });
      if (a.z1 - a.z0 > 34 && xrng.chance(0.4)) {
        const zm = (a.z0 + a.z1) / 2 + xrng.float(-3, 3);
        const na = addNode(g, `${a.id}_Em`, a.x1 - WALK_INSET, zm, 'sidewalk');
        const nb = addNode(g, `${b.id}_Wm`, b.x0 + WALK_INSET, zm, 'sidewalk');
        addAttach(a, 'E', zm, na.id);
        addAttach(b, 'W', zm, nb.id);
        crossingCandidates.push({ id: `${P}x_v${i + 1}_${j}_m`, a: na.id, b: nb.id, street: vStreets[i + 1].name, mid: true });
      }
    }
  }
  for (let j = 0; j < R - 1; j++) {
    for (let i = 0; i < C; i++) {
      const a = blockAt(i, j);
      const b = blockAt(i, j + 1);
      crossingCandidates.push({ id: `${P}x_h${j + 1}_${i}_w`, a: `${a.id}_SW`, b: `${b.id}_NW`, street: hStreets[j + 1].name });
      crossingCandidates.push({ id: `${P}x_h${j + 1}_${i}_e`, a: `${a.id}_SE`, b: `${b.id}_NE`, street: hStreets[j + 1].name });
      if (a.x1 - a.x0 > 36 && xrng.chance(hStreets[j + 1].main ? 0.7 : 0.35)) {
        const xm = (a.x0 + a.x1) / 2 + xrng.float(-4, 4);
        const ok = !attach[a.id].S.some((p) => Math.abs(p.t - xm) < 2.5) && !attach[b.id].N.some((p) => Math.abs(p.t - xm) < 2.5);
        if (ok) {
          const na = addNode(g, `${a.id}_Sm`, xm, a.z1 - WALK_INSET, 'sidewalk');
          const nb = addNode(g, `${b.id}_Nm`, xm, b.z0 + WALK_INSET, 'sidewalk');
          addAttach(a, 'S', xm, na.id);
          addAttach(b, 'N', xm, nb.id);
          crossingCandidates.push({ id: `${P}x_h${j + 1}_${i}_m`, a: na.id, b: nb.id, street: hStreets[j + 1].name, mid: true });
        }
      }
    }
  }

  for (const b of blocks) {
    const at = attach[b.id];
    const ring = {
      N: { from: `${b.id}_NW`, to: `${b.id}_NE`, pts: at.N },
      E: { from: `${b.id}_NE`, to: `${b.id}_SE`, pts: at.E },
      S: { from: `${b.id}_SW`, to: `${b.id}_SE`, pts: at.S },
      W: { from: `${b.id}_NW`, to: `${b.id}_SW`, pts: at.W },
    };
    for (const side of ['N', 'E', 'S', 'W']) {
      const { from, to, pts } = ring[side];
      const sorted = pts.slice().sort((p, q) => p.t - q.t || (p.node < q.node ? -1 : 1));
      const chain = [from, ...sorted.map((p) => p.node), to];
      for (let k = 0; k < chain.length - 1; k++) {
        addEdge(g, `w_${b.id}_${side}${k}`, chain[k], chain[k + 1], 'sidewalk', {
          closable: true,
          label: `Sidewalk on ${streetOf(b, side).name}`,
        });
      }
    }
  }

  // Corner + mid-block crossings; randomly omit some corner ones but keep the graph connected.
  const omitted = [];
  for (const c of crossingCandidates) {
    if (!c.mid && xrng.chance(0.14)) {
      omitted.push(c);
      continue;
    }
    addEdge(g, c.id, c.a, c.b, 'crossing', { closable: true, label: `Crossing over ${c.street}`, mid: !!c.mid });
    crossings.push(c.id);
  }
  // Repair connectivity deterministically.
  for (const c of omitted) {
    const comp = component(g, g.nodeOrder[0]);
    if (comp.size === g.nodeOrder.length) break;
    if (!comp.has(c.a) || !comp.has(c.b)) {
      addEdge(g, c.id, c.a, c.b, 'crossing', { closable: true, label: `Crossing over ${c.street}` });
      crossings.push(c.id);
    }
  }

  // --- Street props: lamps at corners, trees along kerbs ------------------------------
  const prng = subRng(seed, 'props', attempt);
  for (const b of blocks) {
    const k = 0.45;
    const corners = [
      [b.x0 + k, b.z0 + k], [b.x1 - k, b.z0 + k], [b.x1 - k, b.z1 - k], [b.x0 + k, b.z1 - k],
    ];
    corners.forEach(([x, z], idx) => {
      if ((idx + b.i + b.j) % 2 === 0) props.push({ type: 'lamp', x, z });
    });
    if (b.zone === 'park' || b.zone === 'school') continue;
    // street trees along N/S kerbs between attachments
    for (const side of ['N', 'S', 'E', 'W']) {
      const horiz = side === 'N' || side === 'S';
      const len = horiz ? b.x1 - b.x0 : b.z1 - b.z0;
      const count = Math.floor(len / 11);
      for (let n = 1; n < count; n++) {
        if (!prng.chance(b.zone === 'commercial' ? 0.35 : 0.6)) continue;
        const t = (horiz ? b.x0 : b.z0) + (n * len) / count + prng.float(-1.2, 1.2);
        const pts = attach[b.id][side];
        if (pts.some((p) => Math.abs(p.t - t) < 2.6)) continue;
        const off = 0.45;
        const x = side === 'W' ? b.x0 + off : side === 'E' ? b.x1 - off : t;
        const z = side === 'N' ? b.z0 + off : side === 'S' ? b.z1 - off : t;
        if (b.zone === 'commercial' && side === b.commercialSide && prng.chance(0.5)) {
          props.push({ type: 'bench', x, z, rot: horiz ? 0 : Math.PI / 2 });
        } else {
          props.push({ type: 'tree', x, z, scale: prng.float(0.75, 1.1), variant: prng.int(0, 2) });
        }
      }
    }
  }
  // Garden trees and hedges for houses
  for (const p of plots) {
    if (p.kind !== 'house' || !p.building) continue;
    const r = subRng(seed, 'garden', attempt, p.id);
    const back = backyardPoint(p, r);
    if (r.chance(0.75)) props.push({ type: 'tree', x: back.x, z: back.z, scale: r.float(0.7, 1.05), variant: r.int(0, 2) });
    if (r.chance(0.4)) props.push({ type: 'bush', ...backyardPoint(p, r), scale: r.float(0.6, 1) });
    p.garden = { hedge: r.chance(0.55), hedgeColor: r.pick(['#5d8a3f', '#4f7d3a', '#6b9a4a']), path: true };
  }
  for (const p of plots) {
    if (p.kind === 'vacant') {
      const r = subRng(seed, 'vacant-props', attempt, p.id);
      p.vacantLook = { dirt: r.chance(0.5), sign: true, weeds: r.int(2, 5) };
    }
  }

  // --- Places --------------------------------------------------------------------------
  const places = {};
  const numbering = {};
  const sortedPlots = plots.slice().sort((a, b) => doorKey(a, g) - doorKey(b, g));
  for (const p of sortedPlots) {
    numbering[p.street] = (numbering[p.street] ?? 0) + 1;
    p.number = numbering[p.street] * 2 - (p.face === 'N' || p.face === 'W' ? 1 : 0);
    p.address = `${p.number} ${p.street}`;
  }
  for (const p of plots) {
    if (p.kind === 'vacant') continue;
    places[p.id] = placeFromPlot(p);
  }

  return {
    version: 1,
    seed,
    attempt,
    profile,
    prefix: P,
    center: { x: cx, z: cz },
    grid: { C, R, colW, rowD, ox, oz, totalW, totalD, mainRow },
    streets: [...hStreets, ...vStreets],
    blocks,
    plots,
    places,
    graph: g,
    props,
    lanes: lanes.map((l) => ({ blockId: l.block.id, axis: l.axis, at: l.at })),
    crossings,
    hash: hashString(seed),
  };
}

function doorKey(p, g) {
  const n = g.nodes[p.door];
  return n ? (n.x + 1000) * 10000 + (n.z + 1000) : 0;
}

export function placeFromPlot(p) {
  const base = { id: p.id, plotId: p.id, kind: p.kind, entrance: p.entrance ?? p.door, address: p.address, name: p.name };
  if (p.kind === 'shop') {
    const meta = SHOP_TYPES[p.shopType];
    return { ...base, shopType: p.shopType, category: meta.category, hours: meta.hours, typeLabel: meta.label, playerBuilt: !!p.playerBuilt };
  }
  if (p.kind === 'house') return { ...base, name: p.address };
  if (p.kind === 'office') return { ...base, hours: OFFICE_HOURS, typeLabel: 'Offices' };
  if (p.kind === 'civic') return { ...base, hours: CIVIC_HOURS, typeLabel: 'Town Hall' };
  if (p.kind === 'carpark') return { ...base, typeLabel: 'Car park' };
  if (p.kind === 'park') return { ...base, spots: p.spots };
  if (p.kind === 'hub') return { ...base, spots: p.spots };
  return base;
}

const OFFICE_HOURS = [[30600, 63000], [30600, 63000], [30600, 63000], [30600, 63000], [30600, 61200], null, null];
const CIVIC_HOURS = [[32400, 59400], [32400, 59400], [32400, 59400], [32400, 59400], [32400, 57600], null, null];

function officeName(rng, plots) {
  const used = new Set(plots.map((p) => p.name).filter(Boolean));
  const options = OFFICE_NAMES.filter((n) => !used.has(n));
  return options.length ? rng.pick(options) : `${rng.pick(SURNAMES)} & ${rng.pick(SURNAMES)} Offices`;
}

function shopName(rng, meta, plots) {
  const used = new Set(plots.map((p) => p.name).filter(Boolean));
  const options = meta.names.filter((n) => !used.has(n));
  if (options.length) return rng.pick(options);
  return `${rng.pick(SURNAMES)}'s ${meta.label}`;
}

function adjacency(a, b) {
  return Math.abs(a.i - b.i) + Math.abs(a.j - b.j) <= 1 ? 1 : 0;
}

function jitterWidths(rng, total, n) {
  const raw = Array.from({ length: n }, () => rng.float(0.85, 1.15));
  const s = raw.reduce((a, b) => a + b, 0);
  return raw.map((r) => (r / s) * total);
}

function lotRect(half, u0, u1) {
  const r = half.rect;
  if (half.face === 'N' || half.face === 'S') return { x0: u0, x1: u1, z0: r.z0, z1: r.z1 };
  return { x0: r.x0, x1: r.x1, z0: u0, z1: u1 };
}

/** Front edge position helpers. */
function frontInfo(rect, face, setback) {
  const cx = (rect.x0 + rect.x1) / 2;
  const cz = (rect.z0 + rect.z1) / 2;
  switch (face) {
    case 'N': return { x: cx, z: rect.z0 + setback, nx: 0, nz: -1 };
    case 'S': return { x: cx, z: rect.z1 - setback, nx: 0, nz: 1 };
    case 'W': return { x: rect.x0 + setback, z: cz, nx: -1, nz: 0 };
    default: return { x: rect.x1 - setback, z: cz, nx: 1, nz: 0 };
  }
}

function sidewalkPoint(b, face, x, z) {
  switch (face) {
    case 'N': return { x, z: b.z0 + WALK_INSET, t: x };
    case 'S': return { x, z: b.z1 - WALK_INSET, t: x };
    case 'W': return { x: b.x0 + WALK_INSET, z, t: z };
    default: return { x: b.x1 - WALK_INSET, z, t: z };
  }
}

function attachDoor(g, b, plot, addAttach, vacant = false) {
  const setback = plot.building?.setback ?? (plot.kind === 'shop' ? 0.8 : 3);
  const door = plot.building?.door ?? frontInfo(plot.rect, plot.face, setback);
  const dn = addNode(g, `d_${plot.id}`, door.x, door.z, 'door', { plot: plot.id });
  const sp = sidewalkPoint(b, plot.face, door.x, door.z);
  const sn = addNode(g, `s_${plot.id}`, sp.x, sp.z, 'sidewalk');
  addAttach(b, plot.face, sp.t, sn.id);
  addEdge(g, `e_${plot.id}`, sn.id, dn.id, 'door', { closable: false, label: vacant ? 'Plot entrance' : `Entrance to ${plot.name ?? 'building'}` });
  plot.door = dn.id;
  plot.entrance = dn.id;
  plot.sidewalkNode = sn.id;
}

function laneEndpoint(g, b, side, at) {
  const p = sidewalkPoint(b, side, at, at);
  return addNode(g, `${b.id}_lane_${side}`, p.x, p.z, 'sidewalk');
}

export function houseBuilding(rect, face, rng) {
  const horiz = face === 'N' || face === 'S';
  const frontage = horiz ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
  const depthAvail = horiz ? rect.z1 - rect.z0 : rect.x1 - rect.x0;
  const setback = rng.float(2.6, 4.2);
  const width = Math.max(6, frontage - rng.float(3, 5.5));
  const depth = Math.min(depthAvail - setback - 3, rng.float(7, 10));
  const style = rng.pick(HOUSE_STYLES);
  const storeys = style === 'tall' ? 2 : style === 'cottage' ? 1 : rng.pick([1, 2, 2]);
  const f = frontInfo(rect, face, setback);
  // centre of footprint is behind the door along -normal
  const cx = f.x - f.nx * (depth / 2);
  const cz = f.z - f.nz * (depth / 2);
  return {
    type: 'house', style, storeys, setback,
    cx, cz,
    w: horiz ? width : depth, d: horiz ? depth : width,
    h: storeys * 3 + (style === 'tall' ? 1.2 : 0),
    roofH: style === 'flat' ? 0.4 : rng.float(1.8, 2.8),
    color: rng.pick(HOUSE_COLORS), roof: rng.pick(ROOF_COLORS), trim: '#fbf6ec',
    face, door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz },
    chimney: rng.chance(0.5),
    doorColor: rng.pick(['#6b3e26', '#2e5a87', '#9c2f2f', '#2f6b4f', '#333333']),
  };
}

export function shopBuilding(rect, face, rng, accent) {
  const horiz = face === 'N' || face === 'S';
  const frontage = horiz ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
  const depthAvail = horiz ? rect.z1 - rect.z0 : rect.x1 - rect.x0;
  const setback = 0.6;
  const width = frontage - 0.6;
  const depth = Math.min(depthAvail - setback - 1, rng.float(9, 12));
  const f = frontInfo(rect, face, setback);
  const cx = f.x - f.nx * (depth / 2);
  const cz = f.z - f.nz * (depth / 2);
  return {
    type: 'shop', setback, cx, cz,
    w: horiz ? width : depth, d: horiz ? depth : width,
    h: rng.float(4.6, 7.2), color: rng.pick(['#f3e3c3', '#e9d2b5', '#f6efe1', '#e2c9a6', '#d8e2dc']),
    accent, face, door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz }, parapet: rng.chance(0.6), roof: '#9a8f86',
  };
}

function hubBuilding(rect, face) {
  const f = frontInfo(rect, face, 3.2);
  const horiz = face === 'N' || face === 'S';
  return {
    type: 'hub', setback: 3.2, face,
    cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2,
    w: rect.x1 - rect.x0, d: rect.z1 - rect.z0, horiz,
    door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz },
  };
}

export function officeBuilding(rect, face, rng, scale = 1) {
  const horiz = face === 'N' || face === 'S';
  const frontage = horiz ? rect.x1 - rect.x0 : rect.z1 - rect.z0;
  const depthAvail = horiz ? rect.z1 - rect.z0 : rect.x1 - rect.x0;
  const setback = 1.2;
  const width = frontage - 1.2;
  const depth = Math.max(6, depthAvail - setback - 1.5);
  const f = frontInfo(rect, face, setback);
  return {
    type: 'office', setback,
    cx: f.x - f.nx * (depth / 2), cz: f.z - f.nz * (depth / 2),
    w: horiz ? width : depth, d: horiz ? depth : width,
    h: Math.round(rng.float(14, 44) * scale), color: rng.pick(OFFICE_COLORS), crown: rng.chance(0.4),
    face, door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz }, roof: '#7d838a',
  };
}

export function civicBuilding(rect, face, rng) {
  const f = frontInfo(rect, face, 9);
  const horiz = face === 'N' || face === 'S';
  return {
    type: 'civic', setback: 9, face,
    cx: f.x - f.nx * 6, cz: f.z - f.nz * 6,
    w: horiz ? (rect.x1 - rect.x0) * 0.6 : 12, d: horiz ? 12 : (rect.z1 - rect.z0) * 0.6, h: 11,
    color: rng.pick(['#e9dcc3', '#efe3cc']), roof: '#5f6f7a',
    door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz }, rect,
  };
}

function carparkLayout(rect, face) {
  const f = frontInfo(rect, face, 1.5);
  const bays = [];
  const horiz = face === 'N' || face === 'S';
  const w = rect.x1 - rect.x0;
  const d = rect.z1 - rect.z0;
  const along = horiz ? w : d;
  const across = horiz ? d : w;
  const rows = Math.max(1, Math.floor((across - 6) / 7));
  const per = Math.max(1, Math.floor((along - 2) / 3));
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < per; k++) {
      const u = -along / 2 + 1.5 + k * 3 + 1.5;
      const v = -across / 2 + 4 + r * 7 + 2.5;
      bays.push(horiz ? { x: (rect.x0 + rect.x1) / 2 + u, z: (rect.z0 + rect.z1) / 2 + v, rot: 0 } : { x: (rect.x0 + rect.x1) / 2 + v, z: (rect.z0 + rect.z1) / 2 + u, rot: Math.PI / 2 });
    }
  }
  return { type: 'carpark', setback: 1.5, face, door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz }, bays, cx: (rect.x0 + rect.x1) / 2, cz: (rect.z0 + rect.z1) / 2 };
}

function hubSpots(b) {
  // Standing spots under the shelter, just behind the entrance.
  const spots = [];
  const tx = b.door.nz !== 0 ? 1 : 0;
  const tz = b.door.nx !== 0 ? 1 : 0;
  for (let k = -2; k <= 2; k++) {
    spots.push({ x: b.door.x - b.door.nx * 2.2 + tx * k * 1.6, z: b.door.z - b.door.nz * 2.2 + tz * k * 1.6 });
  }
  return spots;
}

export function schoolBuilding(rect, face, rng) {
  const f = frontInfo(rect, face, 4);
  const horiz = face === 'N' || face === 'S';
  const w = rect.x1 - rect.x0;
  const d = rect.z1 - rect.z0;
  // main hall along the front, field behind
  const mainW = horiz ? w * 0.72 : 11;
  const mainD = horiz ? 11 : d * 0.72;
  const cx = f.x - f.nx * 5.5;
  const cz = f.z - f.nz * 5.5;
  return {
    type: 'school', setback: 4, face, cx, cz, w: mainW, d: mainD, h: 7.5,
    color: rng.pick(['#e8c39e', '#d9a87e', '#efd9b4']), roof: '#7a4a3a',
    field: schoolField(rect, face),
    door: { x: f.x, z: f.z, nx: f.nx, nz: f.nz },
    rect,
  };
}

function schoolField(rect, face) {
  // Sports field occupies the part of the plot behind the 15-unit-deep building zone.
  const r = { ...rect };
  const front = 16;
  if (face === 'N') r.z0 = rect.z0 + front;
  if (face === 'S') r.z1 = rect.z1 - front;
  if (face === 'W') r.x0 = rect.x0 + front;
  if (face === 'E') r.x1 = rect.x1 - front;
  const m = 1.2;
  return { x0: r.x0 + m, x1: r.x1 - m, z0: r.z0 + m, z1: r.z1 - m };
}

function buildPark(g, b, plot, inner, rng, addAttach, props) {
  const cx = (inner.x0 + inner.x1) / 2 + rng.float(-3, 3);
  const cz = (inner.z0 + inner.z1) / 2 + rng.float(-2, 2);
  const plaza = addNode(g, `${plot.id}_plaza`, cx, cz, 'plaza', { plot: plot.id });
  plot.entrance = plaza.id;
  plot.door = plaza.id;
  plot.plaza = { x: cx, z: cz };
  const gates = [
    { side: 'N', x: cx + rng.float(-6, 6), z: inner.z0 },
    { side: 'S', x: cx + rng.float(-6, 6), z: inner.z1 },
    { side: 'W', x: inner.x0, z: cz + rng.float(-5, 5) },
    { side: 'E', x: inner.x1, z: cz + rng.float(-5, 5) },
  ];
  // keep 3 or 4 gates
  const drop = rng.chance(0.4) ? rng.int(0, 3) : -1;
  plot.gates = [];
  gates.forEach((gt, k) => {
    if (k === drop) return;
    const gn = addNode(g, `${plot.id}_gate${gt.side}`, gt.x, gt.z, 'gate');
    const sp = sidewalkPoint(b, gt.side, gt.x, gt.z);
    const sn = addNode(g, `${plot.id}_gs${gt.side}`, sp.x, sp.z, 'sidewalk');
    addAttach(b, gt.side, sp.t, sn.id);
    addEdge(g, `e_${plot.id}_${gt.side}`, sn.id, gn.id, 'door', { closable: false, label: `${plot.name} gate` });
    addEdge(g, `pp_${plot.id}_${gt.side}`, gn.id, plaza.id, 'parkpath', { closable: true, label: `Park path (${gt.side} gate)` });
    plot.gates.push({ side: gt.side, x: gt.x, z: gt.z });
  });
  // idle spots around the plaza
  plot.spots = [];
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + rng.float(-0.15, 0.15);
    const r = rng.float(4.2, 7.5);
    plot.spots.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
  }
  plot.pond = { x: inner.x0 + (inner.x1 - inner.x0) * rng.pick([0.25, 0.75]), z: inner.z0 + (inner.z1 - inner.z0) * rng.pick([0.28, 0.72]), r: rng.float(3, 4.5) };
  plot.playground = { x: inner.x0 + (inner.x1 - inner.x0) * (plot.pond.x < cx ? 0.76 : 0.24), z: inner.z0 + (inner.z1 - inner.z0) * (plot.pond.z < cz ? 0.75 : 0.25) };
  plot.feature = rng.pick(['fountain', 'bandstand']);
  // trees scattered, avoiding paths/plaza/pond
  for (let k = 0; k < 40; k++) {
    const x = rng.float(inner.x0 + 1.5, inner.x1 - 1.5);
    const z = rng.float(inner.z0 + 1.5, inner.z1 - 1.5);
    if (Math.hypot(x - cx, z - cz) < 9.5) continue;
    if (Math.hypot(x - plot.pond.x, z - plot.pond.z) < plot.pond.r + 2) continue;
    if (Math.hypot(x - plot.playground.x, z - plot.playground.z) < 4) continue;
    if (plot.gates.some((gt) => distToSeg(x, z, gt.x, gt.z, cx, cz) < 2.2)) continue;
    props.push({ type: 'tree', x, z, scale: rng.float(0.8, 1.35), variant: rng.int(0, 2) });
  }
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    props.push({ type: 'bench', x: cx + Math.cos(a) * 8.4, z: cz + Math.sin(a) * 8.4, rot: -a + Math.PI / 2 });
  }
}

function backyardPoint(p, r) {
  const rect = p.rect;
  const m = 1.4;
  const x = r.float(rect.x0 + m, rect.x1 - m);
  const z = r.float(rect.z0 + m, rect.z1 - m);
  const back = 1.8;
  switch (p.face) {
    case 'N': return { x, z: rect.z1 - back };
    case 'S': return { x, z: rect.z0 + back };
    case 'W': return { x: rect.x1 - back, z };
    default: return { x: rect.x0 + back, z };
  }
}

export function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

// --- Validation -------------------------------------------------------------------

export function rectsOverlap(a, b, eps = 0.01) {
  return a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.z0 < b.z1 - eps && b.z0 < a.z1 - eps;
}

/** Returns a list of human-readable issues. Empty list = valid world. */
export function validateWorld(world) {
  const issues = [];
  const { plots, graph: g } = world;
  for (let a = 0; a < plots.length; a++) {
    const pa = plots[a];
    if (pa.rect.x1 - pa.rect.x0 < 4 || pa.rect.z1 - pa.rect.z0 < 4) issues.push(`Plot ${pa.id} is too small`);
    for (let b = a + 1; b < plots.length; b++) {
      if (rectsOverlap(pa.rect, plots[b].rect)) issues.push(`Plots ${pa.id} and ${plots[b].id} overlap`);
    }
  }
  // lanes must not cut through plots
  for (const lane of world.lanes) {
    const blk = world.blocks.find((b) => b.id === lane.blockId);
    const r = lane.axis === 'NS'
      ? { x0: lane.at - LANE_HALF + 0.05, x1: lane.at + LANE_HALF - 0.05, z0: blk.z0, z1: blk.z1 }
      : { x0: blk.x0, x1: blk.x1, z0: lane.at - LANE_HALF + 0.05, z1: lane.at + LANE_HALF - 0.05 };
    for (const p of plots) if (p.blockId === blk.id && rectsOverlap(r, p.rect)) issues.push(`Footpath crosses plot ${p.id}`);
  }
  const counts = {};
  for (const p of plots) counts[p.kind] = (counts[p.kind] ?? 0) + 1;
  const city = world.profile === 'city';
  const required = city ? ['office', 'shop', 'hub', 'civic', 'carpark'] : ['house', 'shop', 'school', 'park', 'hub'];
  for (const k of required) if (!counts[k]) issues.push(`Missing building type: ${k}`);
  const shopTypes = new Set(plots.filter((p) => p.kind === 'shop').map((p) => p.shopType));
  for (const t of REQUIRED_SHOPS) if (!shopTypes.has(t)) issues.push(`Missing required shop: ${t}`);
  if (!city) {
    if (!counts.vacant) issues.push('No vacant plot available for a new shop');
    if ((counts.house ?? 0) < 14) issues.push('Not enough housing');
    if ((counts.house ?? 0) > 40) issues.push('Too much housing for population');
  } else if ((counts.office ?? 0) < 6) issues.push('Not enough workplaces in the city');

  // Every entrance must exist and be connected to the main network.
  const start = g.nodeOrder[0];
  const comp = component(g, start);
  if (comp.size !== g.nodeOrder.length) issues.push('Pedestrian network is disconnected');
  for (const p of plots) {
    const ent = p.entrance ?? p.door;
    if (!ent || !g.nodes[ent]) issues.push(`Plot ${p.id} has no entrance`);
    else if (!comp.has(ent)) issues.push(`Entrance of ${p.id} is inaccessible`);
    if (ent && g.nodes[ent] && p.kind !== 'park') {
      const n = g.nodes[ent];
      const pad = 0.05;
      if (n.x < p.rect.x0 - pad || n.x > p.rect.x1 + pad || n.z < p.rect.z0 - pad || n.z > p.rect.z1 + pad) issues.push(`Entrance of ${p.id} lies outside its plot`);
    }
  }
  // Nodes must not be inside the carriageway (positions valid for walking).
  for (const id of g.nodeOrder) {
    const n = g.nodes[id];
    const inBlock = world.blocks.some((b) => n.x >= b.x0 - 0.01 && n.x <= b.x1 + 0.01 && n.z >= b.z0 - 0.01 && n.z <= b.z1 + 0.01);
    if (!inBlock) issues.push(`Node ${id} is in the road`);
  }
  return issues;
}
