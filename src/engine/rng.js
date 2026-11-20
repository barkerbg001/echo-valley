// Deterministic pseudo-random helpers. No Math.random anywhere in the engine.

/** Hash any string to a 32-bit unsigned integer (xmur3 finaliser variant). */
export function hashString(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32 generator wrapped with convenience helpers. */
export function createRng(seedLike) {
  let a = typeof seedLike === 'number' ? seedLike >>> 0 : hashString(String(seedLike));
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rng = {
    next,
    float: (min = 0, max = 1) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()), // inclusive
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    weighted: (items, weightOf) => {
      const total = items.reduce((s, it) => s + weightOf(it), 0);
      let r = next() * total;
      for (const it of items) {
        r -= weightOf(it);
        if (r <= 0) return it;
      }
      return items[items.length - 1];
    },
  };
  return rng;
}

/** Derive an independent generator from a seed plus labels. */
export function subRng(seed, ...labels) {
  return createRng(hashString(`${seed}|${labels.join('|')}`));
}

const WORDS_A = ['amber', 'birch', 'cedar', 'clover', 'copper', 'dawn', 'ember', 'fern', 'hazel', 'honey', 'ivy', 'juniper', 'linden', 'maple', 'meadow', 'moss', 'oak', 'olive', 'pebble', 'rowan', 'sage', 'tansy', 'willow', 'wren'];
const WORDS_B = ['lane', 'green', 'row', 'hill', 'close', 'yard', 'cross', 'brook', 'gate', 'field', 'court', 'end'];

/** A friendly random seed string. Uses the provided entropy source (UI passes Math.random). */
export function randomSeedString(random = Math.random) {
  const a = WORDS_A[Math.floor(random() * WORDS_A.length)];
  const b = WORDS_B[Math.floor(random() * WORDS_B.length)];
  const n = Math.floor(random() * 900) + 100;
  return `${a}-${b}-${n}`;
}
