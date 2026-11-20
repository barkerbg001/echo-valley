import { test, expect } from '@playwright/test';

const SEED = 'maple-green-421';

function trackErrors(page) {
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

async function freshStart(page) {
  await page.goto('/');
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.deleteDatabase('neighbourhood-sim');
    r.onsuccess = r.onerror = r.onblocked = () => res();
  }));
  await page.reload();
  await waitReady(page);
}

async function waitReady(page) {
  await expect(page.getByTestId('clock-time')).toBeVisible({ timeout: 90000 });
  await page.waitForFunction(() => !!window.__nbhd?.sim && !!window.__nbhd.target?.(), null, { timeout: 90000 });
  await page.waitForTimeout(800);
}

async function pause(page) {
  const btn = page.getByTestId('play-pause');
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click();
}

async function speed(page, label) {
  await page.getByRole('button', { name: `Speed ${label}`, exact: true }).click();
}

/** Height of the terrain grid at x,z (test helper for click targets). */
async function groundY(page, x, z) {
  return page.evaluate(([x, z]) => {
    const t = window.__nbhd.sim.world.terrain;
    const N = Math.round(Math.sqrt(t.heights.length));
    return t.heights[Math.round((z + 800) / 10) * N + Math.round((x + 800) / 10)];
  }, [x, z]);
}

/** Camera-only convenience: aim at a world point and return its screen position. */
async function aim(page, x, y, z, zoom = 60) {
  await page.evaluate(([x, z, zoom, y]) => window.__nbhd.focus(x, z, zoom, y), [x, z, zoom, y]);
  await page.waitForFunction(([x, z]) => {
    const t = window.__nbhd.target();
    return Math.hypot(t.x - x, t.z - z) < 3;
  }, [x, z], { timeout: 30000 });
  await page.waitForTimeout(500);
  return page.evaluate(([x, y, z]) => window.__nbhd.project(x, y, z), [x, y, z]);
}

async function openPanel(page, name) {
  const btn = page.locator('.tools button', { hasText: name });
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click();
}

test('regional walkthrough: places, driving, wildlife, boats, storm, eruption, reload', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop walkthrough');
  test.setTimeout(900000);
  const errors = trackErrors(page);
  await freshStart(page);
  await expect(page.getByTestId('seed-label')).toHaveText(`seed: ${SEED}`);
  await page.screenshot({ path: info.outputPath('01-region.png') });

  // 1. Jump between a neighbourhood, the city, wilderness, coast and volcano in one world.
  await pause(page);
  await openPanel(page, 'Places');
  const landmarks = await page.evaluate(() => Object.fromEntries(window.__nbhd.sim.world.landmarks.map((l) => [l.id, l])));
  for (const id of ['n1', 'city', 'forest', 'beach', 'volcano']) {
    await page.getByTestId(`place-${id}`).click();
    await page.waitForFunction(([x, z]) => {
      const t = window.__nbhd.target();
      return Math.hypot(t.x - x, t.z - z) < 20;
    }, [landmarks[id].x, landmarks[id].z], { timeout: 30000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: info.outputPath(`02-place-${id}.png`) });
  }
  expect(await page.evaluate(() => window.__nbhd.sim.seed)).toBe(SEED); // still one world

  // 2. Follow a resident driving from a neighbourhood to the city; close a road on their route.
  const who = await page.evaluate(() => {
    const s = window.__nbhd.sim;
    const c = s.residents
      .filter((r) => r.cityJob && r.drives && r.loc === r.homeId && r.agenda[0]?.activity === 'work')
      .sort((a, b) => a.agenda[0].at - b.agenda[0].at)[0];
    return { id: c.id, name: c.name, work: c.workplaceId, workName: s.places[c.workplaceId].name };
  });
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();
  await openPanel(page, 'People');
  await page.getByPlaceholder('Search by name, role or activity').fill(who.name);
  await page.locator('.roster .person', { hasText: who.name }).first().click();
  await expect(page.locator('#resident-title')).toHaveText(who.name);
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();
  await page.getByRole('button', { name: `Follow ${who.name.split(' ')[0]}` }).click();
  await expect(page.locator('.follow-badge')).toContainText(who.name);
  // press the real pause button the moment they get into the car (avoids racing a short drive)
  await page.evaluate((id) => {
    const tick = () => {
      if (window.__nbhd.sim.byId[id].inVehicle) document.querySelector('[data-testid=play-pause]').click();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, who.id);
  await speed(page, '300×');
  await page.waitForFunction((id) => !!window.__nbhd.sim.byId[id].inVehicle, who.id, { timeout: 300000 });
  await expect(page.getByTestId('play-pause')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('resident-activity')).toContainText('Driving to');
  await page.screenshot({ path: info.outputPath('03-driving.png') });
  const road = await page.evaluate((id) => {
    const s = window.__nbhd.sim;
    const v = s.vehicleById[s.byId[id].inVehicle];
    const keys = v.route.keys.slice(2).filter((k) => k && k.startsWith('rd:'));
    if (!keys.length) return null;
    const e = s.world.roads.edges[keys[keys.length - 1].slice(0, -1)];
    const k = Math.max(1, Math.floor(e.pts.length / 2));
    const m = e.pts[k];
    const p = e.pts[k - 1];
    return { id: e.id, vehicle: v.id, x: (m.x + p.x) / 2, z: (m.z + p.z) / 2 };
  }, who.id);
  if (road) {
    await pause(page);
    await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).click();
    await page.locator('.tools button', { hasText: 'Close path' }).click();
    const pt = await aim(page, road.x, (await groundY(page, road.x, road.z)) + 0.6, road.z, 90);
    await page.mouse.click(pt.x, pt.y);
    await expect(page.locator('.toast')).toContainText('Closed');
    const after = await page.evaluate(([vid, eid]) => {
      const s = window.__nbhd.sim;
      const v = s.vehicleById[vid];
      return { closed: s.closures.has(eid), still: v.route ? v.route.keys.slice(1).map((k) => k && k.slice(0, -1)).includes(eid) : false };
    }, [road.vehicle, road.id]);
    expect(after.closed).toBe(true);
    expect(after.still).toBe(false);
    await page.screenshot({ path: info.outputPath('04-road-closed.png') });
    await page.getByRole('button', { name: 'Done' }).click();
    await page.locator('.inspector').getByRole('button', { name: /^Follow / }).click();
  }
  await speed(page, '60×');
  await page.waitForFunction(([id, work]) => window.__nbhd.sim.byId[id].loc === work, [who.id, who.work], { timeout: 300000 });
  await expect(page.getByTestId('resident-activity')).toContainText(`Working at ${who.workName}`);
  const hist = await page.evaluate((id) => window.__nbhd.sim.byId[id].history.map((h) => h.text).join(' | '), who.id);
  expect(hist).toMatch(/Set off by car.*Parked at.*Arrived at/);
  await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).click();

  // 3. Wildlife and a boat on valid terrain / water.
  await pause(page);
  const deer = await page.evaluate(() => {
    const g = window.__nbhd.sim.animals.find((a) => a.species === 'deer');
    return { id: g.id, x: g.x, z: g.z };
  });
  const dPt = await aim(page, deer.x, (await groundY(page, deer.x, deer.z)) + 1, deer.z, 35);
  await page.mouse.click(dPt.x, dPt.y);
  await expect(page.getByTestId('animal-activity')).toBeVisible();
  await page.screenshot({ path: info.outputPath('05-deer.png') });
  const boat = await page.evaluate(() => {
    const s = window.__nbhd.sim;
    const b = s.vehicles.find((v) => v.kind === 'boat' && v.state === 'sailing') ?? s.vehicles.find((v) => v.kind === 'boat');
    return { x: b.x, z: b.z };
  });
  const bPt = await aim(page, boat.x, 1.4, boat.z, 60);
  await page.mouse.click(bPt.x, bPt.y);
  await expect(page.locator('#vehicle-title')).toBeVisible();
  await page.locator('.inspector').getByRole('button', { name: 'Follow boat' }).click();
  await speed(page, '60×');
  for (let k = 0; k < 6; k++) {
    await page.waitForTimeout(1500);
    const ok = await page.evaluate(() => {
      const s = window.__nbhd.sim;
      const t = s.world.terrain;
      const N = Math.round(Math.sqrt(t.heights.length));
      const h = (x, z) => t.heights[Math.round((z + 800) / 10) * N + Math.round((x + 800) / 10)];
      const boats = s.vehicles.filter((v) => v.kind === 'boat').every((b) => h(b.x, b.z) < -1);
      const land = s.animals.filter((a) => a.species !== 'gull').every((a) => s.animalOk(a.species, a.x, a.z));
      return boats && land;
    });
    expect(ok).toBe(true);
  }
  await page.screenshot({ path: info.outputPath('06-boat.png') });
  await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).click();

  // 4. Trigger a storm and verify a behaviour change.
  await openPanel(page, 'Scenarios');
  const before = await page.evaluate(() => ({ ...window.__nbhd.sim.stats }));
  await page.getByLabel('Storm target').selectOption('n1');
  await page.getByRole('button', { name: /Send a storm/ }).click();
  await expect(page.getByTestId('local-weather')).toContainText(/storm|rain/, { timeout: 60000 });
  await speed(page, '60×');
  await expect.poll(async () => page.evaluate((b) => {
    const s = window.__nbhd.sim;
    const slowed = s.vehicles.some((v) => v.state === 'driving' && /Slowed by (storm|rain)/.test(v.status));
    const sheltering = s.animals.some((a) => a.activity === 'sheltering');
    const skipped = s.stats.weatherSkips + s.stats.weatherEarlyHome > b.weatherSkips + b.weatherEarlyHome;
    return slowed || sheltering || skipped;
  }, before), { timeout: 240000 }).toBe(true);
  await page.screenshot({ path: info.outputPath('07-storm.png') });

  // 5. Trigger volcanic activity and verify the closure / reroute.
  await page.getByRole('button', { name: /Send a hiker up/ }).click();
  const hikerId = await page.evaluate(() => window.__nbhd.sim.residents.find((r) => r.plan.some((p) => p.id.includes('-hike-')))?.id);
  expect(hikerId).toBeTruthy();
  await page.getByRole('button', { name: /Trigger eruption/ }).click();
  await expect(page.getByTestId('volcano-status')).toContainText('ERUPTING', { timeout: 240000 });
  await expect(page.locator('.ticker')).toContainText('erupting');
  expect(await page.evaluate(() => window.__nbhd.sim.hazards.size)).toBeGreaterThan(0);
  // the hiker never reaches the closed lookout: they switch destination, evacuate or head home
  await expect.poll(async () => page.evaluate((id) => {
    const r = window.__nbhd.sim.byId[id];
    const tgt = r.travel?.target.placeId ?? r.journey?.target.placeId ?? r.waiting?.target.placeId ?? r.loc;
    return tgt !== 'lookout' && r.history.some((h) => /cut off|closure|No open route|Evacuated/.test(h.text));
  }, hikerId), { timeout: 300000 }).toBe(true);
  await page.screenshot({ path: info.outputPath('08-eruption.png') });

  // 6. Reload: world, events and trips resume consistently.
  await pause(page);
  const snapBefore = await page.evaluate(async () => {
    const s = window.__nbhd.sim;
    await window.__nbhd.save();
    const rider = s.residents.find((r) => r.inVehicle);
    return {
      t: s.t, seed: s.seed, volcano: s.volcanoState.status, hazards: s.hazards.size, forced: s.weather.forced.length,
      closures: [...s.closures], rider: rider ? { id: rider.id, v: rider.inVehicle, d: s.vehicleById[rider.inVehicle].d } : null,
    };
  });
  await page.reload();
  await waitReady(page);
  const snapAfter = await page.evaluate((rid) => {
    const s = window.__nbhd.sim;
    const r = rid && s.byId[rid];
    return {
      t: s.t, seed: s.seed, volcano: s.volcanoState.status, hazards: s.hazards.size, forced: s.weather.forced.length,
      closures: [...s.closures], rider: r ? { id: r.id, v: r.inVehicle, d: r.inVehicle ? s.vehicleById[r.inVehicle].d : null } : null,
    };
  }, snapBefore.rider?.id);
  expect(snapAfter.seed).toBe(snapBefore.seed);
  expect(snapAfter.closures).toEqual(snapBefore.closures);
  expect(snapAfter.forced).toBe(snapBefore.forced);
  expect(snapAfter.t).toBeGreaterThanOrEqual(snapBefore.t);
  expect(snapAfter.t - snapBefore.t).toBeLessThan(1800);
  if (snapAfter.t === snapBefore.t) {
    expect(snapAfter.volcano).toBe(snapBefore.volcano);
    expect(snapAfter.hazards).toBe(snapBefore.hazards);
    if (snapBefore.rider) expect(snapAfter.rider).toEqual(snapBefore.rider);
  }
  await page.screenshot({ path: info.outputPath('09-reloaded.png') });
  expect(errors).toEqual([]);
});

test('neighbourhood interventions still work: open a shop and close a footpath', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshStart(page);
  await pause(page);
  const plot = await page.evaluate(() => {
    const s = window.__nbhd.sim;
    const p = s.vacantPlots().find((x) => x.district === 'n1');
    const d = s.world.districts.find((x) => x.id === 'n1');
    return { id: p.id, x: (p.rect.x0 + p.rect.x1) / 2, z: (p.rect.z0 + p.rect.z1) / 2, y: d.baseY + 1 };
  });
  await page.locator('.tools button', { hasText: 'Open shop' }).click();
  const pt = await aim(page, plot.x, plot.y, plot.z, 60);
  await page.mouse.click(pt.x, pt.y);
  await expect(page.getByRole('dialog')).toContainText('Open a shop at');
  await page.getByLabel(/Corner Shop/).check();
  await page.getByRole('button', { name: 'Open this shop' }).click();
  await expect(page.locator('.toast')).toContainText('open for business');
  await page.screenshot({ path: info.outputPath('shop.png') });
  const edge = await page.evaluate(() => {
    const s = window.__nbhd.sim;
    for (let k = 0; k < 20000; k++) {
      s.tick();
      const r = s.residents.find((x) => x.travel && x.travel.edges.slice(x.travel.i + 2).some((e) => e && s.graph.edges[e]?.kind === 'sidewalk'));
      if (r) {
        const id = r.travel.edges.slice(r.travel.i + 2).find((e) => e && s.graph.edges[e]?.kind === 'sidewalk');
        const e = s.graph.edges[id];
        const a = s.graph.nodes[e.a];
        const b = s.graph.nodes[e.b];
        const d = s.world.districts.find((x) => x.id === a.district);
        return { id, rid: r.id, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y: (d?.baseY ?? 0) + 0.45 };
      }
    }
    return null;
  });
  expect(edge).toBeTruthy();
  await page.locator('.tools button', { hasText: 'Close path' }).click();
  const ept = await aim(page, edge.x, edge.y, edge.z, 40);
  await page.mouse.click(ept.x, ept.y);
  await expect(page.locator('.toast')).toContainText('Closed');
  const rerouted = await page.evaluate(([rid, id]) => {
    const s = window.__nbhd.sim;
    const r = s.byId[rid];
    return s.closures.has(id) && (!r.travel || !r.travel.edges.slice(r.travel.i + 1).includes(id));
  }, [edge.rid, edge.id]);
  expect(rerouted).toBe(true);
  await page.screenshot({ path: info.outputPath('footpath.png') });
  expect(errors).toEqual([]);
});

test('phone: core controls on a touch viewport without HUD overlaps', async ({ page, isMobile }, info) => {
  test.skip(!isMobile, 'phone only');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshStart(page);
  const overlaps = async () => page.evaluate(() => {
    const sel = ['.brand', '.tools', '.clock-card', '.status-strip', '.map-dock', '.side-left .panel', '.side-right .panel', '.notice', '.mode-banner', '.follow-badge', '.toast', '.dialog'];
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
  });
  await page.screenshot({ path: info.outputPath('p1-initial.png') });
  expect(await overlaps()).toEqual({ hits: [], overflow: false });
  await page.getByTestId('play-pause').tap();
  await expect(page.getByTestId('play-pause')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Speed 60×', exact: true }).tap();
  await page.locator('.tools button', { hasText: 'Places' }).tap();
  await expect(page.locator('.places-panel')).toBeVisible();
  expect(await overlaps()).toEqual({ hits: [], overflow: false });
  await page.getByTestId('place-city').tap();
  await expect(page.locator('.places-panel')).toHaveCount(0);
  await page.locator('.tools button', { hasText: 'Scenarios' }).tap();
  await page.getByRole('button', { name: /Send a storm/ }).tap();
  await page.getByRole('button', { name: /Trigger eruption/ }).tap();
  await page.screenshot({ path: info.outputPath('p2-scenarios.png') });
  expect(await overlaps()).toEqual({ hits: [], overflow: false });
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).tap();
  await page.locator('.tools button', { hasText: 'People' }).tap();
  await page.locator('.roster .person').nth(3).tap();
  await expect(page.locator('#resident-title')).toBeVisible();
  await page.getByRole('button', { name: /^Follow / }).tap();
  await expect(page.locator('.follow-badge')).toBeVisible();
  await page.screenshot({ path: info.outputPath('p3-follow.png') });
  expect(await overlaps()).toEqual({ hits: [], overflow: false });
  await page.locator('.follow-badge').getByRole('button', { name: 'Stop following' }).tap();
  await page.locator('.side-right').getByRole('button', { name: 'Close panel' }).tap();
  await page.locator('.tools button', { hasText: 'Close path' }).tap();
  await expect(page.locator('.mode-banner')).toBeVisible();
  await page.screenshot({ path: info.outputPath('p4-mode.png') });
  expect(await overlaps()).toEqual({ hits: [], overflow: false });
  await page.getByRole('button', { name: 'Done' }).tap();
  expect(errors).toEqual([]);
});
