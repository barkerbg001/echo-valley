import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { trackErrors, freshHome, waitRegion, speed, touchDrag } from './helpers.js';

async function newCoastalMap(page, { name = 'Tidewater', seed = 'tidewater-7', tap = false } = {}) {
  const hit = (id) => (tap ? page.getByTestId(id).tap() : page.getByTestId(id).click());
  await hit('home-create');
  await expect(page.getByTestId('create-dialog')).toBeVisible();
  await page.getByTestId('template-coastal').check();
  await page.getByTestId('map-name').fill(name);
  await page.getByTestId('map-seed').fill(seed);
  await hit('create-go');
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120000 });
  await page.waitForFunction(() => !!window.__editor?.camera(), null, { timeout: 120000 });
  await page.waitForTimeout(1500);
}

/** Aim the editor camera and return screen positions for map points. */
async function look(page, x, z, zoom) {
  await page.waitForFunction(() => !!window.__editor?.camera()?.target(), null, { timeout: 60000 });
  await page.evaluate(([x, z, zoom]) => window.__editor.focus(x, z, zoom), [x, z, zoom]);
  await page.waitForFunction(([x, z]) => {
    const c = window.__editor.camera();
    const t = c.target();
    return Math.hypot(t.x - x, t.z - z) < 2 && c.settled();
  }, [x, z], { timeout: 30000 });
  await page.waitForTimeout(400);
}
const TAB = { raise: 'terrain', lower: 'terrain', smooth: 'terrain', level: 'terrain', paint: 'terrain', sea: 'terrain', road: 'roads', sidewalk: 'roads', trail: 'roads', house: 'objects', office: 'objects', shop: 'objects', school: 'objects', park: 'objects', monument: 'objects', lighthouse: 'objects', pier: 'objects', trees: 'environment', habitat: 'environment', volcano: 'environment', scenario: 'environment' };
/** Open a section of the editor panel (expanding the phone sheet if it is collapsed). */
async function openTab(page, tab, tap = false) {
  const hit = (loc) => (tap ? loc.tap() : loc.click());
  if (!(await page.getByTestId('dock').count())) await hit(page.getByTestId('rail-tools'));
  if ((await page.getByTestId('dock').getAttribute('data-sheet')) === 'peek' && tap) await hit(page.getByTestId('sheet-handle'));
  await hit(page.getByTestId(`tab-${tab}`));
}
/** Choose an editing tool the way a player does: its section first, then the tool. */
async function pickTool(page, id, tap = false) {
  if (TAB[id]) await openTab(page, TAB[id], tap);
  await (tap ? page.getByTestId(`tool-${id}`).tap() : page.getByTestId(`tool-${id}`).click());
  if (tap) await page.waitForTimeout(450); // the sheet folds away and the map takes the space back
}
const at = (page, x, z) => page.evaluate(([x, z]) => window.__editor.project(x, z), [x, z]);
const editorState = (page) => page.evaluate(() => {
  const E = window.__editor;
  return {
    hash: E.hash, paths: E.doc.paths.length, buildings: E.doc.buildings.length, undo: E.history.undoStack.map((o) => o.label), redo: E.history.redoStack.length,
    issues: E.issues.map((i) => ({ id: i.id, level: i.level, text: i.text })),
  };
});

/** A flat, dry strip well away from the starter town: { x, z } is its west end; it runs 340 m east. */
const findStrip = (page) => page.evaluate(() => {
  const E = window.__editor;
  const d = E.doc;
  const cx = d.buildings.reduce((s, b) => s + b.x, 0) / d.buildings.length;
  const cz = d.buildings.reduce((s, b) => s + b.z, 0) / d.buildings.length;
  let best = null;
  for (let x = -700; x <= 360; x += 20) for (let z = -700; z <= 700; z += 20) {
    const pts = [[0, 0], [85, 0], [170, 0], [255, 0], [340, 0], [20, 26], [320, 26], [0, 40], [340, 40]];
    if (pts.some(([a, b]) => Math.hypot(x + a - cx, z + b - cz) < 520)) continue;
    const hs = pts.map(([a, b]) => E.height(x + a, z + b));
    if (hs.some((h) => h < 3)) continue;
    const rough = Math.max(...hs) - Math.min(...hs);
    if (!best || rough < best.rough) best = { x, z, rough };
  }
  return best;
});

test('creator journey: create → edit terrain → road → home and workplace → fix a disconnected route → undo/redo → playtest → save → export → import → reopen', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop journey');
  test.setTimeout(1500000);
  const errors = trackErrors(page);
  await freshHome(page);
  await newCoastalMap(page);
  let st = await editorState(page);
  expect(st.buildings).toBeGreaterThan(15); // the coastal template starts with a small town
  expect(st.issues.filter((i) => i.level === 'error')).toEqual([]);
  await openTab(page, 'validation');
  await expect(page.getByTestId('issues-ok')).toBeVisible();
  await page.screenshot({ path: info.outputPath('01-editor.png') });
  const strip = await findStrip(page);
  expect(strip).toBeTruthy();
  const { x, z } = strip;

  // --- terrain: one drag is one undoable stroke
  await look(page, x + 170, z - 150, 420);
  await pickTool(page, 'raise');
  const h0 = await page.evaluate(([x, z]) => window.__editor.height(x, z), [x + 170, z - 150]);
  const p0 = await at(page, x + 120, z - 150);
  const p1 = await at(page, x + 220, z - 150);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: 14 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__editor.history.undoStack.length === 1);
  const h1 = await page.evaluate(([x, z]) => window.__editor.height(x, z), [x + 170, z - 150]);
  expect(h1).toBeGreaterThan(h0 + 1.5);
  st = await editorState(page);
  expect(st.undo).toEqual(['Raise terrain']);
  await pickTool(page, 'smooth');
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: 10 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__editor.history.undoStack.length === 2);
  await page.screenshot({ path: info.outputPath('02-terrain.png') });
  // sea level: the preview reports what would flood before anything changes
  await pickTool(page, 'sea');
  const hashBeforeSea = (await editorState(page)).hash;
  await page.getByTestId('sea-level').fill('6');
  await expect(page.getByTestId('sea-preview')).toContainText(/floods .* ha of land/);
  await expect(page.getByTestId('sea-preview')).toContainText('would flood');
  expect((await editorState(page)).hash).toBe(hashBeforeSea); // preview only
  await page.screenshot({ path: info.outputPath('03-sea-preview.png') });
  await page.getByRole('button', { name: 'Cancel' }).click();

  // --- draw two roads with real clicks: a west street and, across a gap, an east street
  await look(page, x + 170, z + 10, 520);
  await pickTool(page, 'road');
  const drawRoad = async (ax, az, bx, bz) => {
    const n = (await editorState(page)).paths;
    const a = await at(page, ax, az);
    const b = await at(page, bx, bz);
    await page.mouse.click(a.x, a.y);
    await page.mouse.click(b.x, b.y);
    await expect(page.getByTestId('editor-status')).toContainText('2 points');
    await page.keyboard.press('Enter');
    await page.waitForFunction((n) => window.__editor.doc.paths.length === n + 1, n);
    return page.evaluate(() => window.__editor.doc.paths.at(-1));
  };
  const west = await drawRoad(x, z, x + 140, z);
  const east = await drawRoad(x + 200, z, x + 340, z);
  expect([west.kind, east.kind]).toEqual(['road', 'road']);
  // an invalid point is refused with a reason (out in the open sea)
  const sea = await page.evaluate(() => {
    const E = window.__editor;
    for (let k = 0; k < 4000; k++) {
      const a = (k * 2.399) % (Math.PI * 2);
      const r = 300 + (k % 40) * 10;
      const p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
      if (E.height(p.x, p.z) < -4 && Math.abs(p.x) < 700 && Math.abs(p.z) < 700) return p;
    }
    return null;
  });
  expect(sea).toBeTruthy();
  await look(page, sea.x, sea.z, 300);
  const sp = await at(page, sea.x, sea.z);
  await page.mouse.click(sp.x, sp.y);
  await expect(page.getByTestId('editor-status')).toHaveClass(/bad/);
  await expect(page.getByTestId('editor-status')).toContainText('dry land');

  // --- place a home on the west street and a workplace on the east street
  await look(page, x + 170, z + 10, 520);
  await pickTool(page, 'house');
  const hp = await at(page, x + 20, z + 26);
  await page.mouse.click(hp.x, hp.y);
  await page.waitForFunction((n) => window.__editor.doc.buildings.length === n + 1, st.buildings);
  await expect(page.getByTestId('inspect-access')).toContainText('cars can park here');
  await page.getByTestId('inspect-residents').selectOption('3'); // a property the simulation uses
  await pickTool(page, 'office');
  const op = await at(page, x + 320, z + 26);
  await page.mouse.click(op.x, op.y);
  await page.waitForFunction((n) => window.__editor.doc.buildings.length === n + 2, st.buildings);
  await page.getByTestId('inspect-name').fill('Farside Works');
  await page.getByTestId('inspect-jobs').fill('2');
  const placed = await page.evaluate(() => {
    const d = window.__editor.doc;
    const home = d.buildings.at(-2);
    const work = d.buildings.at(-1);
    return { home: { id: home.id, kind: home.kind, rot: home.rot, residents: home.residents }, work: { id: work.id, kind: work.kind, name: work.name, jobs: work.jobs, rot: work.rot } };
  });
  expect(placed.home).toMatchObject({ kind: 'house', residents: 3, rot: 2 }); // turned to face the road to its north
  expect(placed.work).toMatchObject({ kind: 'office', name: 'Farside Works', jobs: 2, rot: 2 });

  // --- the editor sees that neither street joins anything: home and workplace are cut off
  const cut = page.locator('[data-testid=issue][data-issue-id^="island:"]');
  await expect(cut).toHaveCount(2);
  await openTab(page, 'validation');
  await expect(cut.first()).toContainText('Disconnected');
  await expect(page.getByTestId('rail-checks')).toContainText('2'); // the sidebar shows the count wherever you are
  await page.screenshot({ path: info.outputPath('04-disconnected.png') });
  // fix 1, by hand: draw a road across the gap, snapping to the ends of both streets
  await pickTool(page, 'road');
  const ga = await at(page, x + 140, z);
  const gb = await at(page, x + 200, z);
  const beforeLink = (await editorState(page)).paths;
  await page.mouse.click(ga.x, ga.y);
  await expect(page.getByTestId('editor-status')).toContainText('Joined to a junction');
  await page.mouse.click(gb.x, gb.y);
  await page.getByTestId('path-finish').click();
  await page.waitForFunction((n) => window.__editor.doc.paths.length === n + 1, beforeLink);
  const linkId = await page.evaluate(() => window.__editor.doc.paths.at(-1).id);
  // home and workplace now share a street, but the pair is still cut off from the town
  await expect(cut).toHaveCount(1);
  await expect(cut).toContainText('Farside Works');
  await expect(cut).toContainText('cut off from the rest of the map');
  // fix 2, with the suggested fix: connect the new street to the town's roads
  await openTab(page, 'validation');
  await cut.getByTestId('issue-fix').click();
  await expect(cut).toHaveCount(0);
  await expect(page.locator('.issue.error')).toHaveCount(0);
  const linked = await editorState(page);
  expect(linked.undo.slice(-2)).toEqual(['Draw road', 'Connect with a road']);
  await page.evaluate(() => window.__editor.camera().reset());
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('05-connected.png') });

  // --- undo / redo, by button and by keyboard
  await page.getByTestId('undo').click();
  await expect(cut).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(cut).toHaveCount(2);
  expect((await editorState(page)).paths).toBe(beforeLink);
  await page.keyboard.press('Control+Shift+z');
  await expect(cut).toHaveCount(1);
  await page.getByTestId('redo').click();
  await expect(cut).toHaveCount(0);
  const redone = await editorState(page);
  expect(redone.hash).toBe(linked.hash);
  expect(redone.redo).toBe(0);
  await expect(page.getByTestId('save-status')).toContainText('Unsaved');

  // --- playtest a snapshot: a resident drives the new road to the new workplace
  await page.getByTestId('playtest').click();
  await waitRegion(page);
  await expect(page.getByTestId('playtest-bar')).toContainText('Nothing that happens here changes your map');
  await page.getByTestId('tool-commute').click();
  const row = page.locator('[data-testid^="commute-"][data-dest="Farside Works"][data-mode="drive"]').first();
  await expect(row).toBeVisible({ timeout: 30000 });
  await expect(row).toContainText('Drives');
  const who = await page.evaluate(([homeId, workId]) => {
    const s = window.__nbhd.sim;
    const r = s.residents.find((x) => x.workplaceId === workId && x.homeId === homeId && x.drives);
    return r ? { id: r.id, name: r.name, drives: !!r.drives } : null;
  }, [placed.home.id, placed.work.id]);
  expect(who).toMatchObject({ drives: true }); // someone from my new home drives to my new workplace
  await page.getByTestId(`commute-${who.id}`).click();
  await expect(page.locator('.follow-badge')).toBeVisible();
  await page.locator('.side-left').getByRole('button', { name: 'Close panel' }).click();
  // note the moment they are on the road I drew to close the gap
  await page.evaluate(([id, linkId]) => {
    window.__seen = { onLink: false, drove: false };
    const tick = () => {
      const s = window.__nbhd?.sim;
      if (!s) return;
      const v = s.vehicleById[s.byId[id].inVehicle];
      if (v?.route) {
        window.__seen.drove = true;
        const key = v.route.keys[Math.max(0, v._seg ?? 0)];
        if (key && key.startsWith(`re:${linkId}:`)) window.__seen.onLink = true;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [who.id, linkId]);
  await speed(page, '60×');
  await page.waitForFunction((id) => !!window.__nbhd.sim.byId[id].inVehicle, who.id, { timeout: 400000 });
  await expect(page.getByTestId('resident-activity')).toContainText('Driving to Farside Works');
  await page.screenshot({ path: info.outputPath('06-playtest-driving.png') });
  await page.waitForFunction(([id, work]) => window.__nbhd.sim.byId[id].loc === work, [who.id, placed.work.id], { timeout: 400000 });
  expect(await page.evaluate(() => window.__seen)).toEqual({ onLink: true, drove: true });
  await expect(page.getByTestId('resident-activity')).toContainText('Working at Farside Works');
  // make a mess in the playtest: none of it may reach the map
  await page.locator('.tools button', { hasText: 'Scenarios' }).click();
  await page.getByRole('button', { name: /Send a storm/ }).click();
  await page.screenshot({ path: info.outputPath('07-playtest-arrived.png') });

  // --- back to the editor: the map is untouched
  await page.getByTestId('playtest-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('editor-status')).toContainText('exactly as you left it');
  await page.waitForFunction(() => !!window.__editor?.camera()?.target());
  expect((await editorState(page)).hash).toBe(linked.hash);

  // --- more tools, each one undoable operation
  await look(page, x + 170, z + 120, 420);
  const t0 = await at(page, x + 120, z + 120);
  const t1 = await at(page, x + 220, z + 130);
  for (const [tool, label] of [['paint', 'Paint land'], ['habitat', 'Paint habitat'], ['trees', 'Plant trees']]) {
    const n = (await editorState(page)).undo.length;
    await pickTool(page, tool);
    await page.mouse.move(t0.x, t0.y);
    await page.mouse.down();
    await page.mouse.move(t1.x, t1.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction((n) => window.__editor.history.undoStack.length === n + 1, n);
    expect((await editorState(page)).undo.at(-1)).toBe(label);
  }
  await pickTool(page, 'scenario');
  await page.getByTestId('start-weather').selectOption('storm');
  await page.getByTestId('start-day').selectOption('5');
  expect(await page.evaluate(() => window.__editor.doc.settings)).toMatchObject({ weather: 'storm', startDay: 5 });
  await page.getByTestId('start-weather').selectOption('seeded');
  await page.getByTestId('start-day').selectOption('0');
  await page.getByTestId('tool-select').click();
  await page.screenshot({ path: info.outputPath('08-more-edits.png') });

  // --- save, export
  await page.getByTestId('editor-save').click();
  await expect(page.getByTestId('save-status')).toContainText(/^Saved/);
  const savedHash = (await editorState(page)).hash;
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('editor-export').click()]);
  expect(dl.suggestedFilename()).toBe('tidewater.uniseed.json');
  const file = info.outputPath('tidewater.uniseed.json');
  await dl.saveAs(file);
  const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(exported).toMatchObject({ format: 'uniseed-map', version: 1 });
  expect(exported.map.buildings.some((b) => b.name === 'Farside Works')).toBe(true);

  // --- import as a new world, then reopen from My Worlds
  await page.getByTestId('editor-exit').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await page.getByTestId('home-worlds').click();
  await expect(page.getByTestId('world-card')).toHaveCount(1);
  await expect(page.getByTestId('world-card').locator('img.thumb')).toBeVisible();
  await page.getByTestId('import-input').setInputFiles(file);
  await expect(page.getByTestId('library-message')).toContainText('Imported “Tidewater (2)” as a new map');
  await expect(page.getByTestId('world-card')).toHaveCount(2); // the original is still there
  await page.screenshot({ path: info.outputPath('09-my-worlds.png') });
  const imported = page.locator('[data-testid=world-card]', { hasText: 'Tidewater (2)' });
  await imported.getByTestId('world-open').click();
  await waitRegion(page);
  const reopened = await page.evaluate(([homeId, workId]) => {
    const s = window.__nbhd.sim;
    return { custom: !!s.world.custom, residents: s.residents.length, works: s.places[workId]?.name, home: !!s.places[homeId], worker: s.residents.some((r) => r.workplaceId === workId) };
  }, [placed.home.id, placed.work.id]);
  expect(reopened).toMatchObject({ custom: true, works: 'Farside Works', home: true, worker: true });
  expect(reopened.residents).toBeGreaterThan(15);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: info.outputPath('10-reopened.png') });
  // back out, and open the original in the editor again: it is exactly what was saved
  await page.getByTestId('brand').click();
  await page.getByTestId('exit-home').click();
  await expect(page.getByTestId('home')).toBeVisible();
  await expect(page.getByTestId('home-continue')).toContainText('Tidewater (2)');
  await page.getByTestId('home-worlds').click();
  await page.locator('[data-testid=world-card]', { hasText: /^Tidewater(?! \(2\))/ }).first().getByTestId('world-edit').click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120000 });
  await page.waitForFunction(() => !!window.__editor);
  expect((await editorState(page)).hash).toBe(savedHash);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  expect(errors).toEqual([]);
});

test('editor drafts survive a reload, and a volcano scenario can be added to a map', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop');
  test.setTimeout(600000);
  const errors = trackErrors(page);
  await freshHome(page);
  await page.getByTestId('home-create').click();
  await page.getByTestId('template-blank').check();
  await page.getByTestId('map-name').fill('Ashfall');
  await page.getByTestId('map-size').selectOption('1200');
  await page.getByTestId('create-go').click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120000 });
  await page.waitForFunction(() => !!window.__editor?.camera());
  await pickTool(page, 'volcano');
  await page.evaluate(() => window.__editor.focus(250, 250, 700));
  await page.waitForTimeout(2500);
  const vp = await page.evaluate(() => window.__editor.project(250, 250));
  await page.mouse.click(vp.x, vp.y);
  await page.waitForFunction(() => !!window.__editor.doc.volcano);
  await pickTool(page, 'scenario');
  await page.getByTestId('scenario').selectOption('eruption');
  await expect(page.getByTestId('save-status')).toContainText('draft kept', { timeout: 20000 });
  const hash = await page.evaluate(() => window.__editor.hash);
  await page.screenshot({ path: info.outputPath('volcano-map.png') });
  await page.reload();
  await expect(page.getByTestId('draft-note')).toContainText('Ashfall', { timeout: 60000 });
  await page.getByTestId('resume-draft').click();
  await expect(page.getByTestId('editor')).toBeVisible({ timeout: 120000 });
  await page.waitForFunction(() => !!window.__editor);
  expect(await page.evaluate(() => window.__editor.hash)).toBe(hash);
  // the scenario plays: the volcano erupts in the playtest
  await page.getByTestId('playtest').click();
  await waitRegion(page);
  await speed(page, '300×');
  await expect(page.getByTestId('volcano-status')).toContainText('ERUPTING', { timeout: 240000 });
  await page.screenshot({ path: info.outputPath('volcano-playtest.png') });
  await page.getByTestId('playtest-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});

test('phone: the editor works by touch — select, move the camera, place, draw and sculpt', async ({ page, isMobile }, info) => {
  test.skip(!isMobile, 'phone only');
  test.setTimeout(900000);
  const errors = trackErrors(page);
  await freshHome(page);
  await newCoastalMap(page, { tap: true });
  await page.screenshot({ path: info.outputPath('p-editor.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  const canvasBox = await page.evaluate(() => {
    // the part of the canvas not covered by editor panels
    const top = document.querySelector('.stage-top').getBoundingClientRect().bottom;
    const bottom = document.querySelector('.dock').getBoundingClientRect().top; // the sheet starts collapsed to its title
    return { top, bottom, width: window.innerWidth };
  });
  expect(canvasBox.bottom - canvasBox.top).toBeGreaterThan(420); // there is room to work
  const mid = { x: canvasBox.width / 2, y: (canvasBox.top + canvasBox.bottom) / 2 };
  const b = await page.evaluate(() => window.__editor.doc.buildings.find((x) => x.kind === 'shop'));
  const aimAt = async (x, z, zoom = 150) => {
    await page.evaluate(([x, z, zoom]) => window.__editor.focus(x, z, zoom), [x, z, zoom]);
    await page.waitForFunction(() => window.__editor.camera().settled(), null, { timeout: 30000 });
    await page.waitForTimeout(500);
  };
  // camera: a one-finger drag orbits in Select mode
  await aimAt(b.x, b.z);
  const view0 = await page.evaluate(() => window.__editor.camera().getView());
  await touchDrag(page, { x: mid.x - 60, y: mid.y }, { x: mid.x + 60, y: mid.y + 10 });
  await page.waitForTimeout(700);
  const view1 = await page.evaluate(() => window.__editor.camera().getView());
  expect(Math.hypot(view1.position[0] - view0.position[0], view1.position[2] - view0.position[2])).toBeGreaterThan(5);
  // selection: tap a building
  await aimAt(b.x, b.z);
  const bp = await page.evaluate(([x, z]) => window.__editor.project(x, z), [b.x, b.z]);
  await page.touchscreen.tap(bp.x, bp.y - 6);
  await expect(page.getByTestId('inspector')).toBeVisible();
  await expect(page.getByTestId('inspect-name')).toHaveValue(b.name);
  await page.screenshot({ path: info.outputPath('p-select.png') });
  await page.getByTestId('inspector-close').tap();
  // core edit 1: draw a road by tapping, finish with the button
  const spot = await page.evaluate(() => {
    const E = window.__editor;
    const d = E.doc;
    const cx = d.buildings.reduce((s, q) => s + q.x, 0) / d.buildings.length;
    const cz = d.buildings.reduce((s, q) => s + q.z, 0) / d.buildings.length;
    let best = null;
    for (let x = -600; x <= 500; x += 25) for (let z = -600; z <= 600; z += 25) {
      if (Math.hypot(x - cx, z - cz) < 300 || Math.hypot(x - cx, z - cz) > 520) continue;
      const hs = [[0, 0], [40, 0], [80, 0], [40, 26]].map(([a, c]) => E.height(x + a, z + c));
      if (hs.some((h) => h < 3)) continue;
      const rough = Math.max(...hs) - Math.min(...hs);
      if (!best || rough < best.rough) best = { x, z, rough };
    }
    return best;
  });
  await aimAt(spot.x + 40, spot.z + 8, 360);
  const before = await page.evaluate(() => ({ paths: window.__editor.doc.paths.length, buildings: window.__editor.doc.buildings.length }));
  await pickTool(page, 'road', true);
  const a0 = await page.evaluate(([x, z]) => window.__editor.project(x, z), [spot.x, spot.z]);
  const a1 = await page.evaluate(([x, z]) => window.__editor.project(x, z), [spot.x + 80, spot.z]);
  expect(a0.y).toBeGreaterThan(canvasBox.top);
  expect(a1.y).toBeLessThan(canvasBox.bottom);
  await page.touchscreen.tap(a0.x, a0.y);
  await page.touchscreen.tap(a1.x, a1.y);
  await expect(page.getByTestId('editor-status')).toContainText('2 points');
  await page.getByTestId('status-finish').tap(); // the sheet is collapsed; the notice carries the Finish button
  await page.waitForFunction((n) => window.__editor.doc.paths.length === n + 1, before.paths);
  // core edit 2: place a home by tapping; it turns to face the new road
  await pickTool(page, 'house', true);
  const hp = await page.evaluate(([x, z]) => window.__editor.project(x, z), [spot.x + 40, spot.z + 26]);
  await page.touchscreen.tap(hp.x, hp.y);
  await page.waitForFunction((n) => window.__editor.doc.buildings.length === n + 1, before.buildings);
  expect(await page.evaluate(() => window.__editor.world.info.buildings[window.__editor.doc.buildings.at(-1).id].attached)).toBe(true);
  // core edit 3: sculpt with a one-finger drag (the camera stays put while a brush is active)
  await page.getByTestId('inspector-close').tap();
  await aimAt(spot.x + 40, spot.z - 60, 360);
  await pickTool(page, 'raise', true);
  const viewA = await page.evaluate(() => window.__editor.camera().getView());
  const hA = await page.evaluate(([x, z]) => window.__editor.height(x, z), [spot.x + 40, spot.z - 60]);
  const c0 = await page.evaluate(([x, z]) => window.__editor.project(x, z), [spot.x + 20, spot.z - 60]);
  const c1 = await page.evaluate(([x, z]) => window.__editor.project(x, z), [spot.x + 60, spot.z - 60]);
  await touchDrag(page, c0, c1, 10);
  await page.waitForFunction(() => window.__editor.history.undoStack.at(-1)?.label === 'Raise terrain', null, { timeout: 20000 });
  const hB = await page.evaluate(([x, z]) => window.__editor.height(x, z), [spot.x + 40, spot.z - 60]);
  expect(hB).toBeGreaterThan(hA + 0.5);
  const viewB = await page.evaluate(() => window.__editor.camera().getView());
  expect(viewB.position).toEqual(viewA.position);
  await expect(page.locator('.desktop-note')).toContainText('needs a mouse'); // hover previews are flagged as desktop-only
  await page.screenshot({ path: info.outputPath('p-edited.png') });
  // undo, save, playtest and back
  await page.getByTestId('undo').tap();
  expect(await page.evaluate(([x, z]) => window.__editor.height(x, z), [spot.x + 40, spot.z - 60])).toBeCloseTo(hA, 3);
  await page.getByTestId('editor-save').tap();
  await expect(page.getByTestId('save-status')).toContainText(/^Saved/);
  await page.getByTestId('playtest').tap();
  await waitRegion(page);
  await expect(page.getByTestId('playtest-bar')).toBeVisible();
  await page.screenshot({ path: info.outputPath('p-playtest.png') });
  await page.getByTestId('playtest-exit').tap();
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(errors).toEqual([]);
});
