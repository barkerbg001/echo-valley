// Your valleys: every valley played in this browser, like a world list. Each valley's save is the
// set of `echo-valley:<what>:<seed>` keys; this finds them, sums each one up (its name, friends
// home, when it was last played), and works out what to remove to forget one.
// Plain JS, so it runs in Node tests.

export const NAMES_KEY = 'echo-valley:valley-names' // { seed: name }
export const PLAYED_KEY = 'echo-valley:played' // { seed: time last played, ms }
const SAVE = /^echo-valley:(favours|echoes|place|corners|builds|upgrades|festival|lookouts|cave|basket|voices|fox-friend):(.+)$/

/** The seeds of every valley with a save among these storage keys. */
export function valleySeeds(keys)
{
    const seeds = new Set()
    for(const key of keys)
    {
        const match = SAVE.exec(key)
        if(match)
            seeds.add(match[2])
    }
    return [...seeds]
}

const readJson = (text, fallback) =>
{
    try
    {
        const value = JSON.parse(text ?? 'null')
        return value && typeof value === 'object' && !Array.isArray(value) ? value : fallback
    }
    catch { return fallback }
}

/** A name someone gave a valley, tidied: one line, at most 40 characters, or '' for none. */
export const cleanName = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)

/**
 * Every valley, summed up: [{ seed, name, home, played }], the last played first. `get(key)` reads
 * storage; `total` is how many friends a valley has.
 */
export function valleyList(keys, get, total = 17)
{
    const names = readJson(get(NAMES_KEY), {})
    const played = readJson(get(PLAYED_KEY), {})
    return valleySeeds(keys).map((seed) =>
    {
        const favours = readJson(get(`echo-valley:favours:${seed}`), {})
        const home = Array.isArray(favours.atCamp) ? Math.min(total, favours.atCamp.length) : 0
        return {
            seed,
            name: cleanName(names[seed]) || seed,
            named: !!cleanName(names[seed]),
            home,
            total,
            played: Number.isFinite(played[seed]) ? played[seed] : 0,
        }
    }).sort((a, b) => b.played - a.played || a.seed.localeCompare(b.seed))
}

/** The storage keys to remove to forget a valley (its own saves only, never another's). */
export function keysOf(keys, seed)
{
    return keys.filter((key) =>
    {
        const match = SAVE.exec(key)
        return match && match[2] === seed
    })
}

/** When, in words: "just now", "5 minutes ago", "yesterday", "3 days ago", or "" if never known. */
export function whenPlayed(time, now = Date.now())
{
    if(!time)
        return ''
    const minutes = Math.max(0, (now - time) / 60000)
    if(minutes < 2)
        return 'just now'
    if(minutes < 60)
        return `${Math.round(minutes)} minutes ago`
    const hours = minutes / 60
    if(hours < 24)
        return `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'} ago`
    const days = hours / 24
    if(days < 2)
        return 'yesterday'
    if(days < 60)
        return `${Math.round(days)} days ago`
    return `${Math.round(days / 30)} months ago`
}

/** The names and played-times maps with a valley changed (`name` given) or forgotten (`forget`). */
export function updated(text, seed, value)
{
    const map = readJson(text, {})
    if(value === undefined)
        delete map[seed]
    else
        map[seed] = value
    return JSON.stringify(map)
}
