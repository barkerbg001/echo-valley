// Player settings, remembered in localStorage.
const KEY = 'uniseed.settings.v1';

export const DEFAULT_SETTINGS = { quality: 'medium', sensitivity: 1, labels: true, reducedMotion: null };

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
