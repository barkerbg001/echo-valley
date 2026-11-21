// A seeded planet: a low-detail procedural globe plus a handful of detailed, playable regions.
// Pure JS. The globe's land/ocean field is only a backdrop — playable detail lives in the regions.
import { hashString, subRng } from './rng.js';
import { latLonToVec, vecToLatLon, timeZoneOffset, DEG } from './geo.js';
import { DAY, START_TIME } from './constants.js';

export const DEFAULT_PLANET_SEED = 'uniseed-prime';
/** Fallback world clock (week 2, so every time zone has a positive local time). Planets use `planet.startClock`. */
export const WORLD_START = 7 * DAY + START_TIME;

function lattice3(h, ix, iy, iz) {
  let n = h ^ Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

export function noise3(h, x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => lattice3(h, ix + dx, iy + dy, iz + dz);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), sx), L(c(0, 1, 0), c(1, 1, 0), sx), sy),
    L(L(c(0, 0, 1), c(1, 0, 1), sx), L(c(0, 1, 1), c(1, 1, 1), sx), sy),
    sz,
  );
}

export function fbm3(h, x, y, z, octaves = 5) {
  let amp = 1;
  let f = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * (noise3(h + o * 977, x * f, y * f, z * f) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    f *= 2.07;
  }
  return sum / norm;
}

const baseHeight = (h, v, oct = 5) => fbm3(h, v.x * 1.7 + 11, v.y * 1.7 + 5, v.z * 1.7 + 3, oct) * 1.25 + 0.3 * fbm3(h + 71, v.x * 4.5, v.y * 4.5, v.z * 4.5, 3) - 0.06;

/** Elevation in roughly −1…1 for a unit direction; > 0 is land. */
export function planetHeight(planet, v, octaves = 5) {
  let h = baseHeight(planet.hash, v, octaves);
  for (const r of planet.regions) {
    const d = Math.acos(Math.max(-1, Math.min(1, v.x * r.vec.x + v.y * r.vec.y + v.z * r.vec.z))) / DEG;
    if (d > 6) continue;
    const k = Math.exp(-(d * d) / (r.style === 'island' ? 3.2 : 5));
    // lift the ground under each region so it reads as a real place from orbit
    h += (r.style === 'island' ? 0.34 : r.style === 'valley' ? 0.2 : 0.1) * k;
  }
  return h;
}

/** Stylised colour for an elevation/latitude, 0–255 RGB. */
export function planetColor(h, lat, shade = 0) {
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const cl = (t) => Math.max(0, Math.min(1, t));
  let c;
  if (h < 0) c = mix([58, 132, 170], [24, 62, 110], cl(-h / 0.45));
  else if (h < 0.025) c = [226, 208, 158];
  else if (h < 0.2) c = mix([150, 190, 110], [98, 150, 82], cl((h - 0.025) / 0.175));
  else if (h < 0.42) c = mix([98, 150, 82], [150, 132, 98], cl((h - 0.2) / 0.22));
  else c = mix([150, 132, 98], [240, 238, 232], cl((h - 0.42) / 0.2));
  const ice = cl((Math.abs(lat) - 66 - h * 8) / 7);
  if (ice > 0) c = mix(c, [238, 243, 247], ice);
  else if (h > 0 && Math.abs(lat) < 20 && h < 0.2) c = mix(c, [176, 186, 104], cl((20 - Math.abs(lat)) / 40)); // warmer tropics
  const s = 1 + shade;
  return [Math.max(0, Math.min(255, c[0] * s)), Math.max(0, Math.min(255, c[1] * s)), Math.max(0, Math.min(255, c[2] * s))];
}

const NAME_POOL = {
  city: ['Port Calder', 'Kestrel Bay', 'Stonehaven', 'Ember Harbour', 'Saltmarsh', 'Wrenmouth', 'Tollan Quay', 'Harlow Reach'],
  suburbs: ['Maple Green', 'Fernhill', 'Larkspur', 'Oakbrook', 'Willowmere', 'Ashby Vale', 'Thornfield', 'Copperbeech', 'Lindenlea', 'Quillby'],
  volcano: ['Mount Cinder', 'Ashcrown Peak', 'Mount Kael', 'Scoria Dome'],
  mountain: ['Greywether Fell', 'Old Tor', 'Mount Hallow'],
  forest: ['Blackwood Forest', 'Hartwood', 'Fenwick Woods', 'Mossy Hollow'],
  hills: ['Heather Downs', 'Sheepwalk Hills', 'Gorse Ridge', 'Larkrise Common'],
  beach: ['Sandy Cove', 'Shell Beach', 'Gull Strand', 'Silver Sands'],
  riverbeach: ['Otter Strand', 'Willow Shallows'],
  lake: ['Mirror Tarn', 'Heron Pool', 'Reed Lake', 'Glass Mere'],
};

const REGION_PLAN = [
  { key: 'coast', style: 'coastal', label: 'Coast', blurb: 'A harbour city on an open coast, with two neighbourhoods, a beach and a restless volcano inland.' },
  { key: 'island', style: 'island', label: 'Isle', blurb: 'A volcanic island: a port town under a smoking cone, ringed by sea.' },
  { key: 'valley', style: 'valley', label: 'Valley', blurb: 'An inland river valley: a river port between wooded hills and a dormant peak.' },
  { key: 'north', style: 'coastal', label: 'Shore', blurb: 'A quieter northern shore with its own harbour town and wild hills.' },
];

/**
 * Deterministic planet description. Cheap (no regional generation): regions are generated on demand.
 * regions: [{ id, name, style, seed, lat, lon, vec, tz, blurb, names }]
 */
export function createPlanet(seedLike = DEFAULT_PLANET_SEED) {
  const seed = String(seedLike ?? '').trim() || DEFAULT_PLANET_SEED;
  const hash = hashString(`${seed}|planet`);
  const rng = subRng(seed, 'planet');
  const pools = Object.fromEntries(Object.entries(NAME_POOL).map(([k, v]) => [k, rng.shuffle(v)]));
  const take = (k) => pools[k].shift() ?? NAME_POOL[k][0];
  // candidate sites, scored against the backdrop so coasts sit on coasts and the island in open sea
  const cands = [];
  for (let k = 0; k < 900; k++) {
    const y = rng.float(-0.82, 0.82);
    const a = rng.float(0, Math.PI * 2);
    const v = { x: Math.sqrt(1 - y * y) * Math.sin(a), y, z: Math.sqrt(1 - y * y) * Math.cos(a) };
    cands.push({ v, h: baseHeight(hash, v) });
  }
  const want = { coastal: (h) => Math.abs(h - 0.015) < 0.03, island: (h) => h < -0.2 && h > -0.5, valley: (h) => h > 0.16 && h < 0.4 };
  const regions = [];
  const farEnough = (v, deg) => regions.every((r) => Math.acos(Math.max(-1, Math.min(1, v.x * r.vec.x + v.y * r.vec.y + v.z * r.vec.z))) / DEG > deg);
  for (const plan of REGION_PLAN) {
    const pick = cands.find((c) => want[plan.style](c.h) && farEnough(c.v, 32) && (plan.key !== 'north' || c.v.y > 0.35))
      ?? cands.find((c) => want[plan.style](c.h) && farEnough(c.v, 20))
      ?? cands.find((c) => farEnough(c.v, 20));
    const { lat, lon } = vecToLatLon(pick.v);
    const city = take('city');
    const names = {
      city, suburbs: [take('suburbs'), take('suburbs')], volcano: plan.style === 'valley' ? take('mountain') : take('volcano'),
      forest: take('forest'), hills: take('hills'), beach: plan.style === 'valley' ? take('riverbeach') : take('beach'), lake: take('lake'),
    };
    const base = city.replace(/^(Port|Mount) /, '').split(' ')[0];
    regions.push({
      id: plan.key, style: plan.style, name: `${base} ${plan.label}`, blurb: plan.blurb, seed: `${seed}/${plan.key}`,
      lat: Math.round(lat * 1000) / 1000, lon: Math.round(lon * 1000) / 1000, names,
    });
    const r = regions[regions.length - 1];
    r.vec = latLonToVec(r.lat, r.lon);
    r.tz = timeZoneOffset(r.lon);
  }
  const words = ['Aster', 'Brindle', 'Calyx', 'Dune', 'Elowen', 'Fathom', 'Garnet', 'Halcyon', 'Isolde', 'Juno', 'Kestrel', 'Lumen'];
  const name = seed === DEFAULT_PLANET_SEED ? 'Uniseed Prime' : `Planet ${words[hash % words.length]}`;
  // the world clock starts on a Monday morning (08:30) in the first region, so the tour begins in daylight
  const startClock = 7 * DAY + 8.5 * 3600 - regions[0].tz;
  const planet = { kind: 'planet', seed, hash, name, regions, startClock };
  planet.tour = defaultTour(planet);
  return planet;
}

/** The shipped tour: orbit → a city → its coast → the island volcano. Stops name region landmarks by id. */
export function defaultTour(planet) {
  const coast = planet.regions.find((r) => r.id === 'coast');
  const island = planet.regions.find((r) => r.id === 'island');
  return {
    id: 'default', name: 'First light: city, coast and volcano', builtin: true,
    stops: [
      { label: `${planet.name} from orbit`, view: 'orbit', lat: coast.lat + 14, lon: coast.lon - 22, alt: 2.6, dwell: 5 },
      { label: `${coast.names.city} — the harbour city`, view: 'region', regionId: coast.id, landmark: 'city', zoom: 330, dwell: 7 },
      { label: `${coast.names.beach} — the open coast`, view: 'region', regionId: coast.id, landmark: 'beach', zoom: 260, dwell: 6 },
      { label: `${island.names.volcano} — the island volcano`, view: 'region', regionId: island.id, landmark: 'volcano', zoom: 620, dwell: 7 },
    ],
  };
}

/** Local region time for a world-clock time. */
export const regionTime = (region, worldT) => worldT + (region?.tz ?? 0);
