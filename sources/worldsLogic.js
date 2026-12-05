// Your valleys: every valley played in this browser, like a world list. Each valley's save is the
// set of `echo-valley:<what>:<seed>` keys; this finds them, sums each one up (its name, friends
// home, when it was last played), and works out what to remove to forget one.
// Plain JS, so it runs in Node tests.

import { nameOf, typeOf, seedFor, VALLEY_TYPES } from './Game/State/valleyTypes.js'

export const NAMES_KEY = 'echo-valley:valley-names' // { seed: name }
export const PLAYED_KEY = 'echo-valley:played' // { seed: time last played, ms }
const SAVE = /^echo-valley:(favours|echoes|place|corners|builds|upgrades|festival|lookouts|cave|basket|voices|fox-friend|map|dojo|hideout):(.+)$/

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
            name: cleanName(names[seed]) || nameOf(seed),
            named: !!cleanName(names[seed]),
            type: typeOf(seed),
            typeName: VALLEY_TYPES[typeOf(seed)].name,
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

// ------------------------------------------------------------------ the opening screens
// Your valleys picks a row and then acts on it from one bar; A new valley asks for a name, the land
// and (folded away under More) a seed; and the loading bar says what it is doing.

/** Your valleys shows a search box once there are this many. */
export const SEARCH_FROM = 6

/** A seed's name dressed up for a name box: "amber-brook" is "Amber Brook". */
export const prettyName = (seed) => nameOf(seed)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ')

/** A typed seed, tidied: one line, at most 40 characters, with no `~` (the land is chosen apart). */
export const cleanSeed = (text) => String(text ?? '').replace(/~/g, '').replace(/\s+/g, ' ').trim().slice(0, 40)

/**
 * What "Create" makes from the new valley page: { seed, name, clash }. A blank seed takes `fallback`
 * (a fresh random one); `name` is '' when it adds nothing to the seed; `clash` is the valley in
 * `existing` that already has this seed (creating it again would start that one over), or null.
 */
export function newValley({ name, seed, type, fallback, existing = [] })
{
    const full = seedFor(cleanSeed(seed) || fallback, type)
    const named = cleanName(name)
    return {
        seed: full,
        name: named && named !== nameOf(full) ? named : '',
        clash: existing.find((valley) => valley.seed === full) ?? null,
    }
}

/** Again: the new valley page filled in from a valley, to grow the same land afresh. */
export const againFrom = (valley) => ({ name: valley.name, seed: nameOf(valley.seed), type: valley.type })

/** The valleys whose name, seed or kind of land has the search words in it (case ignored). */
export function matching(list, query)
{
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
    if(!words.length)
        return list
    return list.filter((valley) =>
    {
        const text = `${valley.name} ${valley.seed} ${valley.typeName}`.toLowerCase()
        return words.every((word) => text.includes(word))
    })
}

/** The row to pick after `seed`'s was removed from `before`: the next one down, else the one above. */
export function pickAfter(before, seed)
{
    const at = before.findIndex((valley) => valley.seed === seed)
    const left = before.filter((valley) => valley.seed !== seed)
    return left.length ? left[Math.min(Math.max(at, 0), left.length - 1)].seed : null
}

/**
 * The loading bar while a valley grows: { fraction, words }. `total` pieces of ground are wanted,
 * `ready` of them are laid, and `here` is true once there is ground under the player's feet.
 */
export function loadingStep({ ready = 0, total = 0, here = false } = {})
{
    if(here)
        return { fraction: 1, words: 'Nearly there…' }
    if(!total)
        return { fraction: 0.04, words: 'Waking the valley…' }
    const share = Math.min(1, Math.max(0, ready / total))
    return {
        fraction: 0.08 + 0.84 * share,
        words: share < 0.5 ? 'Shaping the land…' : 'Laying the ground…',
    }
}
