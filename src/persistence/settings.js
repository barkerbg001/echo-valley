// Player settings, remembered in localStorage.
const KEY = 'uniseed.settings.v1';

export const DEFAULT_SETTINGS = { quality: 'medium', sensitivity: 1, labels: true, reducedMotion: null, renderDistance: 0, sound: true, music: true, volume: 0.7 };

/**
 * Render distance on the continuous planet, in chunks (384 m each) of full detail around the view:
 * buildings, streets, trees and the finest terrain. 0 means "Auto": the graphics quality decides.
 */
export const RENDER_DISTANCE = { min: 3, max: 8, chunk: 384, auto: { low: 800, medium: 1100, high: 1500 } };

/** Metres of full detail around the view for these settings. */
export function detailRadius(settings) {
  const n = Number(settings?.renderDistance) || 0;
  if (n >= RENDER_DISTANCE.min) return Math.min(RENDER_DISTANCE.max, Math.round(n)) * RENDER_DISTANCE.chunk;
  return RENDER_DISTANCE.auto[settings?.quality] ?? RENDER_DISTANCE.auto.medium;
}

/** Cache sizes that comfortably hold what a detail radius puts on screen. */
export function cacheLimits(radius) {
  const n = Math.ceil(radius / RENDER_DISTANCE.chunk);
  // measured: a view holds about 2.2 × (2n+3)² tiles of all levels and at most (2n+2)² chunks
  return { maxTiles: Math.max(260, Math.ceil((2 * n + 3) ** 2 * 2.4)), maxChunks: Math.max(90, Math.ceil((2 * n + 3) ** 2 * 1.15)) };
}

export const QUALITY = {
  low: { label: 'Low', dpr: 1, shadows: false, shadowMap: 1024, trees: 0.35, globeTex: 512, clouds: false, antialias: false, sea: 60, note: 'No shadows, fewer trees, 1× resolution' },
  medium: { label: 'Medium', dpr: 1.5, shadows: true, shadowMap: 1024, trees: 0.75, globeTex: 1024, clouds: true, antialias: true, sea: 140, note: 'Shadows, most trees, up to 1.5× resolution' },
  high: { label: 'High', dpr: 2, shadows: true, shadowMap: 2048, trees: 1, globeTex: 2048, clouds: true, antialias: true, sea: 220, note: 'Sharp shadows, all trees, up to 2× resolution' },
};

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
    if (!QUALITY[s.quality]) s.quality = 'medium';
    s.sensitivity = Math.max(0.4, Math.min(2, Number(s.sensitivity) || 1));
    s.sound = s.sound !== false;
    s.music = s.music !== false;
    s.volume = Math.max(0, Math.min(1, Number.isFinite(Number(s.volume)) ? Number(s.volume) : 0.7));
    const rd = Math.round(Number(s.renderDistance) || 0);
    s.renderDistance = rd < RENDER_DISTANCE.min ? 0 : Math.min(RENDER_DISTANCE.max, rd);
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this session only */
  }
}

/** Reduced motion: the player's explicit choice, else the system preference. */
export function prefersReducedMotion(settings) {
  if (settings.reducedMotion !== null && settings.reducedMotion !== undefined) return !!settings.reducedMotion;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
