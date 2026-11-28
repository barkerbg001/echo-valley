// Close-up screenshots of the continuous planet's models at fixed places, camera angles and clock
// times, so two builds can be compared view for view.
// Usage: vite build && vite preview --port 4190 (in another shell), then
//   node scripts/model-shots.mjs <output folder> [url] [--perf] [--uncapped] [--only name,name] [--vehicles kenney|kenney-uniform|procedural]
// --vehicles sets the scene's debugging override for which vehicle models are drawn near the camera.
// --checks clicks a car and a pedestrian (picking), follows the car with the clock running, and reports what happened.
// --first N loads the app N times and reports the time to the first playable surface view (instead of taking shots).
// Every view is found from the world data (seed "uniseed-prime") and the simulation, both of which
// are deterministic, and the clock is paused and set explicitly before each shot. With --perf it
// also samples draw calls, triangles and frame rate on the city street with the clock at 10×.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('-') && !a.startsWith('http') && !['--only', '--vehicles', '--first'].includes(args[args.indexOf(a) - 1])) ?? 'docs/screenshots/models';
const vehicles = args.includes('--vehicles') ? args[args.indexOf('--vehicles') + 1] : null;
const url = args.find((a) => a.startsWith('http')) ?? 'http://localhost:4190';
const perf = args.includes('--perf');
const checks = args.includes('--checks');
const first = args.includes('--first') ? Number(args[args.indexOf('--first') + 1]) : 0;
const uncapped = args.includes('--uncapped'); // no vsync: frame rate then shows headroom rather than the display's 60 Hz
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--window-size=1366,900', ...(uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [])] });
const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
// model files fetched while the script runs: when, and how long each took
const fetched = [];
page.on('requestfinished', async (r) => {
  if (/\/models\//.test(r.url())) fetched.push({ file: r.url().split('/models/')[1], ms: Math.round(r.timing().responseEnd), bytes: (await r.sizes()).responseBodySize });
});
const fresh = async () => {
  await page.goto(url);
  await page.evaluate(async ([vehicles, labels]) => {
    if (vehicles) localStorage.setItem('uniseed.vehicleModels', vehicles);
    else localStorage.removeItem('uniseed.vehicleModels');
    for (const n of ['uniseed', 'neighbourhood-sim']) await new Promise((res) => {
      const r = indexedDB.deleteDatabase(n);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
    localStorage.setItem('uniseed.settings.v1', JSON.stringify({ quality: 'medium', sensitivity: 1, labels, reducedMotion: false, sound: false, music: false }));
  }, [vehicles, checks]);
  await page.reload();
  await page.getByTestId('home-explore').click();
  await page.waitForFunction(() => !!window.__world?.globe, null, { timeout: 120000 });
};
if (first) {
  // time to the first playable view of a town from the globe, a fresh load each time
  const runs = [];
  for (let k = 0; k < first; k++) {
    await fresh();
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const s = window.__world.world.m.settlements.find((q) => q.name === 'Eleport');
      window.__world.land(s.x, s.z, 420);
    });
    await page.waitForFunction(() => document.querySelector('[data-testid=world-explore]').dataset.ready === 'true' && window.__world.mode === 'surface', null, { timeout: 120000 });
    runs.push(await page.evaluate(() => window.__world.stats.firstPlayableMs));
  }
  console.log(JSON.stringify({ firstPlayableMs: runs, modelFilesFetched: fetched.length }));
  await browser.close();
  process.exit(0);
}
await fresh();

// ---- the fixed set of views, computed in the page from the world and the simulation
const views = await page.evaluate(() => {
  const { world, sim } = window.__world;
  const DAY = 86400;
  const S = world.m.settlements;
  const tz = (x) => sim.localTime(x) - sim.t;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  /** World time for a local hour at x on the first dry weekday from day 8. */
  const at = (x, z, hour) => {
    for (let day = 8; day < 40; day++) {
      if (day % 7 >= 5) continue;
      const t = day * DAY + hour * 3600 - tz(x);
      if (sim.weatherAt(x, z, t).state === 'clear' || sim.weatherAt(x, z, t).state === 'overcast') return t;
    }
    return 8 * DAY + hour * 3600 - tz(x);
  };
  const withT = (t, fn) => {
    const keep = sim.t;
    sim.t = t;
    try {
      return fn();
    } finally {
      sim.t = keep;
    }
  };
  /** The busiest spot of a settlement at a time: the agent with the most company within 45 m. */
  const busiest = (s, t, wantCar) => withT(t, () => {
    const near = sim.nearby(s.x, s.z, s.radius);
    const all = [...near.people, ...near.vehicles];
    let best = null;
    for (const p of near.people) {
      if (!p.moving) continue;
      const n = all.filter((q) => dist(p, q) < 45).length + (wantCar ? near.vehicles.filter((q) => dist(p, q) < 40).length * 6 : 0);
      if (!best || n > best.n) best = { n, p };
    }
    return best && { x: best.p.x, z: best.p.z, heading: best.p.heading, n: best.n };
  });
  const out = [];
  const eleport = S.find((s) => s.name === 'Eleport');

  // (a) a city street in the morning rush
  const city = S.filter((s) => s.kind === 'city').sort((a, b) => dist(a, eleport) - dist(b, eleport))[0];
  {
    let best = null;
    for (let h = 8.05; h <= 8.45; h += 0.05) {
      const t = at(city.x, city.z, h);
      const b = busiest(city, t, true);
      if (b && (!best || b.n > best.n)) best = { ...b, t };
    }
    out.push({ name: 'a-city-street', t: best.t, x: best.x, z: best.z, dist: 56, az: best.heading + 0.14, polar: 1.22, place: city.name });
    out.push({ name: 'a2-city-close', t: best.t, x: best.x, z: best.z, dist: 24, az: best.heading + 2.5, polar: 1.3, place: city.name });
    out.push({ name: 'a3-city-offices', t: best.t, x: city.x, z: city.z, dist: 150, az: 0.7, polar: 1.1, place: city.name });
  }
  // (b) a residential street in a town, people walking to school and work
  {
    const t = at(eleport.x, eleport.z, 7.95);
    const plan = sim.plan(eleport.id);
    // a street with houses on it, two blocks out from the centre
    const b = withT(t, () => {
      const near = sim.nearby(eleport.x, eleport.z, eleport.radius);
      let best = null;
      for (const p of near.people) {
        const d = dist(p, eleport);
        if (!p.moving || d < 120 || d > 260) continue;
        const n = near.people.filter((q) => dist(p, q) < 40).length;
        if (!best || n > best.n) best = { n, p };
      }
      return best.p;
    });
    out.push({ name: 'b-town-residential', t, x: b.x, z: b.z, dist: 50, az: b.heading + 0.16, polar: 1.24, place: eleport.name });
    out.push({ name: 'b2-town-house-close', t, x: b.x, z: b.z, dist: 22, az: b.heading - 0.22, polar: 1.34, place: eleport.name });
    const shop = plan.lots[plan.shops[0]];
    out.push({ name: 'b3-town-shops', t: at(eleport.x, eleport.z, 10.4), x: shop.door.x, z: shop.door.z, dist: 42, az: Math.atan2(shop.door.x - shop.x, shop.door.z - shop.z) + 0.5, polar: 1.25, place: eleport.name });
    // (f) the whole town from the middle distance
    out.push({ name: 'f-town-overview', t, x: eleport.x, z: eleport.z, dist: 520, az: 0.5, polar: 0.95, place: eleport.name });
    out.push({ name: 'g-street-level', t, x: eleport.x, z: eleport.z, dist: 80, az: 0.5, polar: 1.1, place: eleport.name, street: true });
  }
  // (c) a rural road with the delivery van on it, well away from either end
  {
    const road = eleport.roads.map((id) => world.roadById[id]).find((r) => S.find((s) => s.id === (r.a === eleport.id ? r.b : r.a))?.name === 'Wrenehaven') ?? world.roadById[eleport.roads[0]];
    const t0 = at(eleport.x, eleport.z, 10);
    for (let t = t0; t < t0 + 4 * 3600; t += 20) {
      const v = sim.van(road, t);
      if (!v || !v.moving || v.progress < 0.3 || v.progress > 0.7) continue;
      out.push({ name: 'c-rural-road-van', t, x: v.x, z: v.z, dist: 30, az: v.heading + 2.3, polar: 1.3, place: road.name });
      out.push({ name: 'c2-rural-road-side', t, x: v.x, z: v.z, dist: 16, az: v.heading + Math.PI / 2, polar: 1.42, place: road.name });
      break;
    }
    // a commuter's car on the same road
    const plan = sim.plan(eleport.id);
    const commuter = plan.residents.find((r) => r.role === 'commuter' && r.road === road.id);
    if (commuter) {
      const day = Math.floor((at(eleport.x, eleport.z, 8) + tz(eleport.x)) / DAY);
      const trip = sim.tripsFor(commuter, day).find((q) => q.mode === 'drive');
      if (trip) {
        const t = trip.dep - tz(eleport.x) + trip.path.dur * 0.5;
        const st = sim.stateOf(commuter, t);
        out.push({ name: 'c3-rural-road-car', t, x: st.x, z: st.z, dist: 20, az: st.heading + 2.5, polar: 1.36, place: road.name });
        out.push({ name: 'c4-rural-road-car-front', t, x: st.x, z: st.z, dist: 13, az: st.heading + 0.55, polar: 1.4, place: road.name });
      }
    }
    // the morning run out of town: the car with the most company on the road, and the first taxi (one car in eight)
    {
      const t0 = at(eleport.x, eleport.z, 7.6);
      let busy = null;
      let taxi = null;
      for (let t = t0; t < t0 + 3600; t += 30) withT(t, () => {
        const cars = sim.nearby(eleport.x, eleport.z, 2600).vehicles.filter((c) => c.kind === 'car' && c.moving && c.road);
        for (const c of cars) {
          const n = cars.filter((q) => dist(c, q) < 90).length;
          if (!busy || n > busy.n) busy = { n, t, x: c.x, z: c.z, heading: c.heading };
          if (!taxi && (c.color >>> 3) % 8 === 0) taxi = { t, x: c.x, z: c.z, heading: c.heading };
        }
      });
      if (busy) out.push({ name: 'c5-road-traffic', t: busy.t, x: busy.x, z: busy.z, dist: 42, az: busy.heading + 2.6, polar: 1.3, place: road.name });
      if (taxi) out.push({ name: 'c6-taxi', t: taxi.t, x: taxi.x, z: taxi.z, dist: 15, az: taxi.heading + 2.3, polar: 1.36, place: road.name });
    }
    // a car turning a corner in town on its way to the road
    {
      const t0 = at(eleport.x, eleport.z, 7.6);
      let turn = null;
      for (let t = t0; t < t0 + 3600 && !turn; t += 2) withT(t, () => {
        for (const c of sim.nearby(eleport.x, eleport.z, eleport.radius).vehicles) {
          if (c.kind !== 'car' || !c.moving || c.road) continue;
          const before = sim.stateOf(sim.resident(c.id), t - 2);
          let d = Math.abs(before.heading - c.heading) % (Math.PI * 2);
          if (d > Math.PI) d = Math.PI * 2 - d;
          if (before.moving && d > 1.2 && d < 1.9) turn = { t: t + 0.4, x: c.x, z: c.z, heading: c.heading };
        }
      });
      if (turn) out.push({ name: 'c7-car-turning', t: turn.t, x: turn.x, z: turn.z, dist: 26, az: turn.heading + 2.4, polar: 1.2, place: eleport.name });
    }
  }
  // (d) the nearest harbour with a boat loop: the pier with the boat moored, then the boat under way
  {
    const ports = S.filter((s) => s.coastal && !s.remote).sort((a, b) => dist(a, eleport) - dist(b, eleport));
    const port = ports.find((s) => sim.plan(s.id).harbour?.route);
    if (port) {
      const h = sim.plan(port.id).harbour;
      sim.boat(sim.plan(port.id));
      const cycle = h.timed.dur + 1500;
      let n = Math.ceil(at(port.x, port.z, 11) / cycle);
      while (sim.weatherAt(h.route[0].x, h.route[0].z, n * cycle).state === 'storm') n++;
      const moored = n * cycle - 300;
      const sea = h.angle; // direction from the town out to sea
      out.push({ name: 'd-harbour-pier', t: moored, x: h.b.x, z: h.b.z, dist: 70, az: Math.PI / 2 - sea + 2.2, polar: 1.22, place: port.name });
      out.push({ name: 'd2-harbour-pier-close', t: moored, x: h.b.x, z: h.b.z, dist: 30, az: Math.PI / 2 - sea + 2.6, polar: 1.3, place: port.name });
      const sailing = n * cycle + 45;
      const b = sim.boat(sim.plan(port.id), sailing);
      out.push({ name: 'd3-boat-under-way', t: sailing, x: b.x, z: b.z, dist: 30, az: b.heading + 2.2, polar: 1.25, place: port.name });
    }
  }
  // (e) wildlife: the nearest herd of each species, on the move
  {
    const herds = sim.herdsNear(eleport.x, eleport.z, 9000).sort((a, b) => dist(a, eleport) - dist(b, eleport));
    for (const sp of ['deer', 'rabbit', 'goat', 'gull']) {
      const h = herds.find((q) => q.species === sp);
      if (!h) continue;
      let t = Math.ceil(at(h.x, h.z, 11) / 1200) * 1200 + 240;
      for (let k = 0; k < 40 && !withT(t, () => sim.herdsNear(h.x, h.z, 600).find((q) => q.id === h.id)?.moving); k++) t += 1200;
      const now = withT(t, () => sim.herdsNear(h.x, h.z, 600).find((q) => q.id === h.id)) ?? h;
      out.push({ name: `e-herd-${sp}`, t, x: now.x, z: now.z, dist: sp === 'deer' ? 26 : sp === 'gull' ? 44 : 18, az: now.heading + 2.3, polar: sp === 'gull' ? 1.42 : 1.28, place: now.id });
    }
  }
  return out;
});

const settle = async () => {
  await page.waitForFunction(() => window.__world.mode === 'surface' && window.__world.stats.ready && window.__world.api.settled(), null, { timeout: 120000 });
  await page.waitForTimeout(900); // chunks finish growing in, shadows and labels catch up
  await page.waitForFunction(() => window.__world.stats.ready, null, { timeout: 120000 });
};

// land once, pause, hide the interface: the pictures are of the world
await page.evaluate((v) => window.__world.land(v.x, v.z, 300), views[0]);
await settle();
if ((await page.getByTestId('play-pause').getAttribute('aria-pressed')) !== 'true') await page.getByTestId('play-pause').click();
const hud = await page.addStyleTag({ content: '.app.world > :not(.canvas-wrap) { visibility: hidden !important; }' });
void hud;

const report = [];
let kitWaited = false;
for (const v of views) {
  if (only && !only.some((o) => v.name.includes(o))) continue;
  await page.evaluate((q) => {
    window.__world.sim.t = q.t;
    window.__world.api.setView({ x: q.x, z: q.z, dist: q.dist, az: q.az, polar: q.polar });
  }, v);
  await settle();
  if (v.street) {
    await page.evaluate(() => document.querySelector('[data-testid=tool-street]').click());
    await page.waitForFunction(() => !!window.__world.api.street.state(), null, { timeout: 20000 });
    await settle();
  }
  // the vehicle kit is fetched the first time a vehicle is close: give it a moment, then let the frame settle
  if (await page.evaluate(() => window.__world.near.vehicles.length > 0)) await page.waitForTimeout(kitWaited ? 150 : 2500);
  kitWaited = true;
  await page.screenshot({ path: join(outDir, `${v.name}.png`) });
  const s = await page.evaluate(() => ({ calls: window.__world.stats.calls, triangles: window.__world.stats.triangles, near: { people: window.__world.near.people.length, vehicles: window.__world.near.vehicles.length, boats: window.__world.near.boats.length, herds: window.__world.near.herds.length } }));
  report.push({ name: v.name, place: v.place, ...s });
  console.log(JSON.stringify(report[report.length - 1]));
  if (v.street) {
    await page.evaluate(() => document.querySelector('[data-testid=tool-street]').click());
    await page.waitForFunction(() => !window.__world.api.street.state(), null, { timeout: 20000 });
  }
}

if (checks) {
  const view = async (name) => {
    const v = views.find((q) => q.name === name);
    await page.evaluate((q) => {
      window.__world.sim.t = q.t;
      window.__world.api.setView({ x: q.x, z: q.z, dist: q.dist, az: q.az, polar: q.polar });
    }, v);
    await settle();
    await page.waitForTimeout(2500);
    return v;
  };
  /** Click the agent nearest the view target and report the name tag that appears. */
  const pick = async (kind) => {
    const at = await page.evaluate((k) => {
      const w = window.__world;
      const v = w.view();
      const list = w.near[k].slice().sort((a, b) => Math.hypot((a.px ?? a.x) - v.x, (a.pz ?? a.z) - v.z) - Math.hypot((b.px ?? b.x) - v.x, (b.pz ?? b.z) - v.z));
      const a = list[0];
      return { id: a.id, name: a.name, ...w.api.project(a.px ?? a.x, (a.y ?? 0) + 1, a.pz ?? a.z) };
    }, kind);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(1200);
    const seen = await page.evaluate((name) => ({ tag: document.querySelector('.tag-person')?.textContent ?? null, panel: document.querySelector('[data-testid=world-explore]').textContent.includes(name) }), at.name);
    return { clicked: at.name, id: at.id, tag: seen.tag, picked: seen.tag === at.name && seen.panel };
  };
  const out = {};
  await view('b2-town-house-close');
  out.pickPerson = await pick('people');
  await page.screenshot({ path: join(outDir, 'check-picked-person.png') });
  await page.keyboard.press('Escape');
  await view('c4-rural-road-car-front');
  out.pickCar = await pick('vehicles');
  await page.screenshot({ path: join(outDir, 'check-picked-car.png') });
  // follow it with the clock running: the camera target should stay on the car while it covers ground
  const before = await page.evaluate((id) => {
    const c = window.__world.near.vehicles.find((q) => q.id === id);
    document.querySelector('[data-testid=follow-btn]')?.click();
    return { x: c.px, z: c.pz, heading: c.heading, follow: !!document.querySelector('[data-testid=follow-btn]') };
  }, out.pickCar.id);
  await page.getByTestId('play-pause').evaluate((b) => b.click());
  await page.waitForTimeout(4000);
  await page.getByTestId('play-pause').evaluate((b) => b.click());
  await page.waitForTimeout(400);
  out.follow = await page.evaluate(([id, b]) => {
    const w = window.__world;
    const c = w.near.vehicles.find((q) => q.id === id);
    const v = w.view();
    const move = [c.px - b.x, c.pz - b.z];
    // the direction the model's nose points (its heading) against the direction it actually moved
    const len = Math.hypot(move[0], move[1]) || 1;
    return { followButton: b.follow, carMoved: +len.toFixed(1), cameraOffCar: +Math.hypot(v.x - c.x, v.z - c.z).toFixed(2), noseAlongTravel: +((Math.sin(c.heading) * move[0] + Math.cos(c.heading) * move[1]) / len).toFixed(3) };
  }, [out.pickCar.id, before]);
  await page.screenshot({ path: join(outDir, 'check-following-car.png') });
  console.log(JSON.stringify({ checks: out, modelFiles: fetched }));
}

if (perf) {
  // the clock running at 10×, on the city street from above and at street level in the town:
  // draw calls, triangles and frames over five seconds, three times each
  for (const v of [views[0], views.find((q) => q.street)]) {
    await page.evaluate((q) => {
      window.__world.sim.t = q.t;
      window.__world.api.setView({ x: q.x, z: q.z, dist: q.dist, az: q.az, polar: q.polar });
    }, v);
    await settle();
    if (v.street) {
      await page.evaluate(() => document.querySelector('[data-testid=tool-street]').click());
      await page.waitForFunction(() => !!window.__world.api.street.state(), null, { timeout: 20000 });
      await settle();
    }
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Speed 10×').click());
    await page.waitForTimeout(3000);
    const runs = [];
    for (let k = 0; k < 3; k++) runs.push(await page.evaluate(async () => {
      let n = 0;
      let calls = 0;
      let tris = 0;
      const t = performance.now();
      await new Promise((res) => {
        const f = () => {
          if (performance.now() - t >= 5000) return res();
          n++;
          calls = Math.max(calls, window.__world.stats.calls);
          tris = Math.max(tris, window.__world.stats.triangles);
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      return { fps: +(n / 5).toFixed(1), frameMs: +(5000 / n).toFixed(2), calls, triangles: tris, people: window.__world.near.people.length, vehicles: window.__world.near.vehicles.length };
    }));
    console.log(JSON.stringify({ perf: `${v.name}${v.street ? ' (street level)' : ''}, medium quality, clock 10×`, runs }));
    await page.getByTestId('play-pause').evaluate((b) => b.click());
    if (v.street) {
      await page.evaluate(() => document.querySelector('[data-testid=tool-street]').click());
      await page.waitForFunction(() => !window.__world.api.street.state(), null, { timeout: 20000 });
    }
  }
}
await browser.close();
