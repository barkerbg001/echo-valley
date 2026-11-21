// Geographic model.
//
// Scale: 1 world unit = 1 metre everywhere. The planet is a small sphere of radius PLANET_RADIUS.
// Positions on the globe are latitude/longitude in degrees (lat + north, lon + east).
// Each detailed region is a REGION_SIZE-metre square with its own local east/south frame:
//   local +x = east, local +z = south, origin at the region's (lat, lon), y = metres above sea level.
// Straight-line distance in the tangent plane differs from distance over the curved surface by
// about 0.13 m at the far corner of a 1.6 km tile.
import { REGION_SIZE } from './terrain.js';

export const PLANET_RADIUS = 60000; // metres (circumference ≈ 377 km)
export const DEG = Math.PI / 180;
export const METRES_PER_DEG = PLANET_RADIUS * DEG; // along a meridian
export { REGION_SIZE };

export const clampLat = (lat) => Math.max(-90, Math.min(90, lat));
export const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Unit vector for a lat/lon. y is the polar axis; lon 0 faces +z, lon +90 faces +x. */
export function latLonToVec(lat, lon) {
  const la = lat * DEG;
  const lo = lon * DEG;
  return { x: Math.cos(la) * Math.sin(lo), y: Math.sin(la), z: Math.cos(la) * Math.cos(lo) };
}

export function vecToLatLon(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { lat: Math.asin(Math.max(-1, Math.min(1, v.y / l))) / DEG, lon: Math.atan2(v.x, v.z) / DEG };
}

/** Great-circle distance in metres. */
export function greatCircle(a, b) {
  const p1 = a.lat * DEG;
  const p2 = b.lat * DEG;
  const dp = p2 - p1;
  const dl = (b.lon - a.lon) * DEG;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * PLANET_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

function frame(origin) {
  const la = origin.lat * DEG;
  const lo = origin.lon * DEG;
  return {
    up: { x: Math.cos(la) * Math.sin(lo), y: Math.sin(la), z: Math.cos(la) * Math.cos(lo) },
    east: { x: Math.cos(lo), y: 0, z: -Math.sin(lo) },
    north: { x: -Math.sin(la) * Math.sin(lo), y: Math.cos(la), z: -Math.sin(la) * Math.cos(lo) },
  };
}

/**
 * Region-local metres → lat/lon. `origin` is the region's { lat, lon }. The local frame is the plane
 * tangent to the planet at the origin (a gnomonic projection), so the conversion is exact both ways.
 */
export function localToGeo(origin, x, z) {
  const f = frame(origin);
  const g = vecToLatLon({
    x: f.up.x * PLANET_RADIUS + f.east.x * x - f.north.x * z,
    y: f.up.y * PLANET_RADIUS + f.east.y * x - f.north.y * z,
    z: f.up.z * PLANET_RADIUS + f.east.z * x - f.north.z * z,
  });
  return { lat: g.lat, lon: wrapLon(g.lon) };
}

/** lat/lon → region-local metres (meaningful on the region's side of the planet). */
export function geoToLocal(origin, lat, lon) {
  const f = frame(origin);
  const v = latLonToVec(lat, lon);
  const k = PLANET_RADIUS / (v.x * f.up.x + v.y * f.up.y + v.z * f.up.z);
  const p = { x: v.x * k - f.up.x * PLANET_RADIUS, y: v.y * k - f.up.y * PLANET_RADIUS, z: v.z * k - f.up.z * PLANET_RADIUS };
  return { x: p.x * f.east.x + p.y * f.east.y + p.z * f.east.z, z: -(p.x * f.north.x + p.y * f.north.y + p.z * f.north.z) };
}

/** Local solar-time offset for a longitude, in game seconds (15° = 1 hour), rounded to a tick-friendly minute. */
export function timeZoneOffset(lon) {
  return Math.round(((lon / 360) * 86400) / 60) * 60;
}

/** Sub-solar point for a world-clock time: where it is noon. No axial tilt. */
export function subSolarPoint(worldT) {
  const tod = ((worldT % 86400) + 86400) % 86400;
  return { lat: 0, lon: wrapLon(((43200 - tod) / 86400) * 360) };
}

export function formatLatLon(lat, lon) {
  const f = (v, pos, neg) => `${Math.abs(v).toFixed(3)}°${v >= 0 ? pos : neg}`;
  return `${f(lat, 'N', 'S')} ${f(lon, 'E', 'W')}`;
}

/** Consistent distance units: metres below 1 km, kilometres above. */
export function formatDistance(m) {
  if (!Number.isFinite(m)) return '—';
  if (Math.abs(m) < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
}

export function formatElevation(m) {
  return m >= 0 ? `${Math.round(m)} m above sea level` : `${Math.round(-m)} m below sea level`;
}
