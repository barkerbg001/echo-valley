// The valley's weather as a pure function of the seed and the clock, so the same seed always has
// the same skies at the same moment, and it can be tested without a browser.
// Plain JS with no Game imports: runs in Node tests too.

export const SPELL = 90 // seconds of each weather spell
export const BLEND = 20 // seconds over which one spell turns into the next

/** What each kind of weather looks like at full strength; every value is 0–1. */
export const KINDS = {
    clear:  { overcast: 0,    rain: 0,   fog: 0,    storm: 0, label: 'Clear' },
    cloudy: { overcast: 0.5,  rain: 0,   fog: 0.25, storm: 0, label: 'Cloudy' },
    rain:   { overcast: 0.8,  rain: 0.7, fog: 0.55, storm: 0, label: 'Rain' },
    storm:  { overcast: 1,    rain: 1,   fog: 0.8,  storm: 1, label: 'Storm' },
}
export const ORDER = ['clear', 'cloudy', 'rain', 'storm']
const WEIGHTS = { clear: 0.45, cloudy: 0.25, rain: 0.2, storm: 0.1 }

/** A 32-bit hash of a string and a number. */
export function hash(text, n = 0)
{
    let h = 2166136261 ^ n
    for(let i = 0; i < text.length; i++)
        h = Math.imul(h ^ text.charCodeAt(i), 16777619)
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return (h ^ (h >>> 16)) >>> 0
}

/** A number in [0, 1) from a seed and an index. */
export const unit = (seed, n) => hash(seed, n) / 4294967296

/** The kind of the k-th spell. The first spell is always clear, so every valley opens in sunshine. */
export function spellKind(seed, k)
{
    if(k <= 0)
        return 'clear'
    let r = unit(`${seed}:weather`, k)
    for(const kind of ORDER)
    {
        r -= WEIGHTS[kind]
        if(r < 0)
            return kind
    }
    return 'clear'
}

const smooth = (x) => x * x * (3 - 2 * x)

/** Blend two weather states; `a` is 0–1. */
export function mixWeather(from, to, a)
{
    const out = {}
    for(const key of ['overcast', 'rain', 'fog', 'storm'])
        out[key] = from[key] + (to[key] - from[key]) * a
    return out
}

/** The weather at time `t` (seconds since the valley started). */
export function weatherAt(seed, t)
{
    const k = Math.floor(Math.max(0, t) / SPELL)
    const kind = spellKind(seed, k)
    const next = spellKind(seed, k + 1)
    const into = Math.max(0, t) - k * SPELL
    const a = smooth(Math.max(0, Math.min(1, (into - (SPELL - BLEND)) / BLEND)))
    return { kind: a < 0.5 ? kind : next, ...mixWeather(KINDS[kind], KINDS[next], a) }
}

/**
 * Lightning brightness (0–1) at time `t`, for a storm strength. Each second of a storm may hold one
 * strike at a seeded moment; a strike is a bright flash that fades over a quarter of a second.
 */
export function lightningAt(seed, t, storm)
{
    if(storm < 0.5 || t < 0)
        return 0
    const second = Math.floor(t)
    let brightness = 0
    for(const s of [second, second - 1])
    {
        if(unit(`${seed}:strike`, s) > 0.13 * storm)
            continue
        const at = s + unit(`${seed}:strikeAt`, s)
        const since = t - at
        if(since >= 0 && since < 0.25)
            brightness = Math.max(brightness, (1 - since / 0.25) * (0.6 + 0.4 * unit(`${seed}:strikePower`, s)))
    }
    return brightness
}

/** The start time of every strike in [t0, t1), for scheduling thunder. */
export function strikesBetween(seed, t0, t1, storm)
{
    const out = []
    if(storm < 0.5)
        return out
    for(let s = Math.floor(t0); s < t1; s++)
    {
        if(unit(`${seed}:strike`, s) > 0.13 * storm)
            continue
        const at = s + unit(`${seed}:strikeAt`, s)
        if(at >= t0 && at < t1)
            out.push(at)
    }
    return out
}
