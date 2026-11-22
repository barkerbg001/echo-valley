import { test, expect } from '@playwright/test';
import { trackErrors, freshHome } from './helpers.js';

test('render distance: the setting changes how far full detail is drawn, live and after a reload', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshHome(page);
  await page.getByTestId('home-settings').click();
  await expect(page.getByTestId('render-distance-value')).toContainText('Auto · 1.1 km');
  await page.getByTestId('settings-close').click();
  await page.getByTestId('home-explore').click();
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });
  await page.evaluate(() => {
    const s = window.__world.world.m.settlements.find((q) => q.name === 'Eleport');
    window.__world.land(s.x, s.z, 900);
  });
  const settled = () => page.waitForFunction(() => window.__world.mode === 'surface' && window.__world.stats.ready && window.__world.api?.settled(), null, { timeout: 180000 });
  await settled();
  await page.waitForTimeout(1500);
  const auto = await page.evaluate(() => ({ chunks: window.__world.stats.chunks, tiles: window.__world.stats.tiles }));
  await page.screenshot({ path: info.outputPath('render-distance-auto.png') });

  // change it without leaving the world
  await page.getByTestId('brand').click();
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByTestId('render-distance').fill('6');
  await expect(page.getByTestId('render-distance-value')).toContainText('6 chunks · 2.3 km');
  await page.getByTestId('settings-close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction((n) => window.__world.stats.ready && window.__world.stats.chunks > n, auto.chunks, { timeout: 180000 });
  await page.waitForTimeout(1500);
  const far = await page.evaluate(() => ({ chunks: window.__world.stats.chunks, tiles: window.__world.stats.tiles, cached: window.__world.store.chunks.size, max: window.__world.store.maxChunks }));
  expect(far.chunks).toBeGreaterThanOrEqual(121); // 6 chunks out in every direction
  expect(far.chunks).toBeLessThanOrEqual(far.max);
  await expect(page.getByTestId('chunk-count')).toContainText(`${far.chunks} chunks`);
  await page.screenshot({ path: info.outputPath('render-distance-6.png') });

  // remembered
  await page.evaluate(() => window.__world.save());
  await page.reload();
  await page.getByTestId('home-continue').click();
  await settled();
  expect(await page.evaluate(() => window.__world.stats.chunks)).toBeGreaterThanOrEqual(121);
  // and back to Auto
  await page.getByTestId('brand').click();
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByTestId('render-distance').fill('2');
  await expect(page.getByTestId('render-distance-value')).toContainText('Auto');
  await page.getByTestId('settings-close').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__world.stats.ready && window.__world.stats.chunks < 121, null, { timeout: 180000 });
  expect(await page.evaluate(() => window.__world.stats.chunks)).toBeLessThanOrEqual(100); // detail beyond the Auto radius is dropped again
  expect(errors).toEqual([]);
});

test('sound and chunk loading: clips load after the first click, ambience follows the place, chunks announce themselves', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshHome(page);
  expect(await page.evaluate(() => window.__audio.debug().unlocked)).toBe(false); // nothing before a gesture
  await page.getByTestId('home-settings').click();
  await expect(page.getByTestId('setting-sound')).toBeChecked();
  await expect(page.getByTestId('setting-music')).toBeChecked();
  await page.getByTestId('volume').fill('0.5');
  await page.getByTestId('settings-close').click();
  await page.evaluate(() => window.__audio.ready());
  const a = await page.evaluate(() => window.__audio.debug());
  expect(a.unlocked).toBe(true);
  expect(a.settings.volume).toBe(0.5);
  expect(a.shots).toEqual(expect.arrayContaining(a.have.filter((n) => ['click', 'place', 'descend', 'thunder'].includes(n)))); // every clip that exists is decoded
  expect(a.shots).toContain('click');
  // clips with no generated file are synthesised, so every sound exists
  expect([...a.have, ...a.synth].sort()).toEqual(['car', 'click', 'descend', 'forest', 'music', 'place', 'rain', 'surf', 'thunder', 'town', 'wind']);
  expect(a.shots.sort()).toEqual(['click', 'descend', 'place', 'thunder']);
  expect(a.loops.sort()).toEqual(['car', 'forest', 'rain', 'surf', 'town', 'wind']);
  expect(a.music).toBe(a.have.includes('music') ? 'file' : 'synth');
  expect(a.musicPlaying).toBe(true);
  expect(a.played).toContain('click'); // buttons click

  await page.getByTestId('home-explore').click();
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });
  await page.waitForTimeout(600);
  expect(Object.values(await page.evaluate(() => window.__audio.debug().target)).every((v) => v === 0)).toBe(true); // orbit: no ambience
  const spot = await page.evaluate(() => {
    const { world } = window.__world;
    const s = world.m.settlements.find((q) => q.name === 'Eleport');
    // forest between the town and the sea
    window.__world.land(s.x + 900, s.z + 900, 400);
    return { x: s.x, z: s.z };
  });
  await page.waitForFunction(() => window.__world.mode === 'surface' && window.__world.stats.ready && window.__world.api?.settled(), null, { timeout: 180000 });
  await page.waitForTimeout(800);
  const ground = await page.evaluate(() => ({ ...window.__audio.debug(), biome: window.__world.world.sample(window.__world.view().x, window.__world.view().z).biome }));
  expect(ground.played).toContain('descend');
  expect(ground.target.wind).toBeGreaterThan(0);
  // into town: the town bed comes up
  await page.evaluate((s) => window.__world.api.setView({ x: s.x, z: s.z, dist: 300, az: 0, polar: 1 }), spot);
  await page.waitForFunction(() => window.__audio.debug().target.town > 0.4, null, { timeout: 60000 });
  // travelling shows chunks loading, then the indicator goes away
  await page.evaluate((s) => window.__world.api.setView({ x: s.x + 5000, z: s.z - 4000, dist: 500, az: 0, polar: 1 }), spot);
  await expect(page.getByTestId('chunk-loading')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('chunk-loading')).toContainText(/Loading \d+ chunks?…/);
  await page.screenshot({ path: info.outputPath('chunk-loading.png') });
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 180000 });
  await expect(page.getByTestId('chunk-loading')).toHaveCount(0, { timeout: 20000 });
  // switching sound off silences effects but keeps the setting honest
  await page.getByTestId('brand').click();
  await page.getByRole('button', { name: /Settings/ }).click();
  await page.getByTestId('setting-sound').uncheck();
  await page.getByTestId('setting-music').uncheck();
  await page.getByTestId('settings-close').click();
  expect(await page.evaluate(() => window.__audio.debug().settings)).toMatchObject({ sound: false, music: false });
  expect(errors).toEqual([]);
});
