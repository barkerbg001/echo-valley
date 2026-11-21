import { test, expect } from '@playwright/test';
import { trackErrors, freshHome, waitRegion, waitOrbit, pause, speed, groundY, aim, overlaps } from './helpers.js';

test('explore journey: start screen → orbit → search → fly to a city → street level → follow → layers → placemark → tour → orbit → reload and continue', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop journey');
  test.setTimeout(1200000);
  const errors = trackErrors(page);
  await freshHome(page);

  // --- start screen
  await expect(page.getByRole('heading', { name: 'Uniseed' })).toBeVisible();
  await expect(page.getByTestId('home-continue')).toHaveCount(0); // nothing to resume yet
  for (const id of ['home-explore', 'home-create', 'home-worlds', 'home-settings']) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.locator('.home-scene canvas')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('01-start.png') });

  // settings are remembered
  await page.getByTestId('home-settings').click();
  await page.getByTestId('quality-low').check();
  await page.getByTestId('setting-reduced-motion').check();
  await page.getByTestId('settings-close').click();
  await page.reload();
  await page.getByTestId('home-settings').click();
  await expect(page.getByTestId('quality-low')).toBeChecked();
  await expect(page.getByTestId('setting-reduced-motion')).toBeChecked();
  await page.getByTestId('quality-medium').check();
  await page.getByTestId('setting-reduced-motion').uncheck();
  await page.getByTestId('settings-close').click();

  // --- orbit
  await page.getByTestId('home-explore').click();
  await waitOrbit(page);
  await expect(page.getByTestId('region-marker-coast')).toBeVisible({ timeout: 60000 });
  const planet = await page.evaluate(() => {
    const s = window.__nbhd.session;
    return { name: s.rec.name, regions: s.regions.map((r) => ({ id: r.id, name: r.name, style: r.style, city: r.names.city, volcano: r.names.volcano })) };
  });
  expect(planet.regions.map((r) => r.style)).toEqual(['coastal', 'island', 'valley', 'coastal']);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('02-orbit.png') });
  // orbit camera: drag spins the globe, wheel zooms in
  const v0 = await page.evaluate(() => window.__nbhd.globe.getView());
  await page.mouse.move(683, 430);
  await page.mouse.down();
  await page.mouse.move(560, 400, { steps: 8 });
  await page.mouse.up();
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(900);
  const v1 = await page.evaluate(() => window.__nbhd.globe.getView());
  expect(Math.abs(v1.lon - v0.lon)).toBeGreaterThan(1);
  expect(v1.alt).toBeLessThan(v0.alt);

  // --- search for a city and fly to it
  const coast = planet.regions[0];
  await page.getByTestId('tool-search').click();
  await page.getByTestId('place-search').fill(coast.city);
  const first = page.getByTestId('result-0');
  await expect(first).toContainText(coast.city, { timeout: 60000 });
  await expect(first).toContainText(`City · ${coast.name}`); // type and region tell similar names apart
  await page.screenshot({ path: info.outputPath('03-search.png') });
  await first.click();
  await waitRegion(page);
  expect(await page.evaluate(() => window.__nbhd.regionId)).toBe('coast');
  const city = await page.evaluate(() => window.__nbhd.sim.world.landmarks.find((l) => l.id === 'city'));
  await page.waitForFunction(([x, z]) => {
    const t = window.__nbhd.target();
    return Math.hypot(t.x - x, t.z - z) < 25;
  }, [city.x, city.z], { timeout: 60000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: info.outputPath('04-city.png') });
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();

  // --- street level: the camera only moves along real streets and paths
  await pause(page);
  await page.getByTestId('tool-street').click();
  await expect(page.getByTestId('street-bar')).toBeVisible();
  await page.waitForFunction(() => !!window.__nbhd.camera.street.state());
  const s0 = await page.evaluate(() => window.__nbhd.camera.street.state());
  await page.keyboard.down('w');
  await page.waitForTimeout(2500);
  await page.keyboard.up('w');
  await page.getByTestId('street-forward').click();
  await page.waitForTimeout(1200);
  const walk = await page.evaluate((s0) => {
    const st = window.__nbhd.camera.street.state();
    // distance from the camera to the nearest segment of the street network (footpaths, sidewalks, trails, roads)
    const nav = window.__nbhd.camera.street.nav();
    let best = Infinity;
    const seg = (a, b) => {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((st.x - a.x) * dx + (st.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(st.x - (a.x + dx * t), st.z - (a.z + dz * t)));
    };
    for (const id of nav.ids) for (const e of nav.adj[id]) seg(nav.nodes[id], nav.nodes[e.to]);
    const cam = window.__nbhd.camera.getView().position;
    return { moved: Math.hypot(st.x - s0.x, st.z - s0.z), offNetwork: best, street: st.street, eye: cam[1] };
  }, s0);
  expect(walk.moved).toBeGreaterThan(8);
  expect(walk.offNetwork).toBeLessThan(0.75);
  await expect(page.getByTestId('street-name')).not.toHaveText('');
  await page.screenshot({ path: info.outputPath('05-street.png') });
  await page.getByTestId('street-exit').click();
  await expect(page.getByTestId('street-bar')).toHaveCount(0);
  // bearings: the compass turns with the camera and one press faces north again
  await page.keyboard.down('q');
  await page.waitForTimeout(700);
  await page.keyboard.up('q');
  await expect(page.getByTestId('compass-facing')).not.toHaveText('N');
  await page.getByTestId('compass').click();
  await expect(page.getByTestId('compass-facing')).toHaveText('N', { timeout: 15000 });

  // --- follow a vehicle
  const car = await page.evaluate(() => {
    const s = window.__nbhd.sim;
    for (let k = 0; k < 600 && !s.vehicles.some((v) => v.kind === 'traffic' && v.state === 'driving' && v.route && v.route.length - v.d > 60); k++) s.tick();
    const v = s.vehicles.find((x) => x.kind === 'traffic' && x.state === 'driving' && x.route && x.route.length - x.d > 60);
    return { id: v.id, x: v.x, z: v.z };
  });
  const cPt = await aim(page, car.x, (await groundY(page, car.x, car.z)) + 1, car.z, 45);
  await page.mouse.click(cPt.x, cPt.y);
  await expect(page.locator('#vehicle-title')).toBeVisible();
  await page.locator('.inspector').getByRole('button', { name: /^Follow / }).click();
  await expect(page.locator('.follow-badge')).toBeVisible();
  await speed(page, '10×');
  await page.waitForTimeout(4000);
  const tracking = await page.evaluate((id) => {
    const v = window.__nbhd.sim.vehicleById[id];
    const t = window.__nbhd.target();
    return Math.hypot(t.x - v.x, t.z - v.z);
  }, car.id);
  expect(tracking).toBeLessThan(40);
  await page.screenshot({ path: info.outputPath('06-follow.png') });
  await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).click();
  await page.locator('.side-right').getByRole('button', { name: 'Close panel' }).click();
  await pause(page);

  // --- layers with legends
  await page.getByTestId('tool-layers').click();
  await page.getByTestId('layer-routes').check();
  await expect(page.getByTestId('legend-routes')).toContainText('Taxi route');
  await page.getByTestId('layer-activity').check();
  await expect(page.getByTestId('legend-activity')).toContainText(/Driving: \d+/, { timeout: 30000 });
  await page.getByTestId('layer-terrain').check();
  await expect(page.getByTestId('legend-terrain')).toContainText('170 m+');
  await page.getByTestId('layer-weather').check();
  await expect(page.getByTestId('legend-weather')).toContainText('Storm');
  await page.evaluate(() => window.__nbhd.camera.reset());
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('07-layers.png') });
  await page.getByTestId('layer-terrain').uncheck();
  await page.getByTestId('layer-weather').uncheck();
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();

  // --- ruler and elevation
  await aim(page, city.x, await groundY(page, city.x, city.z), city.z, 420);
  await page.getByTestId('tool-measure').click();
  const A = await page.evaluate(([x, z]) => window.__nbhd.project(x - 100, window.__nbhd.sim.world.districts[0].baseY, z), [city.x, city.z]);
  const B = await page.evaluate(([x, z]) => window.__nbhd.project(x + 100, window.__nbhd.sim.world.districts[0].baseY, z), [city.x, city.z]);
  await page.mouse.click(A.x, A.y);
  await page.mouse.click(B.x, B.y);
  await expect(page.getByTestId('ruler-points')).toHaveText('2');
  const metres = Number((await page.getByTestId('ruler-straight').textContent()).replace(/[^\d.]/g, ''));
  expect(metres).toBeGreaterThan(150);
  expect(metres).toBeLessThan(260);
  await expect(page.getByTestId('ruler-distance')).toContainText(' m');
  await expect(page.getByTestId('ruler-elevation')).toContainText('above sea level');
  await page.screenshot({ path: info.outputPath('08-ruler.png') });
  // --- save a placemark from the measured point
  await page.getByTestId('ruler-save-mark').click();
  await page.getByTestId('placemark-name').fill('Calder lookout');
  await page.getByTestId('prompt-ok').click();
  await expect(page.getByTestId('toast')).toContainText('Calder lookout');
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();
  const marks = await page.evaluate(() => window.__nbhd.session.rec.placemarks.map((m) => ({ name: m.name, regionId: m.regionId, lat: m.lat, lon: m.lon })));
  expect(marks).toHaveLength(1);
  expect(marks[0].regionId).toBe('coast');
  // it is searchable as a marker, can be a favourite and shows up in recents
  await page.getByTestId('tool-search').click();
  await page.getByTestId('place-search').fill('lookout');
  await expect(page.getByTestId('search-results')).toContainText('Your placemark · ' + coast.name);
  await page.getByTestId('search-results').getByRole('button', { name: /Save Calder lookout as a favourite/ }).click();
  await page.getByTestId('place-search').fill('');
  await expect(page.getByTestId('favourites')).toContainText('Calder lookout');
  await expect(page.getByTestId('recents')).toContainText(coast.city);
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();

  // --- tour: orbit → city → coast → volcano; exit part-way
  await page.getByTestId('tool-tours').click();
  await page.getByTestId('tour-default').click();
  await expect(page.getByTestId('tour-bar')).toBeVisible();
  await waitOrbit(page); // the first stop is the planet from orbit
  await page.screenshot({ path: info.outputPath('09-tour-orbit.png') });
  await expect(page.getByTestId('tour-label')).toContainText(coast.city, { timeout: 240000 });
  await waitRegion(page);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('10-tour-city.png') });
  await page.getByTestId('tour-exit').click();
  await expect(page.getByTestId('tour-bar')).toHaveCount(0);
  // a tour of my own: two stops, saved
  await page.getByTestId('tour-add-stop').click();
  await page.evaluate(() => window.__nbhd.camera.focus(window.__nbhd.sim.world.landmarks.find((l) => l.id === 'beach').x, window.__nbhd.sim.world.landmarks.find((l) => l.id === 'beach').z, 240));
  await page.waitForTimeout(2500);
  await page.getByTestId('tour-add-stop').click();
  await expect(page.getByTestId('tour-draft').locator('li')).toHaveCount(2);
  await page.getByTestId('tour-name').fill('Harbour walk');
  await page.getByTestId('tour-save').click();
  await expect(page.locator('.tours-panel')).toContainText('Harbour walk');
  await page.locator('.tours-panel .person', { hasText: 'Harbour walk' }).click();
  await expect(page.getByTestId('tour-bar')).toContainText('1 / 2');
  await expect(page.getByTestId('tour-bar')).toContainText('2 / 2', { timeout: 60000 });
  await page.getByTestId('tour-exit').click();
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();

  // --- back to orbit, then reload and continue
  const regionT = await page.evaluate(() => window.__nbhd.sim.t);
  await page.getByTestId('tool-orbit').click();
  await waitOrbit(page);
  await expect(page.getByTestId('region-card')).toContainText(coast.name);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: info.outputPath('11-back-in-orbit.png') });
  const before = await page.evaluate(async () => {
    await window.__nbhd.save();
    return { clock: window.__nbhd.session.now(), view: window.__nbhd.globe.getView() };
  });
  await page.reload();
  await expect(page.getByTestId('home-continue')).toContainText(planet.name, { timeout: 60000 });
  await page.getByTestId('home-continue').click();
  await waitOrbit(page);
  const after = await page.evaluate(() => ({ clock: window.__nbhd.session.now(), view: window.__nbhd.globe.getView(), marks: window.__nbhd.session.rec.placemarks.length, tours: window.__nbhd.session.rec.tours.length, favs: window.__nbhd.session.rec.favourites.length }));
  expect(after.marks).toBe(1);
  expect(after.tours).toBe(1);
  expect(after.favs).toBe(1);
  expect(after.clock).toBeGreaterThanOrEqual(before.clock - 1);
  expect(Math.abs(after.view.lat - before.view.lat)).toBeLessThan(3);
  expect(Math.abs(after.view.lon - before.view.lon)).toBeLessThan(3);
  // the region kept its state: reopening it resumes where it was, brought up to the world clock
  await page.getByTestId('region-marker-coast').click();
  await page.getByTestId('enter-region').click();
  await waitRegion(page);
  const resumed = await page.evaluate(() => ({ t: window.__nbhd.sim.t, id: window.__nbhd.regionId }));
  expect(resumed.id).toBe('coast');
  expect(resumed.t).toBeGreaterThanOrEqual(regionT);
  expect(resumed.t - regionT).toBeLessThan(6 * 3600);
  // a different kind of place: the volcanic island really is a different region
  await page.getByTestId('tool-search').click();
  await page.getByTestId('place-search').fill(planet.regions[1].volcano);
  await page.getByTestId('result-0').click();
  await page.waitForFunction(() => window.__nbhd.view === 'region' && window.__nbhd.regionId === 'island' && !!window.__nbhd.sim, null, { timeout: 180000 });
  await waitRegion(page);
  expect(await page.evaluate(() => [window.__nbhd.regionId, window.__nbhd.sim.world.style])).toEqual(['island', 'island']);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('12-island-volcano.png') });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  expect(errors).toEqual([]);
});

test('library: the start screen and My Worlds work without 3D graphics', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop');
  const errors = trackErrors(page);
  await freshHome(page);
  await page.goto('/?nowebgl');
  await expect(page.getByTestId('no-webgl')).toContainText('3D graphics couldn’t start');
  await expect(page.getByTestId('home-explore')).toBeDisabled();
  await expect(page.getByTestId('home-worlds')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('no-webgl.png') });
  await page.getByTestId('home-worlds').click();
  await page.getByTestId('new-seed').fill('amber-lane-101');
  await page.getByTestId('new-world').click();
  await expect(page.getByTestId('world-card')).toHaveCount(1);
  await expect(page.getByTestId('world-open')).toBeDisabled();
  await page.getByTestId('world-rename').click();
  await page.getByTestId('rename-input').fill('Amber');
  await page.getByTestId('prompt-ok').click();
  await expect(page.getByTestId('world-card')).toContainText('Amber');
  await page.getByTestId('world-duplicate').click();
  await expect(page.getByTestId('world-card')).toHaveCount(2);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('world-export').first().click()]);
  expect(dl.suggestedFilename()).toMatch(/\.uniseed-world\.json$/);
  // malformed import is refused with a reason and changes nothing
  await page.getByTestId('import-input').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"uniseed-map","version":9}') });
  await expect(page.getByTestId('library-message')).toContainText('newer version');
  await page.getByTestId('import-input').setInputFiles({ name: 'junk.json', mimeType: 'application/json', buffer: Buffer.from('not json at all') });
  await expect(page.getByTestId('library-message')).toContainText('not valid JSON');
  await expect(page.getByTestId('world-card')).toHaveCount(2);
  // delete asks first
  await page.getByTestId('world-delete').first().click();
  await expect(page.getByRole('alertdialog')).toContainText('cannot be undone');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('world-card')).toHaveCount(2);
  await page.getByTestId('world-delete').first().click();
  await page.getByRole('button', { name: 'Delete world' }).click();
  await expect(page.getByTestId('world-card')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('library.png') });
  expect(errors).toEqual([]);
});

test('phone: start screen, orbit and flying down to a region by touch', async ({ page, isMobile }, info) => {
  test.skip(!isMobile, 'phone only');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshHome(page);
  // the menu fits the screen and the planet doesn't cover it
  const menu = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.left >= 0 && r.right <= window.innerWidth + 1;
    };
    return { buttons: [...document.querySelectorAll('.home-btn')].map(vis), overflow: document.documentElement.scrollWidth > window.innerWidth, title: vis(document.querySelector('.home-menu h1')) };
  });
  expect(menu.buttons.every(Boolean)).toBe(true);
  expect(menu.overflow).toBe(false);
  expect(menu.title).toBe(true);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('p-home.png') });
  await page.getByTestId('home-explore').tap();
  await waitOrbit(page);
  await expect(page.getByTestId('region-marker-coast')).toBeVisible({ timeout: 60000 });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.getByTestId('region-marker-coast').tap();
  await expect(page.getByTestId('region-card')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('p-orbit.png') });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.getByTestId('enter-region').tap();
  await waitRegion(page);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('p-region.png') });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  // search, layers and street level by touch
  await page.getByTestId('tool-search').tap();
  await page.getByTestId('place-search').fill('harbour');
  await expect(page.getByTestId('result-0')).toBeVisible({ timeout: 60000 });
  await page.getByTestId('result-0').tap();
  await expect(page.locator('.search-panel')).toHaveCount(0);
  await page.getByTestId('tool-layers').tap();
  await page.getByTestId('layer-routes').check();
  await expect(page.getByTestId('legend-routes')).toBeVisible();
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).tap();
  await page.getByTestId('tool-street').tap();
  await expect(page.getByTestId('street-bar')).toBeVisible();
  await page.waitForFunction(() => !!window.__nbhd.camera.street.state());
  const s0 = await page.evaluate(() => window.__nbhd.camera.street.state());
  for (let k = 0; k < 3; k++) {
    await page.getByTestId('street-forward').tap();
    await page.waitForTimeout(900);
  }
  const s1 = await page.evaluate(() => window.__nbhd.camera.street.state());
  expect(Math.hypot(s1.x - s0.x, s1.z - s0.z)).toBeGreaterThan(5);
  await page.screenshot({ path: info.outputPath('p-street.png') });
  expect(await overlaps(page)).toEqual({ hits: [], overflow: false });
  await page.getByTestId('street-exit').tap();
  await page.getByTestId('tool-orbit').tap();
  await waitOrbit(page);
  expect(errors).toEqual([]);
});
