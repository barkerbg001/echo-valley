// Performance probe for the continuous planet: real GPU, production build.
// Usage: npm run build && npm run preview (in another shell), then
//   node scripts/perf-world.mjs [url] [--software] [--quality low|medium|high]
// For each quality setting it lands on the default world's Eleport coast, then flies the camera
// along the Eleport–Wrenehaven road (7.3 km, 23 chunks) at 60 m/s while terrain and chunks stream in,
// and finally returns to orbit. It prints time to first playable view, frame rate and frame-time
// spikes while streaming, and how many tiles and chunks are active and cached afterwards.
import { chromium } from '@playwright/test';

const software = process.argv.includes('--software'); // SwiftShader: a stand-in for a machine with no usable GPU
const url = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:4173';
const only = process.argv.includes('--quality') ? [process.argv[process.argv.indexOf('--quality') + 1]] : ['low', 'medium', 'high'];
const SEED = 'uniseed-prime';
const FROM = 'Eleport';
const TO = 'Wrenehaven';
const SPEED = 60; // m/s over the ground
const SECONDS = 45;

const browser = await chromium.launch({
  channel: 'chrome', headless: software,
  args: software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : ['--window-size=1366,900'],
});
const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, deviceScaleFactor: 1 });
await page.goto(url);
const info = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL), dpr: devicePixelRatio, viewport: [innerWidth, innerHeight], cores: navigator.hardwareConcurrency, ua: navigator.userAgent };
});
console.log(JSON.stringify({ seed: SEED, route: `${FROM} → ${TO}`, speed: SPEED, seconds: SECONDS, ...info }));

const rows = [];
for (const quality of only) {
  await page.goto(url);
  await page.evaluate(async (q) => {
    for (const n of ['uniseed', 'neighbourhood-sim']) await new Promise((res) => {
      const r = indexedDB.deleteDatabase(n);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
    localStorage.setItem('uniseed.settings.v1', JSON.stringify({ quality: q, sensitivity: 1, labels: true, reducedMotion: true }));
  }, quality);
  await page.reload();
  const t0 = Date.now();
  await page.getByTestId('home-explore').click();
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });
  const worldReadyMs = Date.now() - t0;
  await page.waitForTimeout(4000);
  const orbitFps = await page.evaluate(async () => {
    let n = 0;
    const t = performance.now();
    await new Promise((res) => {
      const f = () => (performance.now() - t < 3000 ? (n++, requestAnimationFrame(f)) : res());
      requestAnimationFrame(f);
    });
    return +(n / 3).toFixed(1);
  });

  // land beside the first town, by coordinate
  const route = await page.evaluate(([from, to]) => {
    const { world } = window.__world;
    const a = world.m.settlements.find((s) => s.name === from);
    const b = world.m.settlements.find((s) => s.name === to);
    const rd = a.roads.map((id) => world.roadById[id]).find((r) => r.a === b.id || r.b === b.id);
    const pts = rd.a === a.id ? rd.pts : [...rd.pts].reverse();
    window.__world.land(a.x, a.z, 420);
    return { pts: pts.map((p) => [p.x, p.z]), start: window.__world.toLatLon(a.x, a.z), length: rd.length };
  }, [FROM, TO]);
  await page.waitForFunction(() => document.querySelector('[data-testid=world-explore]').dataset.ready === 'true' && document.querySelector('[data-testid=world-explore]').dataset.view === 'surface', null, { timeout: 120000 });
  const firstPlayableMs = await page.evaluate(() => window.__world.stats.firstPlayableMs);
  const tFull = Date.now();
  await page.waitForFunction(() => window.__world.stats.ready && window.__world.api.settled(), null, { timeout: 120000 });
  const fullDetailMs = firstPlayableMs + (Date.now() - tFull);

  // travel along the road while everything streams
  const travel = await page.evaluate(async ([pts, speed, seconds]) => {
    const W = 393216;
    const dxw = (a, b) => {
      const d = ((b - a) % W + W) % W;
      return d > W / 2 ? d - W : d;
    };
    const w = window.__world;
    w.resetStats();
    const dts = [];
    const chunksSeen = new Set();
    let peakTiles = 0;
    let peakChunks = 0;
    let peakQueue = 0;
    let seg = 0;
    let along = 0;
    let last = performance.now();
    const t0 = last;
    await new Promise((res) => {
      const f = (now) => {
        const dt = (now - last) / 1000;
        last = now;
        dts.push(dt * 1000);
        along += speed * dt;
        while (seg < pts.length - 2) {
          const l = Math.hypot(dxw(pts[seg][0], pts[seg + 1][0]), pts[seg + 1][1] - pts[seg][1]);
          if (along < l) break;
          along -= l;
          seg++;
        }
        const a = pts[seg];
        const b = pts[seg + 1];
        const ex = dxw(a[0], b[0]);
        const ez = b[1] - a[1];
        const l = Math.hypot(ex, ez) || 1;
        const x = a[0] + (ex / l) * along;
        const z = a[1] + (ez / l) * along;
        w.api.setView({ x, z, dist: 420, az: Math.atan2(-ex / l, -ez / l), polar: 1.0 });
        chunksSeen.add(w.chunkId(x, z));
        peakTiles = Math.max(peakTiles, w.stats.tiles ?? 0);
        peakChunks = Math.max(peakChunks, w.stats.chunks ?? 0);
        peakQueue = Math.max(peakQueue, w.stats.queue ?? 0);
        if (now - t0 < seconds * 1000 && seg < pts.length - 2) requestAnimationFrame(f);
        else res();
      };
      requestAnimationFrame(f);
    });
    dts.shift();
    const sorted = [...dts].sort((p, q) => p - q);
    const pct = (p) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(1);
    const total = dts.reduce((s, v) => s + v, 0);
    return {
      fps: +((dts.length / total) * 1000).toFixed(1), p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: +sorted.at(-1).toFixed(1),
      over33: dts.filter((v) => v > 33.4).length, over50: dts.filter((v) => v > 50).length, frames: dts.length,
      km: +((speed * total) / 1e6).toFixed(2), boundaries: chunksSeen.size - 1, peakTiles, peakChunks, peakQueue, maxBuildMs: +(w.stats.maxBuildMs ?? 0).toFixed(1),
      calls: w.stats.calls, triangles: w.stats.triangles,
    };
  }, [route.pts, SPEED, SECONDS]);
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 120000 });
  const after = await page.evaluate(() => {
    const s = window.__world.stats;
    return { tiles: s.tiles, chunks: s.chunks, cachedTiles: s.cachedTiles, cachedChunks: s.cachedChunks, geometries: s.geometries, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
  });
  await page.getByTestId('tool-orbit').click();
  await page.waitForFunction(() => document.querySelector('[data-testid=world-explore]').dataset.view === 'orbit');
  await page.waitForTimeout(3000);
  const orbit = await page.evaluate(() => ({ cachedTiles: window.__world.store.tiles?.size ?? null, cachedChunks: window.__world.store.chunks?.size ?? null, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }));
  rows.push({ quality, worldReadyMs, orbitFps, firstPlayableMs, fullDetailMs, ...travel, after, orbit });
  console.log(JSON.stringify(rows.at(-1)));
}
console.table(rows.map((r) => ({
  quality: r.quality, 'world ready ms': r.worldReadyMs, 'first playable ms': r.firstPlayableMs, 'full detail ms': r.fullDetailMs, 'orbit fps': r.orbitFps,
  'travel fps': r.fps, 'p95 ms': r.p95, 'p99 ms': r.p99, 'max ms': r.max, '>33ms': r.over33, '>50ms': r.over50, frames: r.frames, km: r.km, boundaries: r.boundaries,
  'peak tiles': r.peakTiles, 'peak chunks': r.peakChunks, 'tiles after': r.after.tiles, 'chunks after': r.after.chunks, 'cached tiles': r.after.cachedTiles, 'cached chunks': r.after.cachedChunks,
})));
await browser.close();
