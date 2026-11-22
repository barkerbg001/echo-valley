import { test, expect } from '@playwright/test';
import { trackErrors, freshHome, overlaps } from './helpers.js';

const surface = (page) => page.waitForFunction(() => window.__world?.mode === 'surface' && window.__world.stats.ready && window.__world.api?.settled(), null, { timeout: 180000 });
const stage = (page, id) => page.evaluate((id) => {
  const s = window.__world.state(id);
  const v = window.__world.view();
  return { stage: s.stage ?? null, mode: s.mode, moving: s.moving, activity: s.activity, train: s.train ?? null, x: s.x, z: s.z, cam: Math.hypot(v.x - s.x, v.z - s.z), chunk: window.__world.chunkId(s.x, s.z), t: window.__world.sim.t };
}, id);
async function toStation(page, name, tap = false) {
  const hit = (loc) => (tap ? loc.tap() : loc.click());
  await hit(page.getByTestId('home-explore'));
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });
  await hit(page.getByTestId('tool-search'));
  await page.getByTestId('place-search').fill(name);
  await expect(page.getByTestId('result-0')).toContainText(name);
  await expect(page.getByTestId('result-0')).toContainText('Railway station');
  await hit(page.getByTestId('result-0'));
  await surface(page);
}

test('railway: find a station, show the line, ride with a passenger across chunks and a reload, then follow the train', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop journey');
  test.setTimeout(900000);
  const errors = trackErrors(page);
  await freshHome(page);
  await toStation(page, 'Eleport Station');

  // the station: its line, live status and a departure board
  await expect(page.getByTestId('station-status')).toBeVisible();
  await expect(page.locator('#station-title')).toHaveText('Eleport Station');
  await expect(page.getByTestId('departures').locator('li')).toHaveCount(5);
  await expect(page.getByTestId('departures')).toContainText('to Wrenehaven');
  const st = await page.evaluate(() => {
    const r = window.__world.world.rail;
    const v = window.__world.view();
    return { name: r.name, stations: r.stations.map((s) => ({ id: s.id, name: s.name, x: s.x, z: s.z })), cam: Math.hypot(v.x - r.stations[0].x, v.z - r.stations[0].z) };
  });
  expect(st.stations.map((s) => s.name)).toEqual(['Eleport Station', 'Wrenehaven Station']);
  expect(st.cam).toBeLessThan(60); // flew to the platform
  await page.screenshot({ path: info.outputPath('01-station.png') });

  // the rail layer: station names and the line on the small map come and go with it
  await page.getByTestId('tool-layers').click();
  await expect(page.getByTestId('layer-rail')).toBeChecked();
  await expect(page.locator('.region-label.kind-station').first()).toBeVisible();
  await page.getByTestId('layer-rail').uncheck({ force: true });
  await expect(page.locator('.region-label.kind-station')).toHaveCount(0);
  await page.getByTestId('layer-rail').check({ force: true });
  await expect(page.locator('.region-label.kind-station').first()).toBeVisible();
  await page.getByTestId('tool-inspect').click(); // back to the station I had selected
  await expect(page.getByTestId('station-status')).toBeVisible();

  // go with the next passenger: walk to the station, wait, board, ride
  await page.getByTestId('follow-passenger').click();
  await expect(page.getByTestId('toast')).toContainText(/Following .+: taking the \d\d:\d\d train/);
  await expect(page.locator('.follow-badge')).toBeVisible();
  const rid = await page.evaluate(() => window.__world.selection.id);
  expect(rid).toMatch(/^s\d+:r\d+$/);
  await expect(page.getByTestId('resident-activity')).toContainText(/Walking to Eleport Station|At home/);
  const plan = await page.locator('.inspector .plan li').allTextContents();
  expect(plan.join(' | ')).toMatch(/Walking to Eleport Station.*Waiting for the \d\d:\d\d to Wrenehaven.*On the train.*Walking/); // every stage is listed
  await page.getByRole('button', { name: 'Speed 60×', exact: true }).click();
  await page.waitForFunction((id) => window.__world.state(id).stage === 'walk-to-station', rid, { timeout: 120000 });
  let s = await stage(page, rid);
  expect(s.mode).toBe('walk');
  await page.screenshot({ path: info.outputPath('02-walking-to-station.png') });
  await page.waitForFunction((id) => ['wait', 'board'].includes(window.__world.state(id).stage), rid, { timeout: 300000 });
  await expect(page.getByTestId('resident-activity')).toContainText(/Waiting for the|Boarding the/);
  s = await stage(page, rid);
  expect(Math.hypot(s.x - st.stations[0].x, s.z - st.stations[0].z)).toBeLessThan(120); // on the platform
  await page.screenshot({ path: info.outputPath('03-on-the-platform.png') });
  await page.waitForFunction((id) => window.__world.state(id).stage === 'ride' && window.__world.sim.train().moving, rid, { timeout: 300000 });
  await page.getByRole('button', { name: 'Speed 10×', exact: true }).click();
  await expect(page.getByTestId('resident-activity')).toContainText('On the train to Wrenehaven');
  const aboard = await stage(page, rid);
  expect(aboard.train).toBe('train:rl0');
  // the train carries them, and the camera, over a chunk boundary
  await page.waitForFunction(([id, c]) => window.__world.chunkId(window.__world.state(id).x, window.__world.state(id).z) !== c && window.__world.state(id).stage === 'ride', [rid, aboard.chunk], { timeout: 120000 });
  await page.getByTestId('play-pause').click();
  await page.waitForTimeout(700);
  const mid = await page.evaluate(async (id) => {
    await window.__world.save();
    const p = window.__world.state(id);
    const t = window.__world.sim.train();
    const v = window.__world.view();
    return { stage: p.stage, px: p.x, pz: p.z, tx: t.x, tz: t.z, progress: t.progress, to: t.toName, cam: Math.hypot(v.x - p.x, v.z - p.z), t: window.__world.sim.t, stats: window.__world.stats.ready, onTrain: Math.hypot(p.x - t.x, p.z - t.z) };
  }, rid);
  expect(mid.stage).toBe('ride');
  expect(mid.onTrain).toBeLessThan(45); // inside the three-car set
  expect(mid.cam).toBeLessThan(150); // and I am with them
  expect(mid.progress).toBeGreaterThan(0.02);
  expect(mid.progress).toBeLessThan(0.98); // between stations
  await page.screenshot({ path: info.outputPath('04-riding.png') });

  // reload between stations: the same train, the same seat, and the journey finishes
  await page.reload();
  await page.getByTestId('home-continue').click();
  await surface(page);
  const back = await page.evaluate((id) => {
    const p = window.__world.state(id);
    const t = window.__world.sim.train();
    return { stage: p.stage, px: p.x, pz: p.z, tx: t.x, tz: t.z, to: t.toName, t: window.__world.sim.t, follow: window.__world.selection?.follow ?? null };
  }, rid);
  expect(back.stage).toBe('ride');
  expect(back.to).toBe(mid.to);
  expect(back.t - mid.t).toBeLessThan(60);
  expect(Math.hypot(back.tx - mid.tx, back.tz - mid.tz)).toBeLessThan(60 * 28); // no further than a minute's running from where I left it
  expect(back.follow).toBe(rid); // still following them
  await expect(page.locator('.follow-badge')).toBeVisible();
  await page.screenshot({ path: info.outputPath('05-reloaded-mid-ride.png') });
  await page.getByRole('button', { name: 'Speed 60×', exact: true }).click();
  await page.waitForFunction((id) => window.__world.state(id).stage === 'walk-from-station', rid, { timeout: 300000 });
  s = await stage(page, rid);
  expect(Math.hypot(s.x - st.stations[1].x, s.z - st.stations[1].z)).toBeLessThan(260); // got off at Wrenehaven
  await expect(page.getByTestId('resident-activity')).toContainText(/Walking to/);
  await page.screenshot({ path: info.outputPath('06-walking-on.png') });
  await page.waitForFunction((id) => !window.__world.state(id).moving, rid, { timeout: 300000 });
  await page.getByTestId('play-pause').click();
  const end = await page.evaluate((id) => {
    const p = window.__world.state(id);
    const w = window.__world.world;
    const town = w.m.settlements.find((q) => q.name === 'Wrenehaven');
    return { d: Math.hypot(p.x - town.x, p.z - town.z), radius: town.radius, activity: p.activity };
  }, rid);
  expect(end.d).toBeLessThan(end.radius + 60); // reached where they were going, in the other town
  await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).click();

  // the train itself: inspect it, follow it over a chunk boundary
  await page.getByTestId('tool-search').click();
  await page.getByTestId('place-search').fill('Wrenehaven Station');
  await page.getByTestId('result-0').click();
  await expect(page.locator('#station-title')).toHaveText('Wrenehaven Station');
  await page.getByTestId('follow-train').click();
  await expect(page.getByTestId('train-status')).toBeVisible();
  await expect(page.getByTestId('train-facts')).toContainText('Going to');
  await page.getByTestId('play-pause').click();
  await page.getByRole('button', { name: 'Speed 60×', exact: true }).click();
  await page.waitForFunction(() => window.__world.sim.train().moving && window.__world.sim.train().progress > 0.1, null, { timeout: 300000 });
  await expect(page.getByTestId('train-next')).toContainText(/Next stop (Eleport|Wrenehaven) Station/);
  const c0 = await page.evaluate(() => window.__world.chunkId(window.__world.sim.train().x, window.__world.sim.train().z));
  await page.waitForFunction((c) => window.__world.chunkId(window.__world.sim.train().x, window.__world.sim.train().z) !== c, c0, { timeout: 120000 });
  await page.getByTestId('play-pause').click();
  await page.waitForFunction(() => {
    const t = window.__world.sim.train();
    const v = window.__world.view();
    return Math.hypot(v.x - t.x, v.z - t.z) < 160;
  }, null, { timeout: 60000 });
  const tr = await page.evaluate(() => {
    const t = window.__world.sim.train();
    const v = window.__world.view();
    return { cam: Math.hypot(v.x - t.x, v.z - t.z), cars: t.cars.length, gap: Math.hypot(t.cars[0].x - t.cars[1].x, t.cars[0].z - t.cars[1].z), stats: window.__world.stats };
  });
  expect(tr.cam).toBeLessThan(160);
  expect(tr.cars).toBe(3);
  expect(tr.gap).toBeGreaterThan(20);
  expect(tr.gap).toBeLessThan(22); // coupled
  expect(tr.stats.tiles).toBeLessThan(700);
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  await page.screenshot({ path: info.outputPath('07-following-the-train.png') });
  // clicking the train in the scene selects it too
  await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).click();
  await page.getByTestId('dock').getByRole('button', { name: 'Close panel' }).click();
  const pt = await page.evaluate(() => {
    const c = window.__world.sim.train().cars[1];
    return window.__world.api.project(c.x, c.y + 2.5, c.z);
  });
  await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('#train-title')).toBeVisible();
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  expect(errors).toEqual([]);
});

test('phone (Pixel 7 emulation, touch): station and train inspectors in the bottom sheet', async ({ page, isMobile }, info) => {
  test.skip(!isMobile, 'phone only');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshHome(page);
  await toStation(page, 'Eleport Station', true);
  await expect(page.getByTestId('station-status')).toBeVisible();
  await expect(page.getByTestId('departures').locator('li').first()).toBeVisible();
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.screenshot({ path: info.outputPath('p-station.png') });
  // collapse the sheet to see the world, then bring it back
  const h0 = (await page.locator('.stage').boundingBox()).height;
  await page.getByTestId('sheet-handle').tap();
  await expect(page.getByTestId('dock')).toHaveAttribute('data-sheet', 'peek');
  await page.waitForTimeout(400);
  expect((await page.locator('.stage').boundingBox()).height).toBeGreaterThan(h0 + 150);
  await expect(page.getByTestId('mini-chart')).toBeVisible();
  await page.getByTestId('sheet-handle').tap();
  await page.getByTestId('follow-train').tap();
  await expect(page.getByTestId('train-status')).toBeVisible();
  await expect(page.getByTestId('train-facts')).toContainText('Going to');
  await expect(page.locator('.follow-badge')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.screenshot({ path: info.outputPath('p-train.png') });
  const t = await page.evaluate(() => {
    const tr = window.__world.sim.train();
    const v = window.__world.view();
    return Math.hypot(v.x - tr.x, v.z - tr.z);
  });
  expect(t).toBeLessThan(200);
  expect(errors).toEqual([]);
});
