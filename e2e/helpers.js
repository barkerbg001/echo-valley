import { expect } from '@playwright/test';

export function trackErrors(page) {
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** Wipe every saved world, old-format save and setting, then show the start screen. */
export async function freshHome(page) {
  await page.goto('/');
  await page.evaluate(async () => {
    for (const name of ['uniseed', 'neighbourhood-sim']) {
      await new Promise((res) => {
        const r = indexedDB.deleteDatabase(name);
        r.onsuccess = r.onerror = r.onblocked = () => res();
      });
    }
    localStorage.clear();
  });
  await page.reload();
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 60000 });
}

export async function waitRegion(page) {
  await expect(page.getByTestId('explore')).toHaveAttribute('data-view', 'region', { timeout: 180000 });
  await page.waitForFunction(() => !!window.__nbhd?.sim && !!window.__nbhd.target?.(), null, { timeout: 120000 });
  await expect(page.getByTestId('transition')).toHaveCount(0, { timeout: 120000 });
  await page.waitForTimeout(600);
}

export async function waitOrbit(page) {
  await expect(page.getByTestId('explore')).toHaveAttribute('data-view', 'orbit', { timeout: 180000 });
  await page.waitForFunction(() => !!window.__nbhd?.globe, null, { timeout: 120000 });
  await expect(page.getByTestId('transition')).toHaveCount(0, { timeout: 120000 });
}

export async function pause(page) {
  const btn = page.getByTestId('play-pause');
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click();
}

export async function speed(page, label) {
  await page.getByRole('button', { name: `Speed ${label}`, exact: true }).click();
}

/** Height of the terrain grid at x,z in the open region. */
export async function groundY(page, x, z) {
  return page.evaluate(([x, z]) => {
    const t = window.__nbhd.sim.world.terrain;
    const N = Math.round(Math.sqrt(t.heights.length));
    return t.heights[Math.round((z + 800) / 10) * N + Math.round((x + 800) / 10)];
  }, [x, z]);
}

/** Camera-only convenience: aim at a world point and return its screen position. */
export async function aim(page, x, y, z, zoom = 60) {
  await page.evaluate(([x, z, zoom, y]) => window.__nbhd.focus(x, z, zoom, y), [x, z, zoom, y]);
  await page.waitForFunction(([x, z]) => {
    const t = window.__nbhd.target();
    return Math.hypot(t.x - x, t.z - z) < 3;
  }, [x, z], { timeout: 30000 });
  await page.waitForTimeout(500);
  return page.evaluate(([x, y, z]) => window.__nbhd.project(x, y, z), [x, y, z]);
}

export async function openPanel(page, name) {
  const btn = page.locator('.tools button', { hasText: name });
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click();
}

/** Create a single generated region from a seed through My Worlds and open it. */
export async function openSeededRegion(page, seed) {
  await freshHome(page);
  await page.getByTestId('home-worlds').click();
  await page.getByTestId('new-kind').selectOption('coastal');
  await page.getByTestId('new-seed').fill(seed);
  await page.getByTestId('new-world').click();
  await expect(page.getByTestId('world-card')).toHaveCount(1);
  await page.getByTestId('world-open').click();
  await waitRegion(page);
}

/** HUD boxes that overlap each other, and whether the page scrolls sideways. */
export async function overlaps(page, extra = []) {
  return page.evaluate((extra) => {
    const sel = ['.brand', '.tools', '.rail', '.dock', '.quick', '.editor-status', '.clock-card', '.status-strip', '.map-dock', '.compass-dock', '.side-left .panel', '.side-right .panel', '.notice', '.mode-banner', '.follow-badge', '.toast', '.dialog', '.tour-bar', '.street-bar', '.region-card', ...extra];
    const boxes = [];
    for (const s of sel) for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width && r.height && st.display !== 'none' && st.visibility !== 'hidden') boxes.push({ s, r });
    }
    const hits = [];
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a].r;
      const B = boxes[b].r;
      if (A.left < B.right - 1 && B.left < A.right - 1 && A.top < B.bottom - 1 && B.top < A.bottom - 1) hits.push(`${boxes[a].s} × ${boxes[b].s}`);
    }
    return { hits, overflow: document.documentElement.scrollWidth > window.innerWidth };
  }, extra);
}

/** One-finger drag through real touch events. */
export async function touchDrag(page, from, to, steps = 8) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let k = 1; k <= steps; k++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * k) / steps, y: from.y + ((to.y - from.y) * k) / steps }] });
    await page.waitForTimeout(40);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
