#!/usr/bin/env node
// Uniseed planet generator CLI. Uses exactly the generator the browser uses (src/world/).
//
//   node scripts/generate-world.mjs --seed maple-green-421 --out ./world-output
//   node scripts/generate-world.mjs --seed maple-green-421 --out ./world-output --at 12.5,-40.25 --detail 2 --radius 1
//   node scripts/generate-world.mjs --seed maple-green-421 --out ./world-output --place Elihaven --detail 2
//
//   node scripts/generate-world.mjs --seed uniseed-prime --out ./world-output --place "Eleport Station"
//
// Writes manifest.json (global geography, settlements, roads, rivers, the railway), map.bmp (the whole chart),
// and — with --at / --place — area-<lat>_<lon>-d<detail>.json plus area-….bmp for that location.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildManifest, manifestToJSON, BIOME_NAMES, G } from '../src/world/manifest.js';
import { World } from '../src/world/world.js';
import { describeArea, areaImage } from '../src/world/area.js';
import { fromLatLon, toLatLon, GENERATOR_VERSION } from '../src/world/chart.js';

export function parseArgs(argv) {
  const o = { seed: 'uniseed-prime', out: './world-output', detail: 1, radius: 1 };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    const next = () => argv[++k];
    if (a === '--seed') o.seed = next();
    else if (a === '--out') o.out = next();
    else if (a === '--at') o.at = next().split(',').map(Number);
    else if (a === '--place') o.place = next();
    else if (a === '--detail') o.detail = Number(next());
    else if (a === '--radius') o.radius = Number(next());
    else if (a === '--overlay') o.overlay = next();
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error(`Unknown option ${a}`);
  }
  return o;
}

const COLORS = { ocean: [44, 104, 150], beach: [226, 208, 158], grass: [150, 190, 110], forest: [86, 136, 74], volcanic: [75, 66, 61], urban: [190, 182, 168], water: [79, 156, 192], heath: [170, 172, 112], rock: [130, 120, 108], desert: [214, 190, 130], tundra: [160, 170, 150], snow: [240, 240, 244], ice: [226, 236, 244], farmland: [186, 200, 120] };

/** 24-bit BMP, no dependencies. pixel(x, y) → [r, g, b]. */
export function bmp(width, height, pixel) {
  const row = (width * 3 + 3) & ~3;
  const buf = Buffer.alloc(54 + row * height);
  buf.write('BM');
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = pixel(x, y);
    const o = 54 + (height - 1 - y) * row + x * 3;
    buf[o] = b;
    buf[o + 1] = g;
    buf[o + 2] = r;
  }
  return buf;
}

export function run(argv) {
  const o = parseArgs(argv);
  if (o.help) {
    console.log('Usage: node scripts/generate-world.mjs --seed <seed> --out <dir> [--at <lat>,<lon> | --place <name>] [--detail 0|1|2] [--radius <chunks>] [--overlay <file.json>]');
    return null;
  }
  const t0 = Date.now();
  const manifest = buildManifest(o.seed);
  const overlay = o.overlay ? JSON.parse(fs.readFileSync(o.overlay, 'utf8')) : null;
  const world = new World(manifest, overlay);
  fs.mkdirSync(o.out, { recursive: true });
  const json = manifestToJSON(manifest);
  fs.writeFileSync(path.join(o.out, 'manifest.json'), JSON.stringify(json));
  // whole-chart map: biome colours with relief, roads and settlements drawn on top
  const img = new Uint8Array(G * G * 3);
  for (let k = 0; k < G * G; k++) {
    const c = COLORS[BIOME_NAMES[manifest.coarse.biome[k]]];
    const e = manifest.coarse.elev[k];
    const s = e > 0 ? 0.85 + Math.min(0.3, e / 900) : 1 + Math.max(-0.45, e / 400);
    img.set([c[0] * s, c[1] * s, c[2] * s].map((v) => Math.max(0, Math.min(255, v))), k * 3);
  }
  const dot = (x, z, rgb, r = 0) => {
    const i = Math.floor((x / (G * 768)) * G);
    const j = Math.floor(((z + (G * 768) / 2) / (G * 768)) * G);
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const jj = j + dj;
      if (jj < 0 || jj >= G) continue;
      img.set(rgb, (jj * G + (((i + di) % G) + G) % G) * 3);
    }
  };
  for (const rv of manifest.rivers) for (const p of rv.pts) dot(p.x, p.z, [70, 150, 200]);
  for (const rd of world.roads) for (const p of rd.pts) dot(p.x, p.z, rd.edited ? [230, 30, 120] : [70, 60, 55]);
  for (const p of world.rail?.line.pts ?? []) dot(p.x, p.z, [150, 20, 20]);
  for (const s of manifest.settlements) dot(s.x, s.z, s.remote ? [250, 250, 250] : s.kind === 'city' ? [220, 40, 40] : [240, 130, 40], s.kind === 'city' ? 2 : s.remote ? 0 : 1);
  fs.writeFileSync(path.join(o.out, 'map.bmp'), bmp(G, G, (x, y) => img.subarray((y * G + x) * 3, (y * G + x) * 3 + 3)));
  const report = { seed: manifest.seed, generator: GENERATOR_VERSION, out: path.resolve(o.out), files: ['manifest.json', 'map.bmp'], summary: json.summary, rail: json.summary.rail ? `${json.summary.rail.name}: ${json.summary.rail.stations.join(' – ')}, ${json.summary.rail.km} km, ${json.summary.rail.bridges} bridges, ${json.summary.rail.crossings} level crossings` : 'no railway on this seed', ms: 0 };
  let at = o.at ? fromLatLon(o.at[0], o.at[1]) : null;
  if (o.place) {
    const s = manifest.settlements.find((q) => q.name.toLowerCase() === o.place.toLowerCase() || q.id === o.place) ?? manifest.rail?.stations.find((q) => q.name.toLowerCase() === o.place.toLowerCase() || q.id === o.place);
    if (!s) throw new Error(`No place called "${o.place}" on seed "${manifest.seed}"`);
    at = { x: s.x, z: s.z };
  }
  if (at) {
    const area = describeArea(world, at.x, at.z, { detail: o.detail, radius: o.radius });
    const g = toLatLon(at.x, at.z);
    const stem = `area-${g.lat.toFixed(3)}_${g.lon.toFixed(3)}-d${o.detail}`;
    fs.writeFileSync(path.join(o.out, `${stem}.json`), JSON.stringify(area));
    const pic = areaImage(world, at.x, at.z, o.radius);
    fs.writeFileSync(path.join(o.out, `${stem}.bmp`), bmp(pic.size, pic.size, (x, y) => COLORS[BIOME_NAMES[pic.biome[y * pic.size + x]]].map((c) => Math.max(0, Math.min(255, c * pic.shade[y * pic.size + x])))));
    report.files.push(`${stem}.json`, `${stem}.bmp`);
    report.area = { lat: g.lat, lon: g.lon, chunks: area.chunks.map((c) => c.id), elevation: area.center.elevation, biome: area.center.biome, nearest: area.center.nearest };
  }
  report.ms = Date.now() - t0;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const r = run(process.argv.slice(2));
    if (r) console.log(JSON.stringify(r, null, 2));
  } catch (err) {
    console.error(`generate-world: ${err.message}`);
    process.exit(1);
  }
}
