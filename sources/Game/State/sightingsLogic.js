// Sightings: which animals, creatures and people the player has met, in any valley. The model
// showcase shows those in full and the rest as silhouettes. The ids are the showcase's
// (sources/showcase.js ENTRIES). Plain JS with no Game imports, so it runs in Node tests.

export const MET_KEY = 'echo-valley:met' // [showcase id], across every valley
export const SPOTTED_KEY = 'echo-valley:spotted' // [wildlife species], kept by Wildlife.js
export const CHARACTER_KEY = 'echo-valley:character' // the letter being played

/** How close counts as meeting, in metres. */
export const MEET = { herd: 35, duck: 30, blob: 25, person: 12, bigfoot: 30, cow: 30 }

/** The showcase ids a wildlife species stands for. Birds have no model in the showcase. */
export const SPECIES_ENTRIES = {
    deer: ['doe', 'stag'],
    goat: ['goat', 'goat-brown'],
    rabbit: ['rabbit'],
    fox: ['fox'],
}

const readJson = (text, fallback) =>
{
    try
    {
        const value = JSON.parse(text ?? 'null')
        return value ?? fallback
    }
    catch
    {
        return fallback
    }
}

/**
 * Everything met so far. `get(key)` reads a stored value and `keys` lists the stored keys (both as
 * localStorage). Besides the met list itself, this counts what older saves already show: the
 * species spotted, Bigfoot met in any valley, every friend who has come to camp, and whoever is
 * being played.
 */
export function readMet(get, keys = [])
{
    const met = new Set()
    const list = readJson(get(MET_KEY), [])
    if(Array.isArray(list))
        for(const id of list)
            if(typeof id === 'string')
                met.add(id)

    const spotted = readJson(get(SPOTTED_KEY), [])
    if(Array.isArray(spotted))
        for(const species of spotted)
            for(const id of SPECIES_ENTRIES[species] ?? [])
                met.add(id)

    for(const key of keys)
    {
        if(key.startsWith('echo-valley:bigfoot:') && readJson(get(key), {})?.met === true)
            met.add('bigfoot')
        if(key.startsWith('echo-valley:favours:'))
        {
            const atCamp = readJson(get(key), {})?.atCamp
            if(Array.isArray(atCamp))
                for(const letter of atCamp)
                    if(typeof letter === 'string')
                        met.add(`person-${letter}`)
        }
    }

    const playing = get(CHARACTER_KEY)
    met.add(`person-${typeof playing === 'string' && playing ? playing : 'a'}`)
    return met
}

const near = (thing, x, z, reach) => Math.hypot(thing.x - x, thing.z - z) < reach

/**
 * The showcase ids of what is close to (x, z) right now: herds (with x, z, species), duck flocks
 * (with ducks [{ x, z, drake }]), blob groups (with kind and blobs [{ x, z }]), people (with x, z,
 * character), Bigfoot (x, z, or null) and the karate cow (x, z, or null), who always brings her calves.
 */
export function metNear({ herds = [], flocks = [], groups = [], people = [], bigfoot = null, cow = null }, x, z)
{
    const ids = new Set()
    for(const herd of herds)
        if(near(herd, x, z, MEET.herd))
            for(const id of SPECIES_ENTRIES[herd.species] ?? [])
                ids.add(id)
    for(const flock of flocks)
        for(const duck of flock.ducks ?? [])
            if(near(duck, x, z, MEET.duck))
                ids.add(duck.drake ? 'drake' : 'hen')
    for(const flock of flocks)
        if((flock.brood?.ducklings ?? []).some((duckling) => near(duckling, x, z, MEET.duck)))
            ids.add('duckling')
    for(const group of groups)
        if((group.blobs ?? []).some((blob) => near(blob, x, z, MEET.blob)))
            ids.add(`blob-${group.kind}`)
    for(const person of people)
        if(person.character && near(person, x, z, MEET.person))
            ids.add(`person-${person.character}`)
    if(bigfoot && near(bigfoot, x, z, MEET.bigfoot))
        ids.add('bigfoot')
    if(cow && near(cow, x, z, MEET.cow))
    {
        ids.add('karate-cow')
        ids.add('karate-calf')
    }
    return ids
}

/** "12 / 22 found": how many of `ids` are in `met`. */
export function foundCount(ids, met)
{
    return { found: ids.filter((id) => met.has(id)).length, total: ids.length }
}
