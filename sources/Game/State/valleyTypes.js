// Valley types: the kind of land a valley is. The type rides along in the seed, after a `~`
// ("pinecone~isles"), so everything that keys on the seed (saves, share links, Your valleys) keeps
// working, and the same seed always makes the same land. A seed with no type is a plain valley.
// Plain JS with no Game imports, so it runs in Node tests.

/** The terrain shape every valley starts from (as Workers/Terrain.js uses it). */
export const BASE_TERRAIN = { lacunarity: 2.05, persistence: 0.45, iterations: 6, baseFrequency: 0.003, baseAmplitude: 180, power: 2, elevationOffset: 1 }

export const VALLEY_TYPES = {
    valley: {
        name: 'Valley',
        about: 'Lakes, woods and hills, with mountains in the distance',
        terrain: {},
    },
    isles: {
        name: 'Isles',
        about: 'Islands in a wide sea: swim and hop from shore to shore',
        terrain: { baseFrequency: 0.0024, baseAmplitude: 120, elevationOffset: -5 },
    },
    highlands: {
        name: 'Highlands',
        about: 'Big mountains and snowy peaks, with deep lakes between',
        terrain: { baseFrequency: 0.0024, baseAmplitude: 260, power: 1.7, elevationOffset: 5 },
    },
    meadows: {
        name: 'Meadows',
        about: 'Gentle rolling grassland and little ponds: an easy stroll',
        terrain: { baseFrequency: 0.0028, baseAmplitude: 80, elevationOffset: 5 },
    },
}

export const DEFAULT_TYPE = 'valley'
const MARK = '~'

/** The type of a seed: what follows its last `~`, if that is a known type; else a plain valley. */
export function typeOf(seed)
{
    const text = `${seed}`
    const at = text.lastIndexOf(MARK)
    const type = at < 0 ? null : text.slice(at + 1).toLowerCase()
    return type && Object.hasOwn(VALLEY_TYPES, type) ? type : DEFAULT_TYPE
}

/** The seed's name without its type: "pinecone~isles" is "pinecone". */
export function nameOf(seed)
{
    const text = `${seed}`
    const at = text.lastIndexOf(MARK)
    return at >= 0 && typeOf(text) !== DEFAULT_TYPE ? text.slice(0, at) : text
}

/** The seed for a name and a type: a plain valley keeps the bare name. */
export function seedFor(name, type = DEFAULT_TYPE)
{
    const bare = nameOf(name)
    return Object.hasOwn(VALLEY_TYPES, type) && type !== DEFAULT_TYPE ? `${bare}${MARK}${type}` : bare
}

/** The terrain settings for a seed: the base shape with its type's changes. */
export function terrainOf(seed)
{
    return { ...BASE_TERRAIN, ...VALLEY_TYPES[typeOf(seed)].terrain }
}
