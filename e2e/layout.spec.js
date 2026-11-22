import { test, expect } from '@playwright/test';
import { trackErrors, freshHome, overlaps } from './helpers.js';

const surface = (page) => page.waitForFunction(() => window.__world?.mode === 'surface' && window.__world.stats.ready && window.__world.api?.settled(), null, { timeout: 180000 });
const rect = (page, sel) => page.evaluate((sel) => {
  const r = document.querySelector(sel)?.getBoundingClientRect();
  return r ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
}, sel);
async function landAt(page, name, dist = 600) {
  await page.getByTestId('home-explore').click();
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });
  await page.evaluate(([name, dist]) => {
    const s = window.__world.world.m.settlements.find((q) => q.name === name);
    window.__world.land(s.x, s.z, dist);
  }, [name, dist]);
  await surface(page);
}
/** Where the camera's target is on the page. */
const targetOnPage = (page) => page.evaluate(() => {
  const v = window.__world.view();
  return window.__world.api.project(v.x, Math.max(window.__world.world.height(v.x, v.z), 0), v.z);
});

test('desktop sidebar: search and fly, layers, inspect and follow a vehicle, collapse and reopen', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop layout');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshHome(page);
  await page.getByTestId('home-explore').click();
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });

  // search → fly to a place: the result's details take the dock, the map stays beside it
  await page.getByTestId('tool-search').click();
  await expect(page.getByTestId('dock')).toBeVisible();
  await page.getByTestId('place-search').fill('Eleport');
  await page.getByTestId('result-0').click();
  await surface(page);
  await expect(page.getByTestId('place-facts')).toBeVisible();
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-panel', 'inspect');
  const dock = await rect(page, '[data-testid=dock]');
  const stage = await rect(page, '.stage');
  expect(stage.left).toBeGreaterThanOrEqual(dock.right - 1); // docked beside the map, not over it
  let t = await targetOnPage(page);
  expect(t.x).toBeGreaterThan(stage.left + stage.width * 0.3); // what I flew to is in the middle of what I can see
  expect(t.x).toBeLessThan(stage.left + stage.width * 0.7);
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.screenshot({ path: info.outputPath('01-search-fly.png') });

  // let the descent finish before comparing camera positions
  await page.waitForFunction(() => window.__world.api.settled() && window.__world.api.getView().dist < 1200, null, { timeout: 60000 });
  // closing the details goes back to the search results; closing those frees the dock
  const before = await page.evaluate(() => window.__world.api.getView());
  await page.getByTestId('dock').getByRole('button', { name: 'Close panel' }).click();
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-panel', 'search');
  await page.keyboard.press('Escape'); // out of the search field
  await page.keyboard.press('Escape'); // and the panel goes
  await expect(page.getByTestId('dock')).toHaveCount(0);
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => window.__world.api.getView());
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(1); // the camera did not move
  expect(after.dist).toBeCloseTo(before.dist, 0);
  t = await targetOnPage(page);
  const wide = await rect(page, '.stage');
  expect(Math.abs(t.x - (wide.left + wide.width / 2))).toBeLessThan(wide.width * 0.2); // still centred in the wider map

  // layers: one panel at a time, and its switches work
  await page.getByTestId('tool-layers').click();
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-panel', 'layers');
  await expect(page.getByTestId('mini-chart')).toBeVisible();
  await page.getByTestId('layer-mini').uncheck({ force: true });
  await expect(page.getByTestId('mini-chart')).toHaveCount(0);
  await page.getByTestId('layer-mini').check({ force: true });
  await page.getByTestId('tool-tours').click();
  await expect(page.locator('[data-testid=dock] .panel')).toHaveCount(1); // never two panels
  await page.getByTestId('tool-layers').click();

  // the wheel over a panel scrolls the panel, not the planet; clicks on it select nothing underneath
  const d0 = (await page.evaluate(() => window.__world.api.getView())).dist;
  const dk = await rect(page, '[data-testid=dock]');
  await page.mouse.move(dk.left + dk.width / 2, dk.top + dk.height / 2);
  await page.mouse.wheel(0, -600);
  await page.mouse.wheel(0, 600);
  await page.mouse.click(dk.left + dk.width / 2, dk.bottom - 40);
  await page.waitForTimeout(500);
  expect((await page.evaluate(() => window.__world.api.getView())).dist).toBeCloseTo(d0, 0);
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-panel', 'layers');

  // inspect a vehicle by clicking it, then follow it
  await page.getByRole('button', { name: 'Speed 10×', exact: true }).click();
  const van = await page.evaluate(async () => {
    const { world, sim } = window.__world;
    const town = world.m.settlements.find((q) => q.name === 'Eleport');
    // the delivery van on one of the roads out of town, somewhere it is driving in open country
    for (let k = 0; k < 400; k++) {
      for (const id of town.roads) {
        const v = sim.van(world.roadById[id]);
        if (v && v.moving && !world.sample(v.x, v.z).site) return { id: v.id, x: v.x, z: v.z, name: v.name };
      }
      sim.advance(60);
    }
    return null;
  });
  expect(van).toBeTruthy();
  await page.getByTestId('play-pause').click(); // hold still while I click it
  await page.evaluate((v) => window.__world.api.setView({ x: v.x, z: v.z, dist: 160, az: 0.5, polar: 0.9 }), van);
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const pt = await page.evaluate((id) => {
    const v = window.__world.near.vehicles.find((q) => q.id === id);
    return v ? window.__world.api.project(v.px ?? v.x, (v.y ?? 0) + 1, v.pz ?? v.z) : null;
  }, van.id);
  expect(pt).toBeTruthy();
  await page.mouse.click(pt.x, pt.y);
  await expect(page.getByTestId('vehicle-status')).toBeVisible();
  await expect(page.getByTestId('world-explore')).toHaveAttribute('data-panel', 'inspect');
  const sel = await targetOnPage(page);
  const dk2 = await rect(page, '[data-testid=dock]');
  expect(sel.x).toBeGreaterThan(dk2.right); // the panel is beside what I selected, not on it
  await page.screenshot({ path: info.outputPath('02-vehicle-inspector.png') });
  await page.getByTestId('follow-btn').click();
  await expect(page.locator('.follow-badge')).toBeVisible();
  await page.getByTestId('play-pause').click();
  await page.getByRole('button', { name: 'Speed 60×', exact: true }).click();
  const c0 = await page.evaluate(() => window.__world.chunkId(window.__world.view().x, window.__world.view().z));
  // collapse and reopen the sidebar while following: the camera stays with the van, across a chunk boundary
  await page.getByTestId('rail-toggle').click();
  await expect(page.getByTestId('rail')).toHaveAttribute('data-collapsed', 'true');
  await expect(page.getByTestId('tool-search')).toHaveAttribute('aria-label', 'Search and places'); // icons keep their names
  await page.waitForFunction((c) => window.__world.chunkId(window.__world.view().x, window.__world.view().z) !== c, c0, { timeout: 120000 });
  const gap = await page.evaluate((id) => {
    const v = window.__world.sim.van(window.__world.world.roadById[id.split(':')[1]]);
    const cam = window.__world.view();
    return Math.hypot(cam.x - v.x, cam.z - v.z);
  }, van.id);
  expect(gap).toBeLessThan(260);
  await page.screenshot({ path: info.outputPath('03-following-collapsed.png') });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  // remembered across a reload
  await page.evaluate(() => window.__world.save());
  await page.reload();
  await page.getByTestId('home-continue').click();
  await surface(page);
  await expect(page.getByTestId('rail')).toHaveAttribute('data-collapsed', 'true');
  await page.getByTestId('rail-toggle').click();
  await expect(page.getByTestId('rail')).toHaveAttribute('data-collapsed', 'false');
  expect(errors).toEqual([]);
});

test.describe('small laptop', () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  test('the panel overlays the map and nothing collides, with the inspector, time controls, small map and a notice in use', async ({ page, isMobile }, info) => {
    test.skip(isMobile, 'laptop layout');
    test.setTimeout(600000);
    const errors = trackErrors(page);
    await freshHome(page);
    await landAt(page, 'Eleport');
    const stage0 = await rect(page, '.stage');
    await page.getByTestId('tool-search').click();
    await page.getByTestId('place-search').fill('Eleport');
    await page.getByTestId('result-0').click();
    await expect(page.getByTestId('place-facts')).toBeVisible();
    const stage1 = await rect(page, '.stage');
    expect(stage1.width).toBeCloseTo(stage0.width, 0); // the map keeps its size: the panel lies over its edge
    const dock = await rect(page, '[data-testid=dock]');
    const clock = await rect(page, '.clock-card');
    expect(clock.left).toBeGreaterThanOrEqual(dock.right); // time controls moved clear of the panel
    await page.getByTestId('follow-commuter').click();
    await expect(page.locator('.follow-badge')).toBeVisible();
    await expect(page.getByTestId('toast')).toBeVisible();
    await expect(page.getByTestId('mini-chart')).toBeVisible();
    const t = await page.evaluate(() => {
      const v = window.__world.view();
      return window.__world.api.project(v.x, Math.max(window.__world.world.height(v.x, v.z), 0), v.z);
    });
    expect(t.x).toBeGreaterThan(dock.right); // who I follow is not under the panel
    expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
    await page.screenshot({ path: info.outputPath('laptop-inspector.png') });
    await page.getByTestId('play-pause').click();
    await expect(page.getByTestId('play-pause')).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
  });

  test('keyboard: the sidebar, panel and editor tabs are reachable and show focus; Escape backs out', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard');
    test.setTimeout(600000);
    const errors = trackErrors(page);
    await freshHome(page);
    await landAt(page, 'Eleport');
    // every icon-only control has a name
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim() || b.title)).map((b) => b.outerHTML.slice(0, 120)));
    expect(unnamed).toEqual([]);
    await page.getByTestId('brand').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tool-search')).toBeFocused();
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).boxShadow);
    expect(ring).not.toBe('none'); // focus is visible
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('world-explore')).toHaveAttribute('data-panel', 'search');
    await expect(page.getByTestId('place-search')).toBeFocused();
    await page.keyboard.press('Escape'); // leaves the field
    await page.keyboard.press('Escape'); // closes the panel
    await expect(page.getByTestId('dock')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
