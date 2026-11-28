// Performance probe: real GPU, production build. Usage: npm run build && npm run preview (in another shell), then
//   node scripts/perf.mjs [url] [--software]
// Prints average fps, draw calls and triangles for orbit, regional overview, street level and the editor
// at each quality setting.
import { chromium } from '@playwright/test';

const software = process.argv.includes('--software'); // SwiftShader: a stand-in for a machine with no usable GPU
const url = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
const browser = await chromium.launch({
  channel: 'chrome', headless: software,
  args: software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : ['--window-size=1366,900'],
});
const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, deviceScaleFactor: 1 });
const sample = async (statsExpr, ms = 5000) => page.evaluate(async ([expr, ms]) => {
  const get = () => (0, eval)(expr);
  const reset = (0, eval)(expr.includes('__editor') ? '() => 0' : 'window.__nbhd.resetStats');
  reset();
  const a = get();
  const t = performance.now();
  await new Promise((r) => setTimeout(r, ms));
  const b = get();
  const frames = expr.includes('__editor') ? b.frames - a.frames : b.frames;
  return { fps: +(frames / ((performance.now() - t) / 1000)).toFixed(1), calls: b.calls, triangles: b.triangles, simMs: +((b.simMs ?? 0) / Math.max(1, frames)).toFixed(2) };
}, [statsExpr, ms]);
const wipe = async () => {
  await page.goto(url);
  await page.evaluate(async () => {
    for (const n of ['uniseed', 'neighbourhood-sim']) await new Promise((res) => {
      const r = indexedDB.deleteDatabase(n);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  });
};
const rows = [];
await wipe();
const info = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), dpr: devicePixelRatio, viewport: [innerWidth, innerHeight], cores: navigator.hardwareConcurrency, ua: navigator.userAgent };
});
console.log(JSON.stringify(info));
for (const quality of ['low', 'medium', 'high']) {
  await page.evaluate((q) => localStorage.setItem('uniseed.settings.v1', JSON.stringify({ quality: q, sensitivity: 1, labels: true, reducedMotion: true })), quality);
  await page.reload();
  await page.getByTestId('home-explore').click();
  await page.waitForFunction(() => window.__nbhd?.view === 'orbit' && !!window.__nbhd.globe);
  await page.waitForTimeout(7000); // texture bake and background indexing finish
  rows.push({ quality, view: 'orbit', ...(await sample('window.__nbhd.stats')) });
  await page.getByTestId('region-marker-coast').click();
  await page.getByTestId('enter-region').click();
  await page.waitForFunction(() => window.__nbhd?.view === 'region' && !!window.__nbhd.camera);
  await page.waitForTimeout(3000);
  rows.push({ quality, view: 'regional overview, 10×', ...(await sample('window.__nbhd.stats')) });
  await page.getByRole('button', { name: 'Speed 1200×', exact: true }).click();
  rows.push({ quality, view: 'regional overview, 1200×', ...(await sample('window.__nbhd.stats')) });
  await page.getByRole('button', { name: 'Speed 10×', exact: true }).click();
  await page.evaluate(() => {
    const c = window.__nbhd.sim.world.landmarks.find((l) => l.id === 'city');
    window.__nbhd.focus(c.x, c.z, 200);
  });
  await page.waitForTimeout(1500);
  await page.getByTestId('tool-street').click();
  await page.keyboard.down('w');
  await page.waitForTimeout(1000);
  rows.push({ quality, view: 'city street level, moving', ...(await sample('window.__nbhd.stats')) });
  await page.keyboard.up('w');
  await page.getByTestId('street-exit').click();
  await page.getByTestId('tool-layers').click();
  for (const l of ['routes', 'activity', 'weather']) await page.getByTestId(`layer-${l}`).check();
  await page.evaluate(() => window.__nbhd.camera.reset());
  await page.waitForTimeout(1500);
  rows.push({ quality, view: 'regional overview + route, activity, weather layers', ...(await sample('window.__nbhd.stats')) });
  await page.goto(url);
  await page.getByTestId('home-create').click();
  await page.getByTestId('map-seed').fill('tidewater-7');
  await page.getByTestId('create-go').click();
  await page.waitForFunction(() => !!window.__editor?.camera());
  await page.waitForTimeout(2500);
  rows.push({ quality, view: 'editor, idle', ...(await sample('window.__editor.stats()')) });
  // editor responsiveness: time a 30-step brush stroke and the rebuild that follows it
  await page.getByTestId('tool-raise').click();
  const stroke = await page.evaluate(async () => {
    const E = window.__editor;
    const p = E.project(300, -300);
    return p;
  });
  const t0 = Date.now();
  await page.mouse.move(stroke.x - 100, stroke.y);
  await page.mouse.down();
  await page.mouse.move(stroke.x + 100, stroke.y, { steps: 30 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__editor.history.undoStack.length === 1);
  const strokeMs = Date.now() - t0;
  const rebuild = await page.evaluate(async () => {
    const mod = window.__editor;
    const t = performance.now();
    mod.history.undo(mod.doc);
    mod.history.redo(mod.doc);
    return performance.now() - t;
  });
  rows.push({ quality, view: 'editor, 30-step brush stroke', strokeMs, undoRedoMs: +rebuild.toFixed(1) });
}
console.table(rows);
await browser.close();
