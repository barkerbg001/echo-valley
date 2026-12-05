// What you should hear at a place: plain data in, loop volumes (0–1) out. No Web Audio here, so it runs in tests.
export const LOOPS = ['wind', 'surf', 'rain', 'forest', 'town', 'car', 'festival']; // the festival's loop is set by the game, not by ambientMix
export const SHOTS = ['click', 'descend', 'place', 'thunder', 'splash', 'whoosh', 'knock', 'bubble', 'plop', 'quack', 'peep', 'moo'];

const clamp = (v) => Math.max(0, Math.min(1, v));

/**
 * @param {object} p
 * @param {'orbit'|'surface'} p.mode
 * @param {number} p.dist       camera distance from the ground point it looks at, metres
 * @param {string} p.biome      biome name under the view
 * @param {number} p.town       0–1: how far inside a settlement the view is
 * @param {number} p.water      0–1: how close open water is
 * @param {'clear'|'overcast'|'rain'|'storm'} p.weather
 * @param {number} p.elevation  metres above sea level
 * @param {boolean} p.driving   following someone who is driving
 * @param {boolean} p.night     local night (birds are quiet)
 */
export function ambientMix({ mode = 'surface', dist = 800, biome = 'grass', town = 0, water = 0, weather = 'clear', elevation = 0, driving = false, night = false } = {}) {
  const out = Object.fromEntries(LOOPS.map((k) => [k, 0]));
  if (mode !== 'surface') return out; // orbit is quiet: music only
  // ground sounds fade as you climb; the wind takes over
  const near = clamp(1 - (dist - 150) / 2600);
  const high = clamp((dist - 600) / 5000);
  const exposed = ['rock', 'snow', 'ice', 'tundra', 'heath', 'desert', 'volcanic', 'ocean'].includes(biome) ? 0.25 : 0;
  const storm = weather === 'storm' ? 0.4 : weather === 'rain' ? 0.15 : 0;
  out.wind = clamp(0.16 + high * 0.5 + exposed + clamp(elevation / 900) * 0.25 + storm);
  out.surf = clamp(water * near * 0.9);
  out.rain = weather === 'storm' ? clamp(0.55 + near * 0.45) : weather === 'rain' ? clamp(0.3 + near * 0.4) : 0;
  const wet = out.rain > 0 ? 0.25 : 1;
  out.forest = biome === 'forest' ? clamp(near * (night ? 0.12 : 0.7) * wet) : biome === 'grass' || biome === 'farmland' ? clamp(near * (night ? 0 : 0.25) * wet) : 0;
  out.town = clamp(town * near * (night ? 0.25 : 0.75) * (out.rain > 0 ? 0.5 : 1));
  out.car = driving ? clamp(0.25 + near * 0.55) : 0;
  return out;
}
