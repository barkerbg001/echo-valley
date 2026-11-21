// Place index for search: cities, neighbourhoods, landmarks and named buildings of a region.
import { SHOP_TYPES } from './catalog.js';

const LANDMARK_TYPE = {
  city: ['city', 'City'], suburb: ['neighbourhood', 'Neighbourhood'], quarter: ['neighbourhood', 'City quarter'], coast: ['landmark', 'Coast'],
  wild: ['landmark', 'Wilderness'], volcano: ['landmark', 'Volcano'], park: ['landmark', 'Park'], school: ['landmark', 'School'],
};
const PLOT_TYPE = {
  school: 'School', park: 'Park', hub: 'Taxi rank', civic: 'Town hall', office: 'Workplace', harbour: 'Harbour', lake: 'Lake', lookout: 'Lookout',
  beach: 'Beach', monument: 'Monument', lighthouse: 'Lighthouse', pier: 'Pier', carpark: 'Car park',
};

/** entries: { key, name, type: 'city' | 'neighbourhood' | 'landmark' | 'place' | 'marker', typeLabel, regionId, regionName, x, z, zoom, placeId? } */
export function regionPlaces(world, region) {
  const out = [];
  const seen = new Set();
  const base = { regionId: region.id, regionName: region.name };
  for (const l of world.landmarks) {
    if (l.id === 'region') continue;
    const [type, typeLabel] = LANDMARK_TYPE[l.kind] ?? ['landmark', 'Landmark'];
    out.push({ key: `${region.id}:l:${l.id}`, name: l.name, type, typeLabel: l.kind === 'volcano' && world.volcano?.dormant ? 'Dormant peak' : typeLabel, x: l.x, z: l.z, zoom: l.zoom ?? 300, landmark: l.id, ...base });
    seen.add(l.name);
  }
  for (const p of world.plots) {
    if (p.kind === 'house' || p.kind === 'vacant' || !p.name || seen.has(p.name)) continue;
    if (p.kind === 'carpark' && !p.regional) continue;
    const typeLabel = p.kind === 'shop' ? SHOP_TYPES[p.shopType]?.label ?? 'Shop' : PLOT_TYPE[p.kind] ?? 'Place';
    const x = p.building?.cx ?? p.center?.x ?? (p.rect.x0 + p.rect.x1) / 2;
    const z = p.building?.cz ?? p.center?.z ?? (p.rect.z0 + p.rect.z1) / 2;
    const district = world.districts?.find((d) => d.id === p.district)?.name;
    out.push({ key: `${region.id}:p:${p.id}`, name: p.name, type: ['shop', 'office', 'hub', 'carpark', 'civic'].includes(p.kind) ? 'place' : 'landmark', typeLabel, x, z, zoom: 120, placeId: p.id, district, ...base });
    seen.add(p.name);
  }
  return out;
}

export function markerEntries(placemarks, regions) {
  return placemarks.map((m) => ({
    key: `m:${m.id}`, name: m.name, type: 'marker', typeLabel: 'Your placemark', regionId: m.regionId ?? null,
    regionName: m.regionId ? regions.find((r) => r.id === m.regionId)?.name ?? 'Region' : 'Orbit', x: m.x, z: m.z, lat: m.lat, lon: m.lon, zoom: 140, markerId: m.id,
  }));
}

export function regionEntries(regions) {
  return regions.map((r) => ({ key: `r:${r.id}`, name: r.name, type: 'region', typeLabel: 'Region', regionId: r.id, regionName: r.name, x: 0, z: 0, zoom: null, whole: true }));
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Ranked search. Matches the name first, then the type and region (so "bakery" or "isle" work). */
export function searchPlaces(entries, query, limit = 14) {
  const q = norm(query.trim());
  if (!q) return [];
  const tokens = q.split(/\s+/);
  const scored = [];
  for (const e of entries) {
    const name = norm(e.name);
    const extra = norm(`${e.typeLabel} ${e.regionName ?? ''} ${e.district ?? ''}`);
    let score = 0;
    for (const t of tokens) {
      if (name === t) score += 6;
      else if (name.startsWith(t)) score += 4;
      else if (name.split(/[\s’'-]+/).some((w) => w.startsWith(t))) score += 3;
      else if (name.includes(t)) score += 2;
      else if (extra.split(/\s+/).some((w) => w.startsWith(t))) score += 1;
      else {
        score = 0;
        break;
      }
    }
    if (score) scored.push({ e, score: score + ({ region: 0.6, city: 0.5, neighbourhood: 0.4, marker: 0.45, landmark: 0.3 }[e.type] ?? 0) });
  }
  scored.sort((a, b) => b.score - a.score || (a.e.name < b.e.name ? -1 : 1) || (a.e.regionName < b.e.regionName ? -1 : 1));
  return scored.slice(0, limit).map((s) => s.e);
}
