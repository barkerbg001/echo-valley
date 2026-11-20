// Shared simulation constants and time helpers.

export const SAVE_VERSION = 2; // regional world saves
export const LEGACY_SAVE_VERSION = 1; // single-neighbourhood saves (still loadable)
export const TICK_SECONDS = 2; // fixed simulation step, in game seconds
export const WALK_SPEED = 1.35; // world units (≈ metres) per game second
export const CAR_SPEED = { street: 9, regional: 15 }; // m/s before weather
export const BOAT_SPEED = 4;
export const DAY = 86400;
export const WEEK = DAY * 7;
export const START_TIME = 6 * 3600 + 30 * 60; // Monday 06:30

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Playback speeds: game seconds per real second. */
export const SPEEDS = [
  { id: '1x', label: '1×', rate: 1 },
  { id: '10x', label: '10×', rate: 10 },
  { id: '60x', label: '60×', rate: 60 },
  { id: '300x', label: '300×', rate: 300 },
  { id: '1200x', label: '1200×', rate: 1200 },
];
export const DEFAULT_SPEED = 1;

export const hm = (h, m = 0) => h * 3600 + m * 60;
export const dayIndex = (t) => Math.floor(t / DAY);
export const weekday = (t) => ((dayIndex(t) % 7) + 7) % 7; // 0 = Monday
export const timeOfDay = (t) => ((t % DAY) + DAY) % DAY;
export const isWeekend = (t) => weekday(t) >= 5;

export function formatClock(t) {
  const s = timeOfDay(t);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDayTime(t) {
  return `${DAY_SHORT[weekday(t)]} ${formatClock(t)}`;
}

export function formatHours(hours) {
  if (!hours) return 'Closed';
  return `${formatClock(hours[0])}–${formatClock(hours[1])}`;
}
