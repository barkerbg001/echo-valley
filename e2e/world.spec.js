import { test, expect } from '@playwright/test';
import { trackErrors, freshHome, overlaps } from './helpers.js';

/** The middle of the globe as drawn: the stage, not the window, now that a sidebar sits beside it. */
const globeCentre = (page, fy = 0.5) => page.evaluate((fy) => {
  const r = document.querySelector('.globe-layer').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height * fy };
}, fy);

async function waitOrbit(page) {
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-view', 'orbit', { timeout: 120000 });
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 60000 });
}
async function waitSurface(page) {
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-view', 'surface', { timeout: 120000 });
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-ready', 'true', { timeout: 120000 });
  await page.waitForFunction(() => window.__world.stats.ready && !!window.__world.api && window.__world.api.settled(), null, { timeout: 120000 });
}
/** Close whatever is docked: closing a selection returns to the panel before it, so this may take two presses. */
async function closeDock(page, tap = false) {
  for (let k = 0; k < 3 && (await page.getByTestId('dock').count()); k++) {
    const btn = page.getByTestId('dock').getByRole('button', { name: 'Close panel' });
    await (tap ? btn.tap() : btn.click());
    await page.waitForTimeout(150);
  }
  await expect(page.getByTestId('dock')).toHaveCount(0);
}
const view = (page) => page.evaluate(() => ({ ...window.__world.view(), chunk: window.__world.chunkId(window.__world.view().x, window.__world.view().z), stats: window.__world.stats, mode: window.__world.mode }));

/** Turn the globe so a chart point is in the middle of the screen (a camera convenience, like dragging). */
async function faceGlobe(page, p, alt = 1.35) {
  await page.evaluate(([x, z, alt]) => {
    const g = window.__world.toLatLon(x, z);
    window.__world.globe.setView({ lat: g.lat, lon: g.lon, alt });
  }, [p.x, p.z, alt]);
  await page.waitForTimeout(700);
}

test('continuous planet: land on an unmarked coast, travel inland over chunk boundaries, follow a commuter between towns across a reload, land somewhere different, edit a road', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop walkthrough');
  test.setTimeout(1500000);
  const errors = trackErrors(page);
  await freshHome(page);
  await page.getByTestId('home-explore').click();
  await waitOrbit(page);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: info.outputPath('01-orbit.png') });

  // --- pick the route from the world itself: a commuter with a short drive, and an unmarked beach near their town
  const plan = await page.evaluate(() => {
    const { world, sim } = window.__world;
    const dxw = (a, b) => {
      const W = 393216;
      const d = ((b - a) % W + W) % W;
      return d > W / 2 ? d - W : d;
    };
    let best = null;
    for (const s of world.m.settlements.filter((q) => !q.remote && q.coastal && q.roads.length)) {
      for (const id of s.roads) {
        const rd = world.roadById[id];
        const other = world.byId[rd.a === s.id ? rd.b : rd.a];
        if (rd.length > 16000 || !sim.plan(s.id).residents.some((r) => r.role === 'commuter' && r.road === id)) continue;
        if (!best || rd.length < best.rd.length) best = { s, rd, other };
      }
    }
    const { s, rd, other } = best;
    // an unmarked stretch of coast: dry beach, sea beside it, outside every settlement
    let coast = null;
    for (let r = s.radius + 900; r < 5000 && !coast; r += 150) for (let a = 0; a < 6.28 && !coast; a += 0.12) {
      const x = s.x + Math.cos(a) * r;
      const z = s.z + Math.sin(a) * r;
      const smp = world.sample(x, z);
      if (smp.elevation < 2 || smp.elevation > 40 || smp.site || smp.road) continue;
      // dry all round (a click on the globe is only good to a few hundred metres), with the sea just beyond
      let dry = true;
      for (let q = 0; q < 8 && dry; q++) if (world.height(x + Math.cos(q * 0.785) * 420, z + Math.sin(q * 0.785) * 420) < 1) dry = false;
      if (!dry) continue;
      let wet = false;
      for (let q = 0; q < 16 && !wet; q++) if (world.height(x + Math.cos(q * 0.393) * 900, z + Math.sin(q * 0.393) * 900) < -1) wet = true;
      if (!wet) continue;
      if (world.m.settlements.some((q) => Math.hypot(dxw(q.x, x), z - q.z) < q.radius + 500)) continue;
      coast = { x: world.sample(x, z).x, z };
    }
    const g = window.__world.toLatLon(coast.x, coast.z);
    return { town: { id: s.id, name: s.name, x: s.x, z: s.z, radius: s.radius }, other: { id: other.id, name: other.name, x: other.x, z: other.z, radius: other.radius }, road: { id: rd.id, length: rd.length }, coast, lat: g.lat, lon: g.lon };
  });
  expect(plan.coast).toBeTruthy();

  // --- 1. land at an unmarked coastal coordinate: click the globe itself, never a marker
  await faceGlobe(page, plan.coast);
  {
    const c = await globeCentre(page);
    await page.mouse.click(c.x, c.y);
  }
  await expect(page.getByTestId('pick-card')).toContainText(/Unnamed [a-z]+/);
  await expect(page.getByTestId('pick-coord')).toContainText('above sea level');
  await page.screenshot({ path: info.outputPath('02-picked-coast.png') });
  await page.getByTestId('land-here').click();
  await waitSurface(page);
  let v = await view(page);
  expect(v.mode).toBe('surface');
  const landed = Math.hypot(v.x - plan.coast.x, v.z - plan.coast.z);
  expect(landed).toBeLessThan(1500); // where I clicked, give or take the size of a pixel on the globe
  expect(v.stats.firstPlayableMs).toBeGreaterThan(0);
  const firstPlayableMs = v.stats.firstPlayableMs;
  await expect(page.getByTestId('near-place')).toContainText(/km|m/);
  await expect(page.getByTestId('near-place')).not.toHaveText(plan.town.name); // not inside a named place
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('03-landed-on-coast.png') });

  // --- 2. travel inland toward the town across several chunk boundaries, with the keyboard, no picker
  await page.evaluate(([c, t]) => {
    const W = 393216;
    let ex = ((t.x - c.x) % W + W) % W;
    if (ex > W / 2) ex -= W;
    const ez = t.z - c.z;
    const l = Math.hypot(ex, ez);
    const cur = window.__world.view();
    window.__world.api.setView({ x: cur.x, z: cur.z, dist: 520, az: Math.atan2(-ex / l, -ez / l), polar: 1.02 });
    window.__world.resetStats();
  }, [plan.coast, plan.town]);
  await page.waitForFunction(() => window.__world.stats.ready);
  const before = await page.evaluate(() => window.__world.api.getView());
  const seen = [];
  let shots = 0;
  let maxStep = 0;
  let prev = await view(page);
  await page.keyboard.down('w');
  for (let k = 0; k < 60 && seen.length < 6; k++) {
    await page.waitForTimeout(120);
    const cur = await view(page);
    expect(cur.mode).toBe('surface');
    maxStep = Math.max(maxStep, Math.hypot(cur.x - prev.x, cur.z - prev.z));
    if (cur.chunk !== prev.chunk) {
      seen.push(cur.chunk);
      if (shots < 2) {
        // both sides of a boundary: the frame just after crossing, and the next one a few hundred metres on
        await page.screenshot({ path: info.outputPath(`04-boundary-${++shots}-${cur.chunk.replace(/\//g, '_')}.png`) });
      }
    }
    prev = cur;
    await expect(page.getByTestId('transition')).toHaveCount(0);
  }
  await page.keyboard.up('w');
  expect(new Set(seen).size).toBeGreaterThanOrEqual(4); // several boundaries, one continuous scene
  expect(maxStep).toBeLessThan(400); // never a jump to somewhere else
  const after = await page.evaluate(() => window.__world.api.getView());
  expect(after.az).toBeCloseTo(before.az, 2); // direction kept
  expect(Math.abs(after.dist - before.dist)).toBeLessThan(before.dist * 0.2); // scale kept
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  const streaming = (await view(page)).stats;
  expect(streaming.tiles).toBeLessThan(420);
  expect(streaming.chunks).toBeLessThanOrEqual(90);
  await page.screenshot({ path: info.outputPath('05-inland.png') });

  // --- search is a shortcut: the generated town has a stable name and place
  await page.getByTestId('tool-search').click();
  await page.getByTestId('place-search').fill(plan.town.name);
  await expect(page.getByTestId('result-0')).toContainText(plan.town.name);
  await page.getByTestId('result-0').click();
  await page.waitForFunction(([x, z]) => Math.hypot(window.__world.view().x - x, window.__world.view().z - z) < 60 && window.__world.api.settled() && window.__world.stats.ready, [plan.town.x, plan.town.z], { timeout: 120000 });
  // the town's details replace the search results in the dock
  await expect(page.getByTestId('place-facts')).toContainText('drive to a neighbouring settlement');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('06-town.png') });
  // street level works on generated streets
  await page.getByTestId('tool-street').click();
  await expect(page.getByTestId('street-bar')).toBeVisible();
  await page.waitForFunction(() => !!window.__world.api.street.state());
  const s0 = await page.evaluate(() => window.__world.api.street.state());
  await page.keyboard.down('w');
  await page.waitForTimeout(2500);
  await page.keyboard.up('w');
  const s1 = await page.evaluate(() => {
    const st = window.__world.api.street.state();
    const nav = window.__world.api.street.nav();
    let best = Infinity;
    for (const id of nav.ids) for (const e of nav.adj[id]) {
      const a = nav.nodes[id];
      const b = nav.nodes[e.to];
      const ex = b.x - a.x;
      const ez = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((st.x - a.x) * ex + (st.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
      best = Math.min(best, Math.hypot(st.x - (a.x + ex * t), st.z - (a.z + ez * t)));
    }
    return { ...st, off: best };
  });
  expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(5); // 16 m/s when frames are quick; software rendering manages a few metres
  expect(s1.off).toBeLessThan(1);
  await page.screenshot({ path: info.outputPath('07-street.png') });
  await page.getByTestId('street-exit').click();

  // --- 3. follow a resident driving out of this town into another settlement; reload mid-trip
  await page.getByTestId('follow-commuter').click();
  await expect(page.locator('.follow-badge')).toBeVisible();
  const who = await page.evaluate(() => window.__world.sim.resident(document.querySelector('[data-testid=world-explore]') && window.__world.near && [...document.querySelectorAll('#resident-title')].length ? null : null)).catch(() => null);
  void who;
  const rid = await page.evaluate(async () => {
    for (let k = 0; k < 100; k++) {
      const el = document.querySelector('#resident-title');
      if (el) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const { sim, world } = window.__world;
    const name = document.querySelector('#resident-title').textContent;
    for (const s of world.m.settlements) {
      if (!world.plans.has(s.id)) continue;
      const r = sim.plan(s.id).residents.find((q) => q.name === name && q.role === 'commuter');
      if (r) return r.id;
    }
    return null;
  });
  expect(rid).toBeTruthy();
  await page.getByRole('button', { name: 'Speed 60×', exact: true }).click();
  // out of town, on the open road, in the countryside
  await page.waitForFunction((id) => {
    const st = window.__world.state(id);
    return st.moving && st.mode === 'drive' && st.road && !window.__world.world.sample(st.x, st.z).site && st.progress > 0.3 && st.progress < 0.7;
  }, rid, { timeout: 300000 });
  await page.getByTestId('play-pause').click();
  await expect(page.getByTestId('resident-activity')).toContainText('Driving to work');
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('08-commuter-in-countryside.png') });
  const mid = await page.evaluate(async (id) => {
    await window.__world.save();
    const st = window.__world.state(id);
    const v = window.__world.view();
    return { x: st.x, z: st.z, progress: st.progress, to: st.toSettlement, t: window.__world.sim.t, chunk: window.__world.chunkId(st.x, st.z), camOff: Math.hypot(v.x - st.x, v.z - st.z), stats: window.__world.stats };
  }, rid);
  expect(mid.to).not.toBe(plan.town.id); // out of the town I found them in, toward another settlement
  expect(mid.camOff).toBeLessThan(120); // the camera really is with them
  expect(mid.stats.tiles).toBeLessThan(420);
  await page.reload();
  await expect(page.getByTestId('home-continue')).toBeVisible({ timeout: 60000 });
  await page.getByTestId('home-continue').click();
  await waitSurface(page);
  const resumed = await page.evaluate((id) => {
    const st = window.__world.state(id);
    const v = window.__world.view();
    return { x: st.x, z: st.z, progress: st.progress, moving: st.moving, to: st.toSettlement, t: window.__world.sim.t, camOff: Math.hypot(v.x - st.x, v.z - st.z) };
  }, rid);
  expect(resumed.moving).toBe(true);
  expect(resumed.to).toBe(mid.to);
  expect(resumed.progress).toBeGreaterThanOrEqual(mid.progress);
  expect(resumed.progress - mid.progress).toBeLessThan(0.1); // same trip, a few seconds on
  expect(resumed.camOff).toBeLessThan(400); // still following them
  await expect(page.locator('.follow-badge')).toBeVisible();
  await page.screenshot({ path: info.outputPath('09-resumed-mid-trip.png') });
  await page.getByRole('button', { name: 'Speed 300×', exact: true }).click();
  await page.waitForFunction((id) => !window.__world.state(id).moving, rid, { timeout: 300000 });
  await page.getByTestId('play-pause').click();
  // the follow camera eases after them; let it catch up from 300× speed
  await page.waitForFunction((id) => {
    const st = window.__world.state(id);
    const v = window.__world.view();
    return Math.hypot(v.x - st.x, v.z - st.z) < 150;
  }, rid, { timeout: 30000 });
  const arrived = await page.evaluate(([id, to]) => {
    const st = window.__world.state(id);
    const s = window.__world.world.byId[to];
    const v = window.__world.view();
    return { d: Math.hypot(st.x - s.x, st.z - s.z), radius: s.radius, name: s.name, cam: Math.hypot(v.x - s.x, v.z - s.z), stats: window.__world.stats };
  }, [rid, mid.to]);
  expect(arrived.d).toBeLessThan(arrived.radius); // inside the other settlement
  expect(arrived.cam).toBeLessThan(arrived.radius + 300); // and so is the camera
  await expect(page.getByTestId('near-place')).toHaveText(arrived.name, { timeout: 20000 });
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  const afterTrip = (await view(page)).stats;
  expect(afterTrip.tiles).toBeLessThan(420); // still bounded after a long trip
  expect(afterTrip.chunks).toBeLessThanOrEqual(90);
  expect(afterTrip.cachedTiles).toBeLessThanOrEqual(260);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('10-arrived-in-second-settlement.png') });
  await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).click();

  // --- 4. back to orbit at the same place, then land somewhere distinctly different
  await page.getByTestId('tool-orbit').click();
  await waitOrbit(page);
  const orbit = await page.evaluate(() => window.__world.globe.getView());
  const here = await page.evaluate((to) => window.__world.toLatLon(window.__world.world.byId[to].x, window.__world.world.byId[to].z), mid.to);
  expect(Math.abs(orbit.lat - here.lat)).toBeLessThan(2);
  expect(Math.abs(orbit.lon - here.lon)).toBeLessThan(2);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('11-back-in-orbit.png') });
  const wild = await page.evaluate(() => {
    const { world } = window.__world;
    const G = 512;
    const W = 393216;
    // high, cold or dry ground a long way from anyone
    for (let k = 1777; k < G * G; k += 389) {
      const e = world.m.coarse.elev[k];
      const b = world.m.coarse.biome[k];
      if (e < 300 || ![8, 11].includes(b)) continue;
      const x = ((k % G) + 0.5) * 768;
      const z = -W / 2 + (Math.floor(k / G) + 0.5) * 768;
      if (Math.abs(window.__world.toLatLon(x, z).lat) > 62) continue;
      if (world.nearestSettlement(x, z).d < 9000) continue;
      return { x, z, e };
    }
    return null;
  });
  expect(wild).toBeTruthy();
  await faceGlobe(page, wild);
  {
    const c = await globeCentre(page);
    await page.mouse.click(c.x, c.y);
  }
  await expect(page.getByTestId('pick-card')).toContainText(/Unnamed (rock|snow|heath|grass|forest)/);
  await page.getByTestId('land-here').click();
  await waitSurface(page);
  const high = await page.evaluate(() => {
    const v = window.__world.view();
    return { ...window.__world.world.sample(v.x, v.z), v };
  });
  expect(high.elevation).toBeGreaterThan(150); // mountains, where the first landing was a beach
  expect(high.site).toBeNull();
  await expect(page.getByTestId('here')).toContainText(/rock|snow|heath|grass|forest/);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('12-landed-in-mountains.png') });

  // land on the open sea too: the camera comes down to the water
  await page.getByTestId('tool-orbit').click();
  await waitOrbit(page);
  const sea = await page.evaluate(() => {
    const { world } = window.__world;
    for (let k = 90000; k < 512 * 512; k += 613) if (world.m.coarse.elev[k] < -150 && Math.abs(window.__world.toLatLon(0, -196608 + (Math.floor(k / 512) + 0.5) * 768).lat) < 55) return { x: ((k % 512) + 0.5) * 768, z: -196608 + (Math.floor(k / 512) + 0.5) * 768 };
    return null;
  });
  await faceGlobe(page, sea);
  {
    const c = await globeCentre(page);
    await page.mouse.click(c.x, c.y);
  }
  await expect(page.getByTestId('pick-card')).toContainText('Open sea');
  await page.getByTestId('land-here').click();
  await waitSurface(page);
  await expect(page.getByTestId('here')).toContainText(/ocean · \d+ m deep/);
  await page.screenshot({ path: info.outputPath('13-open-sea.png') });

  // --- 5. edit a road in generated terrain, across a chunk boundary
  await page.getByTestId('tool-search').click();
  await page.getByTestId('place-search').fill(plan.other.name);
  await page.getByTestId('result-0').click();
  await page.waitForFunction(([x, z]) => Math.hypot(window.__world.view().x - x, window.__world.view().z - z) < 60 && window.__world.api.settled() && window.__world.stats.ready, [plan.other.x, plan.other.z], { timeout: 120000 });
  await closeDock(page);
  const line = await page.evaluate((s) => {
    const { world } = window.__world;
    // a spur out of town over dry ground, long enough to cross chunk boundaries, away from existing roads
    for (let a = 0.3; a < 6.5; a += 0.35) {
      const p1 = { x: s.x + Math.cos(a) * (s.radius + 260), z: s.z + Math.sin(a) * (s.radius + 260) };
      const p2 = { x: s.x + Math.cos(a + 0.12) * (s.radius + 900), z: s.z + Math.sin(a + 0.12) * (s.radius + 900) };
      if (!window.__world.checkRoad({ x: s.x, z: s.z }, p1).ok || !window.__world.checkRoad(p1, p2).ok) continue;
      if (window.__world.snap(p1.x, p1.z)?.type === 'road' || window.__world.snap(p2.x, p2.z)) continue;
      if (world.sample(p2.x, p2.z).elevation < 2) continue;
      return { p0: { x: s.x + Math.cos(a) * 30, z: s.z + Math.sin(a) * 30 }, p1, p2, mid: { x: (s.x + p2.x) / 2, z: (s.z + p2.z) / 2 } };
    }
    return null;
  }, plan.other);
  expect(line).toBeTruthy();
  await page.evaluate((m) => window.__world.api.setView({ x: m.x, z: m.z, dist: 2300, az: 0, polar: 0.35 }), line.mid);
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  const clockBefore = await page.evaluate(() => window.__world.sim.t);
  const hashBefore = await page.evaluate(() => JSON.stringify(window.__world.world.overlay));
  await page.getByTestId('tool-edit').click();
  await expect(page.getByTestId('edit-note')).toContainText('Tap the ground');
  for (const p of [line.p0, line.p1, line.p2]) {
    const pt = await page.evaluate(([x, z]) => window.__world.api.project(x, Math.max(window.__world.world.height(x, z), 0), z), [p.x, p.z]);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(250);
  }
  await expect(page.getByTestId('edit-note')).toContainText('3 points');
  await page.getByTestId('road-finish').click();
  await expect(page.getByTestId('edit-note')).toContainText(/crosses \d+ chunks/);
  const edit = await page.evaluate(() => {
    const { world, sim, store } = window.__world;
    const rd = world.roadById.ed1;
    const cells = new Set();
    for (const p of rd.pts) cells.add(window.__world.chunkId(p.x, p.z));
    const [, i, j] = [...cells].at(-1).split('/').map(Number);
    return { id: rd.id, a: rd.a, length: rd.length, chunks: cells.size, inFarChunk: store.chunk(i, j).roads.some((q) => q.id === 'ed1' && q.edited), graded: Math.abs(world.height(rd.pts[5].x, rd.pts[5].z) - rd.pts[5].y) < 0.3, plans: sim.world.plans.size };
  });
  expect(edit.a).toBe(plan.other.id); // joined to the town it starts in
  expect(edit.chunks).toBeGreaterThanOrEqual(3);
  expect(edit.inFarChunk).toBe(true); // the neighbouring chunk has it too
  expect(edit.graded).toBe(true);
  await expect(page.getByTestId('edit-status')).toHaveText('Unsaved edits');
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('14-road-edit.png') });
  // undo / redo
  await page.getByTestId('edit-undo').click();
  expect(await page.evaluate(() => !!window.__world.world.roadById.ed1)).toBe(false);
  await page.getByTestId('edit-redo').click();
  expect(await page.evaluate(() => !!window.__world.world.roadById.ed1)).toBe(true);
  // playtest: travel the new road at street level across its chunk boundaries
  await page.getByTestId('edit-playtest').click();
  await expect(page.getByTestId('playtest-bar')).toBeVisible();
  await page.evaluate((p) => window.__world.api.setView({ x: p.x, z: p.z, dist: 200, az: 0, polar: 1 }), line.p1);
  await page.getByRole('button', { name: 'Speed 300×', exact: true }).click();
  await page.getByTestId('tool-street').click();
  await page.waitForFunction(() => !!window.__world.api.street.state());
  const st0 = await page.evaluate(() => ({ ...window.__world.api.street.state(), chunk: window.__world.chunkId(window.__world.api.street.state().x, window.__world.api.street.state().z) }));
  expect(st0.node.startsWith('ed1:')).toBe(true); // standing on the road I drew
  // face along the road, away from town, and walk it
  await page.evaluate(([p1, p2]) => window.__world.api.street.turn(((Math.atan2(p2.x - p1.x, p2.z - p1.z) - window.__world.api.street.state().yaw) * 180) / Math.PI), [line.p1, line.p2]);
  const visited = new Set([st0.chunk]);
  await page.keyboard.down('Shift'); // hurry: it is a long road
  await page.keyboard.down('w');
  for (let k = 0; k < 240 && visited.size < 3; k++) {
    await page.waitForTimeout(250);
    const s = await page.evaluate(() => ({ node: window.__world.api.street.state()?.node, chunk: window.__world.chunkId(window.__world.api.street.state().x, window.__world.api.street.state().z) }));
    expect(s.node.startsWith('ed1:') || s.node.includes(':n')).toBe(true);
    visited.add(s.chunk);
    if (visited.size === 2 && k % 4 === 0) await page.screenshot({ path: info.outputPath('15-playtest-on-new-road.png') });
  }
  await page.keyboard.up('w');
  await page.keyboard.up('Shift');
  expect(visited.size).toBeGreaterThanOrEqual(2); // crossed the boundary on the edited road
  await page.getByTestId('street-exit').click();
  await page.getByTestId('playtest-exit').click();
  const clockAfter = await page.evaluate(() => window.__world.sim.t);
  expect(Math.abs(clockAfter - clockBefore)).toBeLessThan(900); // the playtest's hours were not kept
  expect(await page.evaluate(() => JSON.stringify(window.__world.world.overlay))).not.toBe(hashBefore);
  // save, leave, reopen: the edit is part of this world
  await page.getByTestId('edit-save').click();
  await expect(page.getByTestId('toast')).toContainText('Saved 1 edited road');
  await page.getByTestId('brand').click();
  await page.getByTestId('exit-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('home-continue').click();
  await waitSurface(page);
  const reopened = await page.evaluate(() => {
    const { world, sim, store } = window.__world;
    const rd = world.roadById.ed1;
    const c = window.__world.chunkId(rd.pts.at(-1).x, rd.pts.at(-1).z).split('/').map(Number);
    return { roads: world.overlay.roads.length, length: rd.length, a: rd.a, far: store.chunk(c[1], c[2]).roads.some((q) => q.id === 'ed1'), manifestRoads: world.m.roads.some((q) => q.id === 'ed1'), sims: !!sim };
  });
  expect(reopened).toMatchObject({ roads: 1, far: true, manifestRoads: false, a: plan.other.id }); // kept apart from generated data
  expect(reopened.length).toBe(edit.length);
  await page.getByTestId('tool-edit').click();
  await expect(page.getByTestId('edit-roads')).toContainText('New road 1');
  await expect(page.getByTestId('edit-status')).toHaveText('Saved');
  await page.screenshot({ path: info.outputPath('16-reopened-with-edit.png') });
  expect(await overlaps(page, ['.playtest-bar'])).toEqual({ hits: [], overflow: false });
  console.log(`METRICS ${JSON.stringify({ firstPlayableMs, landedOffsetM: Math.round(landed), boundariesCrossed: seen.length, streaming: { tiles: streaming.tiles, chunks: streaming.chunks, maxBuildMs: Math.round(streaming.maxBuildMs), maxFrameMs: Math.round(streaming.maxFrameMs), longFrames: streaming.longFrames ?? 0, frames: streaming.frames }, afterTrip: { tiles: afterTrip.tiles, chunks: afterTrip.chunks, cachedTiles: afterTrip.cachedTiles, cachedChunks: afterTrip.cachedChunks, geometries: afterTrip.geometries }, route: { from: plan.town.name, to: arrived.name, coast: [plan.lat, plan.lon] } })}`);
  expect(errors).toEqual([]);
});

test('an older four-region planet is still in the library and still opens', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop');
  test.setTimeout(300000);
  const errors = trackErrors(page);
  await freshHome(page);
  await page.evaluate(async () => {
    await window.__uniseed.lib.putWorld({ id: 'planet-default', kind: 'planet', name: 'Uniseed Prime (classic)', seed: 'uniseed-prime', createdAt: 1, lastPlayed: 2, clock: 7 * 86400 + 30000, resume: null, placemarks: [], tours: [], favourites: [], recents: [] });
  });
  await page.reload();
  await page.getByTestId('home-worlds').click();
  await expect(page.getByTestId('world-card')).toContainText('Classic planet (four separate regions)');
  await page.getByTestId('world-open').click();
  await expect(page.getByTestId('explore')).toHaveAttribute('data-view', 'orbit', { timeout: 120000 });
  await expect(page.getByTestId('region-marker-coast')).toBeVisible({ timeout: 60000 });
  expect(errors).toEqual([]);
});

test('phone: land anywhere on the planet by touch, travel and use street level', async ({ page, isMobile }, info) => {
  test.skip(!isMobile, 'phone only');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshHome(page);
  await page.getByTestId('home-explore').tap();
  await waitOrbit(page);
  await page.waitForTimeout(3000);
  const size = page.viewportSize();
  const spot = await page.evaluate(() => {
    const { world } = window.__world;
    const s = world.m.settlements.find((q) => q.kind === 'village' && q.roads.length);
    return { x: s.x + s.radius + 700, z: s.z + 300, name: s.name, sx: s.x, sz: s.z };
  });
  await faceGlobe(page, spot, 1.3);
  {
    const c = await globeCentre(page);
    await page.touchscreen.tap(c.x, c.y);
  }
  await expect(page.getByTestId('pick-card')).toBeVisible();
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.screenshot({ path: info.outputPath('p-world-pick.png') });
  await page.getByTestId('land-here').tap();
  await waitSurface(page);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('p-world-surface.png') });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  // search shortcut, then street level with the on-screen buttons
  await page.getByTestId('tool-search').tap();
  await page.getByTestId('place-search').fill(spot.name);
  await page.getByTestId('result-0').tap();
  await page.waitForFunction(([x, z]) => Math.hypot(window.__world.view().x - x, window.__world.view().z - z) < 80 && window.__world.api.settled() && window.__world.stats.ready, [spot.sx, spot.sz], { timeout: 120000 });
  await closeDock(page, true);
  await page.getByTestId('tool-street').tap();
  await expect(page.getByTestId('street-bar')).toBeVisible();
  await page.waitForFunction(() => !!window.__world.api.street.state());
  const a = await page.evaluate(() => window.__world.api.street.state());
  for (let k = 0; k < 3; k++) {
    await page.getByTestId('street-forward').tap();
    await page.waitForTimeout(900);
  }
  const b = await page.evaluate(() => window.__world.api.street.state());
  expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(5);
  await page.screenshot({ path: info.outputPath('p-world-street.png') });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.getByTestId('street-exit').tap();
  await page.getByTestId('tool-orbit').tap();
  await waitOrbit(page);
  expect(errors).toEqual([]);
});
