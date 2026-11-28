// Interface screenshots at three sizes, for before/after comparison.
// Usage: npm run build && npm run preview (another shell), then  node scripts/ui-shots.mjs <out-dir> [url]
// Sizes: desktop 1920×1080, laptop 1280×720, and Chrome's Pixel 7 emulation (412×839 CSS px, touch) — an emulated phone, not a real device.
import fs from 'node:fs';
import path from 'node:path';
import { chromium, devices } from '@playwright/test';

const out = path.resolve(process.argv[2] ?? './ui-shots');
const url = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--window-size=1400,900'] });
const SIZES = [
  ['desktop', { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }],
  ['laptop', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }],
  ['phone', { ...devices['Pixel 7'] }],
];
const log = [];
for (const [name, opts] of SIZES) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const phone = name === 'phone';
  const press = (loc) => (phone ? loc.tap() : loc.click());
  const shot = async (label) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, `${name}-${label}.png`) });
  };
  const step = async (label, fn) => {
    try {
      await fn();
      await shot(label);
    } catch (err) {
      log.push(`${name}-${label}: ${String(err.message).split('\n')[0]}`);
      await page.screenshot({ path: path.join(out, `${name}-${label}-FAILED.png`) }).catch(() => {});
    }
  };
  await page.goto(url);
  await page.evaluate(async () => {
    for (const n of ['uniseed', 'neighbourhood-sim']) await new Promise((res) => {
      const r = indexedDB.deleteDatabase(n);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
    localStorage.clear();
    localStorage.setItem('uniseed.settings.v1', JSON.stringify({ quality: 'medium', sensitivity: 1, labels: true, reducedMotion: true, sound: false, music: false }));
  });
  await page.reload();
  await page.getByTestId('home').waitFor();
  await page.waitForTimeout(2500);
  await shot('01-home');
  const surface = () => page.waitForFunction(() => window.__world?.mode === 'surface' && window.__world.stats.ready && window.__world.api?.settled(), null, { timeout: 120000 });
  await step('02-explore-orbit', async () => {
    await press(page.getByTestId('home-explore'));
    await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });
    await page.waitForTimeout(3500);
  });
  await step('03-explore-search', async () => {
    await press(page.getByTestId('tool-search'));
    await page.getByTestId('place-search').fill('Eleport');
    await page.getByTestId('result-0').waitFor();
  });
  await step('04-explore-town-selected', async () => {
    await press(page.getByTestId('result-0'));
    await surface();
    await page.waitForTimeout(1200);
  });
  await step('05-explore-following', async () => {
    await press(page.getByTestId('follow-commuter'));
    await page.waitForTimeout(600);
    await press(page.getByRole('button', { name: 'Speed 10×', exact: true }));
    await page.waitForFunction(() => /Driving/.test(document.querySelector('[data-testid=resident-activity]')?.textContent ?? ''), null, { timeout: 120000 });
    await page.waitForTimeout(2500);
    await press(page.getByTestId('play-pause'));
  });
  await step('06-explore-street', async () => {
    await page.evaluate(() => {
      const s = window.__world.world.m.settlements.find((q) => q.name === 'Eleport');
      window.__world.api.setView({ x: s.x + 40, z: s.z + 30, dist: 200, az: 0.6, polar: 1 });
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await press(page.getByTestId('tool-street'));
    await page.waitForFunction(() => !!window.__world.api.street.state(), null, { timeout: 30000 });
    await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 60000 });
  });
  await step('07-explore-edit-roads', async () => {
    await press(page.getByTestId('street-exit'));
    await press(page.getByTestId('tool-edit'));
  });
  await page.evaluate(() => window.__world?.save?.());
  await page.goto(url);
  await page.getByTestId('home').waitFor();
  await step('08-library', async () => {
    await press(page.getByTestId('home-worlds'));
    await page.getByTestId('library').waitFor();
  });
  await page.goto(url);
  await page.getByTestId('home').waitFor();
  await step('09-create-dialog', async () => {
    await press(page.getByTestId('home-create'));
    await page.getByTestId('create-dialog').waitFor();
  });
  await step('10-editor', async () => {
    await press(page.getByTestId('create-go'));
    await page.waitForFunction(() => !!window.__editor, null, { timeout: 120000 });
    await page.waitForTimeout(4000);
  });
  await step('11-editor-road-tool', async () => {
    if (await page.getByTestId('dock').getAttribute('data-sheet') === 'peek') await press(page.getByTestId('sheet-handle'));
    await press(page.getByTestId('tab-roads'));
    await press(page.getByTestId('tool-road'));
    if (phone) await press(page.getByTestId('sheet-handle'));
  });
  await step('12-editor-building-selected', async () => {
    await press(page.getByTestId('tool-select'));
    await page.evaluate(() => {
      const d = window.__editor.doc;
      const b = d.buildings?.[0];
      if (b && window.__editor.select) window.__editor.select({ type: 'building', id: b.id });
    });
  });
  await ctx.close();
}
await browser.close();
if (log.length) console.log(`Steps that failed:\n${log.join('\n')}`);
console.log(`Screenshots in ${out}`);
