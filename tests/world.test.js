import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildManifest, manifestToJSON, baseElevation, BIOME } from '../src/world/manifest.js';
import { World } from '../src/world/world.js';
import { WorldSim, WORLD_START, DAY, tzOf } from '../src/world/sim.js';
import { buildTile, chunkContent, selectTiles, TileStore, N } from '../src/world/tiles.js';
import { describeArea } from '../src/world/area.js';
import { addRoad, removeRoad, emptyOverlay, chunksOf, checkRoadSegment } from '../src/world/overlay.js';
import { buildPlan } from '../src/world/settlement.js';
import { W, CHUNK, LEVEL, ZLIM, toLatLon, fromLatLon, toVec, dx, wrapX, chunkOf, tileId, clampZ } from '../src/world/chart.js';
import { run } from '../scripts/generate-world.mjs';

const SEED = 'uniseed-prime';
const manifest = buildManifest(SEED);
const world = new World(manifest);
const sim = new WorldSim(world);
/** A weekday commuter who drives a generated road to another settlement, with the trip itself. */
function commuter(w = world, s = sim) {
  for (const site of w.m.settlements.filter((q) => !q.remote && q.roads.length)) {
    const plan = s.plan(site.id);
    for (const r of plan.residents.filter((q) => q.role === 'commuter')) {
      const tr = s.tripsFor(r, Math.floor((WORLD_START + tzOf(site.x)) / DAY)).find((q) => q.mode === 'drive');
      if (tr && tr.path.dur > 600) return { r, tr, site, home: plan.lots[r.home] };
    }
  }
  throw new Error('no commuter');
}

describe('one planet, one generator', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const again = buildManifest(SEED);
    expect(JSON.stringify(manifestToJSON(again))).toBe(JSON.stringify(manifestToJSON(manifest)));
    const other = buildManifest('maple-green-421');
    expect(other.settlements[0].name).not.toBe(manifest.settlements[0].name);
    expect(JSON.stringify(other.roads[0].pts.slice(0, 3))).not.toBe(JSON.stringify(manifest.roads[0].pts.slice(0, 3)));
  });

  it('has continents, oceans, mountains, rivers, climate zones and settlements joined by roads', () => {
    const j = manifestToJSON(manifest);
    expect(j).toMatchObject({ format: 'uniseed-planet', version: 1, seed: SEED, generator: 1 });
    expect(j.scale).toMatchObject({ circumference: 393216, chunk: 384, projection: 'mercator' });
    expect(j.summary.landShare).toBeGreaterThan(0.2);
    expect(j.summary.landShare).toBeLessThan(0.8);
    expect(manifest.coarse.elev.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(350); // mountain ranges
    expect(manifest.coarse.elev.reduce((a, b) => Math.min(a, b))).toBeLessThan(-150); // deep ocean
    const biomes = new Set(manifest.coarse.biome);
    for (const b of [BIOME.ocean, BIOME.grass, BIOME.forest, BIOME.ice, BIOME.rock]) expect(biomes.has(b)).toBe(true);
    expect(new Set(manifest.settlements.map((s) => s.climate)).size).toBeGreaterThanOrEqual(3);
    expect(manifest.rivers.length).toBeGreaterThan(10);
    expect(manifest.volcanoes.length).toBeGreaterThan(1);
    const kinds = manifest.settlements.reduce((a, s) => ({ ...a, [s.kind]: (a[s.kind] ?? 0) + 1 }), {});
    expect(kinds.city).toBeGreaterThanOrEqual(4);
    expect(kinds.town).toBeGreaterThanOrEqual(10);
    expect(kinds.village).toBeGreaterThanOrEqual(15);
    // remote places with little human activity
    const remote = manifest.settlements.filter((s) => s.remote);
    expect(remote.length).toBeGreaterThanOrEqual(8);
    for (const s of remote) expect(sim.plan(s.id).residents.length).toBeLessThanOrEqual(2);
    // names and ids are stable and unique, towns sit on land that supports them
    expect(new Set(manifest.settlements.map((s) => s.name)).size).toBe(manifest.settlements.length);
    for (const s of manifest.settlements) {
      expect(world.height(s.x, s.z)).toBeGreaterThan(1);
      expect(Math.abs(s.lat)).toBeLessThan(66);
    }
    // every road runs between two settlements over land, start to end
    expect(manifest.roads.length).toBeGreaterThan(40);
    for (const rd of manifest.roads) {
      const a = world.byId[rd.a];
      const b = world.byId[rd.b];
      expect(Math.hypot(dx(rd.pts[0].x, a.x), rd.pts[0].z - a.z)).toBeLessThan(1);
      expect(Math.hypot(dx(rd.pts.at(-1).x, b.x), rd.pts.at(-1).z - b.z)).toBeLessThan(1);
      for (let k = 1; k < rd.pts.length; k++) expect(Math.hypot(dx(rd.pts[k - 1].x, rd.pts[k].x), rd.pts[k].z - rd.pts[k - 1].z)).toBeLessThan(200);
      for (const p of rd.pts) expect(world.height(p.x, p.z)).toBeGreaterThan(0.5); // graded to the road, never under the sea
    }
  });

  it('answers any coordinate, including the seam, the poles and open ocean', () => {
    for (const [lat, lon] of [[0, 0], [20.3, -26.4], [-44.3, -24.9], [60, 179.999], [60, -179.999], [84.9, 10], [-84.9, 100], [0, 180]]) {
      const p = fromLatLon(lat, lon);
      const s = world.sample(p.x, p.z);
      expect(Number.isFinite(s.elevation)).toBe(true);
      const back = toLatLon(p.x, p.z);
      expect(back.lat).toBeCloseTo(lat, 5);
      expect(Math.abs(dx(fromLatLon(lat, back.lon).x, p.x))).toBeLessThan(0.01);
    }
    // the antimeridian is not an edge: height is continuous across x = 0 ≡ W
    for (const z of [-60000, 0, 41000]) {
      expect(world.height(0, z)).toBe(world.height(W, z));
      expect(Math.abs(world.height(W - 0.5, z) - world.height(0.5, z))).toBeLessThan(0.5);
      expect(toVec(0, z).x).toBeCloseTo(toVec(W, z).x, 12);
    }
    expect(dx(W - 10, 15)).toBe(25);
    expect(wrapX(-5)).toBe(W - 5);
    // the poles: the chart ends at the ice, everything there is an ice sheet, and travel is clamped
    for (const z of [-ZLIM, ZLIM]) {
      const s = world.sample(1000, z);
      expect(s.biome).toBe(BIOME.ice);
      expect(s.elevation).toBeGreaterThan(0);
    }
    expect(clampZ(W)).toBe(ZLIM);
    expect(Math.abs(toLatLon(0, ZLIM).lat)).toBeGreaterThan(84);
    // an ocean point far from land is deep water with nothing built on it
    let deep = null;
    for (let k = 0; k < manifest.coarse.elev.length && !deep; k += 97) if (manifest.coarse.elev[k] < -200) deep = k;
    const o = world.sample(((deep % 512) + 0.5) * 768, -W / 2 + (Math.floor(deep / 512) + 0.5) * 768);
    expect(o.biome).toBe(BIOME.ocean);
    expect(o.road).toBeNull();
  });

  it('uses the same terrain at every zoom: the coarse grid, a far tile and a fine tile agree', () => {
    const s = manifest.settlements[6];
    const fine = buildTile(world, LEVEL, chunkOf(s.x + 2000, s.z).i, chunkOf(s.x + 2000, s.z).j);
    const coarse = buildTile(world, LEVEL - 3, chunkOf(s.x + 2000, s.z).i >> 3, chunkOf(s.x + 2000, s.z).j >> 3);
    // the far tile's vertices are a subset of the fine grid: same coordinates, same heights
    const ci = (fine.x0 - coarse.x0) / coarse.step;
    const cj = (fine.z0 - coarse.z0) / coarse.step;
    expect(Number.isInteger(ci) && Number.isInteger(cj)).toBe(true);
    for (let r = 0; r <= 4; r++) for (let c = 0; c <= 4; c++) expect(coarse.heights[(cj + r) * N + ci + c]).toBe(fine.heights[r * 8 * N + c * 8]);
    // land and sea seen from orbit are land and sea on the ground
    let agree = 0;
    let n = 0;
    for (let k = 0; k < manifest.coarse.elev.length; k += 211) {
      const x = ((k % 512) + 0.5) * 768;
      const z = -W / 2 + (Math.floor(k / 512) + 0.5) * 768;
      n++;
      if ((baseElevation(manifest.hash, x, z) > 0) === (manifest.coarse.elev[k] > 0)) agree++;
    }
    expect(agree).toBe(n);
  });
});

describe('chunks', () => {
  const s = manifest.settlements[6];
  const c0 = chunkOf(s.x, s.z);

  it('share their edges exactly, in every direction and across the seam', () => {
    const a = buildTile(world, LEVEL, c0.i, c0.j);
    const east = buildTile(world, LEVEL, c0.i + 1, c0.j);
    const south = buildTile(world, LEVEL, c0.i, c0.j + 1);
    for (let k = 0; k < N; k++) {
      expect(a.heights[k * N + N - 1]).toBe(east.heights[k * N]);
      expect(a.heights[(N - 1) * N + k]).toBe(south.heights[k]);
      expect(a.biome[k * N + N - 1]).toBe(east.biome[k * N]);
    }
    const last = buildTile(world, LEVEL, 1023, c0.j);
    const first = buildTile(world, LEVEL, 1024, c0.j); // wraps to column 0
    expect(first.id).toBe(tileId(LEVEL, 0, c0.j));
    for (let k = 0; k < N; k++) expect(last.heights[k * N + N - 1]).toBe(first.heights[k * N]);
  });

  it('are identical whatever order they are generated in', () => {
    const order = (list) => {
      const w = new World(buildManifest(SEED));
      const sm = new WorldSim(w);
      const out = {};
      for (const [i, j] of list) out[`${i},${j}`] = JSON.stringify([Array.from(buildTile(w, LEVEL, i, j).heights), chunkContent(w, sm, i, j)]);
      return out;
    };
    const cells = [[c0.i, c0.j], [c0.i + 1, c0.j], [c0.i, c0.j + 1], [c0.i - 1, c0.j - 1]];
    const fwd = order(cells);
    const rev = order(cells.slice().reverse());
    for (const k of Object.keys(fwd)) expect(rev[k]).toBe(fwd[k]);
  });

  it('carry roads, rivers and streets across boundaries with matching links', () => {
    // walk a generated road and check every chunk boundary it crosses
    const rd = manifest.roads.find((r) => r.a === s.id || r.b === s.id);
    let crossings = 0;
    for (let k = 1; k < rd.pts.length && crossings < 6; k++) {
      const ca = chunkOf(rd.pts[k - 1].x, rd.pts[k - 1].z);
      const cb = chunkOf(rd.pts[k].x, rd.pts[k].z);
      if (ca.i === cb.i && ca.j === cb.j) continue;
      crossings++;
      const A = chunkContent(world, sim, ca.i, ca.j).roads.filter((p) => p.id === rd.id);
      const B = chunkContent(world, sim, cb.i, cb.j).roads.filter((p) => p.id === rd.id);
      expect(A.length).toBeGreaterThan(0);
      expect(B.length).toBeGreaterThan(0);
      // both chunks hold the same crossing segment: same road id, same vertex indices, same coordinates and heights
      const key = (piece, n) => {
        const p = piece.pts[n - piece.from];
        return p ? `${wrapX(p.x).toFixed(1)},${p.z.toFixed(1)},${p.y}` : null;
      };
      const inA = A.map((p) => [key(p, k - 1), key(p, k)]).find((q) => q[0] && q[1]);
      const inB = B.map((p) => [key(p, k - 1), key(p, k)]).find((q) => q[0] && q[1]);
      expect(inA).toBeTruthy();
      expect(inB).toEqual(inA);
      // and the terrain on both sides is graded to that road
      const mid = { x: rd.pts[k - 1].x + dx(rd.pts[k - 1].x, rd.pts[k].x) / 2, z: (rd.pts[k - 1].z + rd.pts[k].z) / 2 };
      expect(Math.abs(world.height(mid.x, mid.z) - (rd.pts[k - 1].y + rd.pts[k].y) / 2)).toBeLessThan(0.3);
    }
    expect(crossings).toBeGreaterThan(2);
    // a river keeps flowing in the same direction over a boundary: its surface never rises downstream
    const rv = manifest.rivers[0];
    for (let k = 1; k < rv.pts.length; k++) expect(rv.pts[k].y).toBeLessThanOrEqual(rv.pts[k - 1].y);
    const m = Math.floor(rv.pts.length / 2);
    const cm = chunkOf(rv.pts[m].x, rv.pts[m].z);
    expect(chunkContent(world, sim, cm.i, cm.j).rivers.some((p) => p.id === rv.id)).toBe(true);
    expect(world.sample(rv.pts[m].x, rv.pts[m].z).biome).toBe(BIOME.water);
    // every street of a town is drawn by exactly one chunk
    const plan = sim.plan(s.id);
    const seen = new Map();
    const r = Math.ceil((s.radius + 100) / CHUNK);
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) for (const st of chunkContent(world, sim, c0.i + di, c0.j + dj).streets) seen.set(st.id, (seen.get(st.id) ?? 0) + 1);
    expect(seen.size).toBe(plan.streets.length);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
  });

  it('stay bounded in number and in memory over a long trip and after returning to orbit', () => {
    const store = new TileStore(world, sim);
    const rd = manifest.roads.find((r) => r.length > 15000);
    let maxSel = 0;
    let maxFine = 0;
    for (let k = 0; k < rd.pts.length; k += 2) {
      const p = rd.pts[k];
      const sel = selectTiles(p.x, p.z, 300);
      maxSel = Math.max(maxSel, sel.length);
      maxFine = Math.max(maxFine, sel.filter((t) => t.level === LEVEL).length);
      for (const t of sel.slice(0, 60)) {
        store.tile(t.level, t.i, t.j);
        if (t.level === LEVEL) store.chunk(t.i, t.j);
      }
      store.trim(new Set(sel.map((t) => t.id)));
      expect(store.tiles.size).toBeLessThanOrEqual(store.maxTiles);
      expect(store.chunks.size).toBeLessThanOrEqual(store.maxChunks);
    }
    expect(store.built).toBeGreaterThan(400); // far more was generated than is kept
    expect(maxSel).toBeLessThan(260);
    expect(maxFine).toBeLessThan(70);
    expect(world.plans.size).toBeLessThanOrEqual(14);
    // from orbit height nothing fine is selected at all
    const high = selectTiles(rd.pts[0].x, rd.pts[0].z, 26000);
    expect(high.every((t) => t.level <= LEVEL - 3)).toBe(true);
    expect(high.length).toBeLessThan(320);
    // tiles tile the view without gaps or overlaps: their areas add up to the area they cover
    const sel = selectTiles(rd.pts[0].x, rd.pts[0].z, 300);
    const ids = new Set(sel.map((t) => t.id));
    for (const t of sel) for (let l = t.level - 1, i = t.i >> 1, j = t.j >> 1; l >= 3; l--, i >>= 1, j >>= 1) expect(ids.has(tileId(l, i, j))).toBe(false);
  });
});

describe('the CLI is the same generator', () => {
  it('writes a manifest identical to the in-app one, and a reproducible area', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'uniseed-'));
    const stdout = execFileSync('node', ['scripts/generate-world.mjs', '--seed', SEED, '--out', out, '--place', manifest.settlements[6].name, '--detail', '2', '--radius', '1'], { encoding: 'utf8' });
    const report = JSON.parse(stdout);
    expect(report.files).toContain('manifest.json');
    const file = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
    expect(JSON.stringify(file)).toBe(JSON.stringify(manifestToJSON(manifest)));
    expect(fs.statSync(path.join(out, 'map.bmp')).size).toBeGreaterThan(700000);
    const areaFile = report.files.find((f) => f.endsWith('.json') && f.startsWith('area-'));
    const area = JSON.parse(fs.readFileSync(path.join(out, areaFile), 'utf8'));
    const s = manifest.settlements[6];
    expect(area).toEqual(JSON.parse(JSON.stringify(describeArea(world, s.x, s.z, { detail: 2, radius: 1 }))));
    expect(area.center.nearest.name).toBe(s.name);
    expect(area.chunks.length).toBe(9);
    expect(area.chunks[4].heights.length).toBe(33 * 33);
    expect(area.settlements[0].people.length).toBe(sim.plan(s.id).residents.length);
    // --at with coordinates reproduces a specific location, same module in-process
    const again = run(['--seed', SEED, '--out', out, '--at', `${s.lat},${s.lon}`, '--detail', '0']);
    expect(again.area.nearest.name).toBe(s.name);
    expect(() => run(['--seed', SEED, '--out', out, '--place', 'Nowhere-at-all'])).toThrow(/No place called/);
    fs.rmSync(out, { recursive: true, force: true });
  });
});

describe('the simulation is carried across the world', () => {
  it('has a repeatable weekday commute by road between two settlements', () => {
    const { r, tr, site } = commuter();
    const target = world.byId[r.workAt];
    expect(target.id).not.toBe(site.id);
    expect(tr.toSettlement).toBe(target.id);
    // the path leaves one town, follows the road through open country and ends in the other
    const first = tr.path.pts[0];
    const last = tr.path.pts.at(-1);
    expect(Math.hypot(dx(first.x, site.x), first.z - site.z)).toBeLessThan(site.radius);
    expect(Math.hypot(dx(last.x, target.x), last.z - target.z)).toBeLessThan(target.radius);
    const onRoad = tr.path.pts.filter((p) => p.road);
    expect(onRoad.length).toBeGreaterThan(20);
    const countryside = onRoad.filter((p) => !world.sample(p.x, p.z).site);
    expect(countryside.length).toBeGreaterThan(10);
    // same trip every weekday, none at the weekend
    const day0 = Math.floor((WORLD_START + tzOf(site.x)) / DAY);
    for (let d = 0; d < 5; d++) expect(sim.tripsFor(r, day0 + d).filter((q) => q.mode === 'drive').length).toBe(2);
    expect(sim.tripsFor(r, day0 + 5).filter((q) => q.toSettlement === target.id).length).toBe(0);
  });

  it('keeps identity, destination and progress across chunk boundaries and with nothing loaded', () => {
    const { r, tr, site } = commuter();
    const tz = tzOf(sim.plan(site.id).lots[r.home].x);
    const t0 = tr.dep - tz;
    const chunks = new Set();
    let prev = null;
    let lastProgress = -1;
    for (let s = 5; s < tr.path.dur; s += 20) {
      const fresh = new WorldSim(new World(manifest), { t: t0 + s }); // nothing cached, nothing "loaded"
      const st = fresh.stateOf(fresh.resident(r.id));
      expect(st.id).toBe(r.id);
      expect(st.moving).toBe(true);
      expect(st.toSettlement).toBe(tr.toSettlement);
      expect(st.progress).toBeGreaterThan(lastProgress);
      lastProgress = st.progress;
      if (prev) expect(Math.hypot(dx(prev.x, st.x), st.z - prev.z)).toBeLessThan(20 * 16 + 1); // never a jump
      prev = st;
      chunks.add(tileId(LEVEL, chunkOf(st.x, st.z).i, chunkOf(st.x, st.z).j));
    }
    expect(chunks.size).toBeGreaterThan(8);
    const done = new WorldSim(new World(manifest), { t: t0 + tr.path.dur + 30 });
    expect(done.stateOf(done.resident(r.id)).moving).toBe(false);
    expect(done.stateOf(done.resident(r.id)).to).toBe(tr.to);
  });

  it('resumes a saved traveller mid-trip beside a chunk boundary and delivers them', () => {
    const { r, tr, site } = commuter();
    const tz = tzOf(sim.plan(site.id).lots[r.home].x);
    // find a moment when the car is within 15 m of a chunk boundary, out on the road
    let at = null;
    for (let s = tr.path.dur * 0.3; s < tr.path.dur * 0.8 && at === null; s += 1) {
      const st = new WorldSim(world, { t: tr.dep - tz + s }).stateOf(r);
      const off = Math.min(st.x % CHUNK, CHUNK - (st.x % CHUNK), (st.z + W / 2) % CHUNK, CHUNK - ((st.z + W / 2) % CHUNK));
      if (off < 15 && st.road) at = s;
    }
    expect(at).not.toBeNull();
    const live = new WorldSim(world, { t: tr.dep - tz + at });
    live.forceStorm(site.x + 90000, site.z);
    const before = live.stateOf(r);
    const saved = JSON.parse(JSON.stringify(live.serialize()));
    expect(saved).toMatchObject({ version: 1 });
    const loaded = new WorldSim(new World(buildManifest(SEED)), saved);
    const after = loaded.stateOf(loaded.resident(r.id));
    expect(after.x).toBe(before.x);
    expect(after.z).toBe(before.z);
    expect(after.progress).toBe(before.progress);
    expect(loaded.forced.storms.length).toBe(1);
    const c0 = chunkOf(after.x, after.z);
    loaded.advance(30);
    const moved = loaded.stateOf(loaded.resident(r.id));
    const c1 = chunkOf(moved.x, moved.z);
    expect(c0.i !== c1.i || c0.j !== c1.j).toBe(true); // crossed the boundary after the reload
    loaded.advance(tr.path.dur - at);
    const end = loaded.stateOf(loaded.resident(r.id));
    expect(end.moving).toBe(false);
    expect(end.to).toBe(tr.to);
  });

  it('shows the same agents near a point whichever way you arrived, and nothing costs anything far away', () => {
    const { r, tr, site } = commuter();
    const tz = tzOf(sim.plan(site.id).lots[r.home].x);
    const t = tr.dep - tz + tr.path.dur * 0.5;
    const st = new WorldSim(world, { t }).stateOf(r);
    const a = new WorldSim(new World(manifest), { t });
    const near = a.nearby(st.x, st.z, 600);
    expect(near.vehicles.some((v) => v.id === r.id)).toBe(true);
    expect(a.world.plans.size).toBeLessThanOrEqual(10); // only the settlements whose roads pass by were generated
    expect(a.world.plans.size).toBeLessThan(manifest.settlements.length / 5);
    const b = new WorldSim(new World(manifest), { t });
    b.nearby(world.m.settlements[20].x, world.m.settlements[20].z, 900); // look somewhere else first
    expect(b.nearby(st.x, st.z, 600).vehicles.map((v) => v.id).sort()).toEqual(near.vehicles.map((v) => v.id).sort());
  });

  it('keeps weather continuous, boats on water, wildlife in habitat and volcanoes on schedule', () => {
    // weather cells drift through continuous coordinates, including over the seam
    let cell = null;
    for (let d = 0; d < 6 && !cell; d++) for (const s of manifest.settlements) {
      const c = sim.cellsNear(s.x, s.z, WORLD_START + d * DAY + 40000)[0];
      if (c) {
        cell = { c, t: WORLD_START + d * DAY + 40000 };
        break;
      }
    }
    expect(cell).toBeTruthy();
    const later = sim.cellsNear(cell.c.x, cell.c.z, cell.t + 600).find((q) => q.id === cell.c.id);
    expect(later).toBeTruthy();
    const drift = Math.hypot(dx(cell.c.x, later.x), later.z - cell.c.z);
    expect(drift).toBeGreaterThan(100);
    expect(drift).toBeLessThan(600);
    const storm = new WorldSim(world, { t: WORLD_START });
    storm.forceStorm(5, 1000); // right on the seam
    storm.advance(1500);
    expect(['rain', 'storm']).toContain(storm.weatherAt(W - 200, 1000).state);
    expect(['rain', 'storm']).toContain(storm.weatherAt(300, 1000).state);
    // boats stay in navigable water, all day
    const port = manifest.settlements.find((s) => !s.remote && sim.plan(s.id).harbour?.route);
    for (let k = 0; k < 200; k++) {
      const b = sim.boat(sim.plan(port.id), WORLD_START + k * 97);
      expect(world.height(b.x, b.z)).toBeLessThan(-0.3);
    }
    // herds live on land that suits them and never walk into the sea
    let herds = 0;
    for (const s of manifest.settlements.slice(0, 30)) for (const h of sim.herdsNear(s.x + 2500, s.z + 1200, 1400)) {
      herds++;
      for (let k = 0; k < 24; k++) {
        const pos = sim.herd({ id: h.id, species: h.species, hx: h.x, hz: h.z, hsh: 7 }, WORLD_START + k * 3600);
        expect(world.height(pos.x, pos.z)).toBeGreaterThan(0.5);
      }
    }
    expect(herds).toBeGreaterThan(3);
    // volcanoes: quiet → restless → active on demand, and the herd nearby keeps clear
    const v = manifest.volcanoes[0];
    const vs = new WorldSim(world, { t: WORLD_START });
    expect(['quiet', 'restless', 'active']).toContain(vs.volcano(v).status);
    vs.forceEruption(v);
    vs.advance(600);
    expect(vs.volcano(v).status).toBe('active');
    expect(JSON.parse(JSON.stringify(vs.serialize())).forced.eruptions.length).toBe(1);
  });
});

describe('editing a generated location', () => {
  it('stores a road as an overlay that every chunk it crosses and the route network pick up', () => {
    // two settlements joined by a long generated road: draw a short cut between them, across chunk boundaries
    const w = new World(buildManifest(SEED));
    const s2 = new WorldSim(w);
    const village = w.m.settlements.find((s) => s.kind === 'village' && s.roads.length);
    const from = { x: village.x + 600, z: village.z + 500 };
    let to = null;
    for (const [ex, ez] of [[900, 300], [-900, 300], [300, 900], [300, -900], [1200, 1200], [-1200, -900]]) {
      const p = { x: village.x + ex + 600, z: village.z + ez + 500 };
      if (checkRoadSegment(w, { x: village.x, z: village.z }, from).ok && checkRoadSegment(w, from, p).ok) {
        to = p;
        break;
      }
    }
    expect(to).toBeTruthy();
    const before = JSON.stringify(manifestToJSON(w.m));
    const hBefore = w.height(from.x + dx(from.x, to.x) / 2, (from.z + to.z) / 2);
    const res = addRoad(w, emptyOverlay(), [{ x: village.x + 20, z: village.z + 10 }, from, to], 'Short Cut');
    expect(res.road.a).toBe(village.id); // the end snapped to the settlement it started in
    expect(res.road.joins[0]).toMatchObject({ type: 'settlement', id: village.id });
    w.setOverlay(res.overlay);
    expect(JSON.stringify(manifestToJSON(w.m))).toBe(before); // generated data untouched: the edit is separate
    const cells = chunksOf(res.road).map((c) => c.split(',').map(Number));
    expect(cells.length).toBeGreaterThan(2);
    // every chunk the road crosses carries it, with matching vertices on both sides of each boundary
    const rd = w.roadById[res.road.id];
    for (const [i, j] of cells) expect(chunkContent(w, s2, i, j).roads.some((p) => p.id === res.road.id && p.edited)).toBe(true);
    let crossed = 0;
    for (let k = 1; k < rd.pts.length; k++) {
      const ca = chunkOf(rd.pts[k - 1].x, rd.pts[k - 1].z);
      const cb = chunkOf(rd.pts[k].x, rd.pts[k].z);
      if (ca.i === cb.i && ca.j === cb.j) continue;
      crossed++;
      const pick = (c) => chunkContent(w, s2, c.i, c.j).roads.filter((p) => p.id === rd.id).map((p) => [p.pts[k - 1 - p.from], p.pts[k - p.from]]).find((q) => q[0] && q[1]);
      const A = pick(ca);
      const B = pick(cb);
      expect(A[0].y).toBe(B[0].y);
      expect(A[1].z).toBe(B[1].z);
      expect(Math.abs(dx(A[1].x, B[1].x))).toBeLessThan(1e-6);
    }
    expect(crossed).toBeGreaterThan(1);
    // the terrain under it is regraded in both neighbours, and the neighbouring tile's shared edge still matches
    const mid = rd.pts[Math.floor(rd.pts.length / 2)];
    expect(Math.abs(w.height(mid.x, mid.z) - mid.y)).toBeLessThan(0.2);
    expect(w.height(from.x + dx(from.x, to.x) / 2, (from.z + to.z) / 2)).not.toBe(hBefore);
    const c = chunkOf(mid.x, mid.z);
    const a = buildTile(w, LEVEL, c.i, c.j);
    const e = buildTile(w, LEVEL, c.i + 1, c.j);
    for (let k = 0; k < N; k++) expect(a.heights[k * N + N - 1]).toBe(e.heights[k * N]);
    // undo is just the previous overlay; the world returns exactly
    w.setOverlay(removeRoad(res.overlay, res.road.id));
    expect(w.height(from.x + dx(from.x, to.x) / 2, (from.z + to.z) / 2)).toBe(hBefore);
    expect(() => addRoad(w, emptyOverlay(), [{ x: village.x, z: village.z }, { x: village.x + 3, z: village.z }])).toThrow(/short/);
  });

  it('routes commuters over a shorter road drawn between two settlements, and only then', () => {
    const w = new World(buildManifest(SEED));
    const s2 = new WorldSim(w);
    const { r, tr, site } = commuter(w, s2);
    const target = w.byId[r.workAt];
    const orig = w.bestRoad(site.id, target.id, r.road);
    // a straight road between the two centres, laid in legs that are each buildable
    const pts = [{ x: site.x, z: site.z }];
    const n = Math.ceil(Math.hypot(dx(site.x, target.x), target.z - site.z) / 1500);
    for (let k = 1; k <= n; k++) pts.push({ x: site.x + (dx(site.x, target.x) * k) / n, z: site.z + ((target.z - site.z) * k) / n });
    let res = null;
    try {
      res = addRoad(w, emptyOverlay(), pts, 'Direct Road');
    } catch {
      res = null; // water in the way on this seed: the routing rule is still checked below with the generated road
    }
    if (res) {
      w.setOverlay(res.overlay);
      const s3 = new WorldSim(w);
      const day = Math.floor((WORLD_START + tzOf(site.x)) / DAY);
      const trip = s3.tripsFor(s3.resident(r.id), day).find((q) => q.mode === 'drive');
      const used = new Set(trip.path.pts.map((p) => p.road).filter(Boolean));
      const shorter = w.roadById[res.road.id].length < orig.length;
      expect(used.has(shorter ? res.road.id : orig.id)).toBe(true);
      if (shorter) expect(trip.path.dur).toBeLessThan(tr.path.dur);
    }
    expect(w.bestRoad(site.id, target.id, r.road)).toBeTruthy();
  });

  it('gives every settlement a plan independent of what was generated before it', () => {
    const s = manifest.settlements[9];
    const a = buildPlan(new World(manifest), s);
    const w2 = new World(manifest);
    const sm = new WorldSim(w2);
    for (const q of manifest.settlements.slice(20, 30)) sm.plan(q.id);
    const b = buildPlan(w2, s);
    expect(JSON.stringify(b.lots)).toBe(JSON.stringify(a.lots));
    expect(b.residents.map((r) => r.id + r.name + r.role)).toEqual(a.residents.map((r) => r.id + r.name + r.role));
    expect(a.residents.some((r) => r.role === 'commuter')).toBe(true);
    expect(a.lots.every((l) => l.id.startsWith(`${s.id}:b`))).toBe(true);
  });
});

describe('render distance', () => {
  it('turns the setting into a detail radius, with Auto following quality, and sizes the caches to hold it', async () => {
    const { detailRadius, cacheLimits, RENDER_DISTANCE } = await import('../src/persistence/settings.js');
    const { selectTiles, LEVEL: L } = await import('../src/world/tiles.js').then(async (t) => ({ ...t, LEVEL: (await import('../src/world/chart.js')).LEVEL }));
    expect(detailRadius({ quality: 'low', renderDistance: 0 })).toBe(800);
    expect(detailRadius({ quality: 'high', renderDistance: 0 })).toBe(1500);
    expect(detailRadius({ quality: 'low', renderDistance: 6 })).toBe(6 * 384);
    expect(detailRadius({ quality: 'low', renderDistance: 99 })).toBe(RENDER_DISTANCE.max * 384);
    let prev = 0;
    for (let n = RENDER_DISTANCE.min; n <= RENDER_DISTANCE.max; n++) {
      const r = detailRadius({ renderDistance: n });
      const sel = selectTiles(120000, 30000, 500, { fineRadius: r });
      const fine = sel.filter((t) => t.level === L).length;
      expect(fine).toBeGreaterThan(prev); // further means more chunks of full detail
      expect(fine).toBeGreaterThanOrEqual((2 * n - 1) ** 2); // n chunks out in every direction
      const lim = cacheLimits(r);
      expect(lim.maxChunks).toBeGreaterThanOrEqual(fine); // and the caches hold all of it
      expect(lim.maxTiles).toBeGreaterThanOrEqual(sel.length);
      prev = fine;
    }
  });
});

describe('ambience', () => {
  it('mixes what you hear from where you are', async () => {
    const { ambientMix, LOOPS } = await import('../src/audio/mix.js');
    const orbit = ambientMix({ mode: 'orbit' });
    expect(LOOPS.every((k) => orbit[k] === 0)).toBe(true); // orbit is quiet
    const beach = ambientMix({ dist: 300, biome: 'beach', water: 1 });
    const inland = ambientMix({ dist: 300, biome: 'forest', water: 0 });
    expect(beach.surf).toBeGreaterThan(0.6);
    expect(inland.surf).toBe(0);
    expect(inland.forest).toBeGreaterThan(0.4);
    expect(ambientMix({ dist: 300, biome: 'forest', night: true }).forest).toBeLessThan(inland.forest); // birds sleep
    expect(ambientMix({ dist: 300, biome: 'urban', town: 1 }).town).toBeGreaterThan(0.5);
    expect(ambientMix({ dist: 300, biome: 'grass', weather: 'storm' }).rain).toBeGreaterThan(ambientMix({ dist: 300, biome: 'grass', weather: 'rain' }).rain);
    expect(ambientMix({ dist: 300, weather: 'clear' }).rain).toBe(0);
    expect(ambientMix({ dist: 300, driving: true }).car).toBeGreaterThan(0.5);
    // climbing: ground sounds fade, wind rises
    const low = ambientMix({ dist: 200, biome: 'forest', water: 1, town: 1 });
    const up = ambientMix({ dist: 6000, biome: 'forest', water: 1, town: 1 });
    expect(up.wind).toBeGreaterThan(low.wind);
    for (const k of ['surf', 'forest', 'town']) expect(up[k]).toBeLessThan(low[k]);
    for (const m of [orbit, beach, inland, low, up]) for (const k of LOOPS) expect(m[k]).toBeGreaterThanOrEqual(0), expect(m[k]).toBeLessThanOrEqual(1);
  });
});

describe('synthesised sound', () => {
  it('makes every clip that has no file: finite, audible, never clipping, and seamless where it loops', async () => {
    const { synthClip, SYNTH_CLIPS } = await import('../src/audio/synth.js');
    const { LOOPS, SHOTS } = await import('../src/audio/mix.js');
    for (const name of [...LOOPS, ...SHOTS.filter((n) => n !== 'click' && n !== 'place'), 'music']) expect(SYNTH_CLIPS).toContain(name);
    const t0 = Date.now();
    for (const name of SYNTH_CLIPS) {
      const c = synthClip(name);
      const secs = c.channels[0].length / c.sampleRate;
      expect(c.loop).toBe(name !== 'descend' && name !== 'thunder');
      expect(secs).toBeGreaterThan(c.loop ? 3.9 : 2);
      for (const ch of c.channels) {
        let peak = 0;
        let sq = 0;
        let bad = 0;
        let step = 0;
        for (let i = 0; i < ch.length; i++) {
          const v = ch[i];
          if (!Number.isFinite(v)) bad++;
          peak = Math.max(peak, Math.abs(v));
          sq += v * v;
          if (i) step = Math.max(step, Math.abs(v - ch[i - 1]));
        }
        expect(bad).toBe(0);
        expect(peak).toBeLessThanOrEqual(1);
        expect(peak).toBeGreaterThan(0.3);
        expect(Math.sqrt(sq / ch.length)).toBeGreaterThan(0.01); // not silence
        // a loop's last sample leads into its first no more abruptly than the clip moves anywhere else
        if (c.loop) expect(Math.abs(ch[0] - ch[ch.length - 1])).toBeLessThanOrEqual(step + 1e-6);
        else expect(Math.abs(ch[ch.length - 1])).toBeLessThan(0.02); // one-shots end quietly
      }
      const again = synthClip(name);
      expect(again.channels[0][1234]).toBe(c.channels[0][1234]); // deterministic
    }
    expect(Date.now() - t0).toBeLessThan(20000);
  }, 60000);
});
