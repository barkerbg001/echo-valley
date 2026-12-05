// Where the camp is: a flat, dry spot near the start, chosen by the seed before any terrain has
// loaded. Pure: no Game imports, so it can be tested in Node.
import seedrandom from 'seedrandom'
import SimplexNoise from '../Workers/SimplexNoise.js'
import { rng } from './wildlifeLogic.js'
import { hash } from './weatherTimeline.js'
import { terrainOf } from './valleyTypes.js'

export const START = { x: 10, z: 1 } // where the original game put the player
export const SPAWN_DISTANCE = 7 // metres from the fire to where the player starts
export const FIRE_RADIUS = 0.75
export const FIRE_HEIGHT = 0.55 // low enough to jump over
export const TREE_OFFSET = { x: -2.6, z: -3.4 } // the camp's tall tree, beside the fire
export const TREE_RADIUS = 0.55
export const SEAT_RADIUS = 3.6 // metres from the fire to the ring of seats
export const FIRST_SEATS = 6 // log seats waiting before anyone arrives; each arrival beyond adds one
export const STONE_RADIUS = 0.6 // the echo stone, where echoes are spent
export const STONE_HEIGHT = 2.4
export const STONE_DISTANCE = 6.5 // metres from the fire
export const SEATED_HEIGHT = 1.05 // a friend sitting by the fire: low enough to jump over
export const TENT_RADIUS = 1.1
export const TENT_HEIGHT = 1.5
export const TENT_RINGS = [[10, 18], [13, 22]] // [radius, places] for tents, the inner ring first


/**
 * The terrain's height anywhere, worked out the same way as the terrain worker
 * (Workers/Terrain.js), so the camp can be placed before any terrain has loaded.
 */
export function terrainSampler(gameSeed)
{
    // the same settings as State/Terrains.js sends to the terrain worker (by valley type), at full precision
    const TERRAIN = terrainOf(gameSeed)
    const seed = `${gameSeed}b`
    const random = new seedrandom(seed)
    const offsets = []
    for(let i = 0; i < TERRAIN.iterations; i++)
        offsets.push([(random() - 0.5) * 200000, (random() - 0.5) * 200000])
    const noise = new SimplexNoise(seed)
    return (x, z) =>
    {
        let elevation = 0
        let frequency = TERRAIN.baseFrequency
        let amplitude = 1
        let normalisation = 0
        for(let i = 0; i < TERRAIN.iterations; i++)
        {
            elevation += noise.noise2D(x * frequency + offsets[i][0], z * frequency + offsets[i][1]) * amplitude
            normalisation += amplitude
            amplitude *= TERRAIN.persistence
            frequency *= TERRAIN.lacunarity
        }
        elevation /= normalisation
        elevation = Math.pow(Math.abs(elevation), TERRAIN.power) * Math.sign(elevation)
        return elevation * TERRAIN.baseAmplitude + TERRAIN.elevationOffset
    }
}

/** How uneven the ground is around (x, z): the biggest height difference within `reach` metres. */
export function roughness(elevation, x, z, reach = 9)
{
    let low = Infinity
    let high = -Infinity
    for(const r of [0, reach / 2, reach])
        for(let k = 0; k < (r ? 8 : 1); k++)
        {
            const a = k * Math.PI / 4
            const h = elevation(x + Math.sin(a) * r, z + Math.cos(a) * r)
            low = Math.min(low, h)
            high = Math.max(high, h)
        }
    return { low, high, spread: high - low }
}

/** A good camp spot: dry all around (water is below 0), not too high, and nearly flat. */
export function goodSite(elevation, x, z)
{
    const ground = roughness(elevation, x, z)
    return ground.low > 1.2 && ground.high < 40 && ground.spread < 2.5
}

/**
 * The camp for a seed: the fire, the tree, the log seats and where the player starts. It searches
 * outward from the start in rings, at seeded angles, and takes the first good spot; if there is
 * none nearby (all sea or all mountain) it takes the flattest dry spot it saw.
 */
export function campFor(gameSeed, elevation = terrainSampler(gameSeed))
{
    const random = rng(hash(`${gameSeed}`, 41))
    let best = null
    for(let ring = 0; ring <= 60; ring++) // out to 1.5 km: an island valley may need to look a way for a flat shore
    {
        const radius = ring * 25
        const turn = random() * Math.PI * 2
        const tries = ring === 0 ? 1 : 10 + ring * 2
        for(let k = 0; k < tries; k++)
        {
            const a = turn + k / tries * Math.PI * 2
            const x = START.x + Math.sin(a) * radius
            const z = START.z + Math.cos(a) * radius
            if(goodSite(elevation, x, z))
                return build(gameSeed, x, z, elevation)
            const ground = roughness(elevation, x, z)
            const score = ground.spread + (ground.low > 0.5 ? 0 : 1000)
            if(!best || score < best.score)
                best = { x, z, score }
        }
    }
    return build(gameSeed, best.x, best.z, elevation)
}

function build(gameSeed, x, z, elevation)
{
    // the player starts a few steps from the fire, on its lowest-lying flat side, looking at it
    const random = rng(hash(`${gameSeed}`, 42))
    const turn = random() * Math.PI * 2
    let spawn = null
    for(let k = 0; k < 8 && !spawn; k++)
    {
        const a = turn + k * Math.PI / 4
        const sx = x + Math.sin(a) * SPAWN_DISTANCE
        const sz = z + Math.cos(a) * SPAWN_DISTANCE
        if(elevation(sx, sz) > 0.8)
            spawn = { x: sx, z: sz }
    }
    spawn ??= { x: x + SPAWN_DISTANCE, z }
    const camp = {
        x,
        z,
        tree: { x: x + TREE_OFFSET.x, z: z + TREE_OFFSET.z },
        spawn,
        facing: facing(spawn.x, spawn.z, x, z),
    }
    camp.seats = seatsFor(camp)
    camp.tents = tentsFor(camp, elevation)
    camp.stone = stoneFor(camp, elevation)
    return camp
}

/**
 * The echo stone: beside the way in from the start, so it is seen on the way to the fire, on
 * level ground clear of the tree, the seats and the way in itself.
 */
export function stoneFor(camp, elevation)
{
    const way = Math.atan2(camp.spawn.x - camp.x, camp.spawn.z - camp.z)
    const home = elevation(camp.x, camp.z)
    let fallback = null
    for(const turn of [0.75, -0.75, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, Math.PI])
    {
        const stone = around(camp, STONE_DISTANCE, way + turn)
        if(Math.hypot(stone.x - camp.tree.x, stone.z - camp.tree.z) < 3)
            continue
        fallback ??= stone
        const h = elevation(stone.x, stone.z)
        if(h > 0.6 && Math.abs(h - home) < 1.5)
            return stone
    }
    return fallback
}

/** The order to fill `n` places around a ring in, so it looks evenly used as it fills. */
function spreadOrder(n)
{
    return [...Array(n).keys()].sort((a, b) => ((a * 0.618034) % 1) - ((b * 0.618034) % 1))
}

const around = (camp, radius, a) => ({
    x: camp.x + Math.sin(a) * radius,
    z: camp.z + Math.cos(a) * radius,
    angle: a,
    face: Math.atan2(-Math.sin(a), -Math.cos(a)), // looking at the fire
})

/**
 * The seats around the fire, in the order friends take them: a ring clear of the tree, with a gap
 * on the side the player starts so there is always a way in to the fire.
 */
export function seatsFor(camp)
{
    const way = Math.atan2(camp.spawn.x - camp.x, camp.spawn.z - camp.z)
    const places = []
    const n = 24
    for(let k = 0; k < n; k++)
    {
        const a = way + (k + 0.5) / n * Math.PI * 2
        const gap = Math.abs(Math.atan2(Math.sin(a - way), Math.cos(a - way)))
        const seat = around(camp, SEAT_RADIUS, a)
        if(gap > 0.3 && Math.hypot(seat.x - camp.tree.x, seat.z - camp.tree.z) > 1.4)
            places.push(seat)
    }
    return spreadOrder(places.length).map((i) => places[i])
}

/** Where tents go, in the order friends pitch them: dry, level with the camp, clear of the way in. */
export function tentsFor(camp, elevation)
{
    const home = elevation(camp.x, camp.z)
    const out = []
    for(const [radius, n] of TENT_RINGS)
    {
        const ring = []
        for(let k = 0; k < n; k++)
        {
            const tent = around(camp, radius, (k + (out.length ? 0.5 : 0)) / n * Math.PI * 2)
            const h = elevation(tent.x, tent.z)
            if(h > 0.6 && Math.abs(h - home) < 2.5
                && Math.hypot(tent.x - camp.tree.x, tent.z - camp.tree.z) > 3.2
                && Math.hypot(tent.x - camp.spawn.x, tent.z - camp.spawn.z) > 4)
                ring.push(tent)
        }
        out.push(...spreadOrder(ring.length).map((i) => ring[i]))
    }
    return out
}

/**
 * The heading that looks from (fromX, fromZ) toward (toX, toZ), in the player's convention
 * (moving forward at heading h goes along (-sin h, -cos h)).
 */
export function facing(fromX, fromZ, toX, toZ)
{
    return Math.atan2(-(toX - fromX), -(toZ - fromZ))
}

/** The bodies at camp the player cannot walk through: the fire (jumpable) and the tree. */
export function campBodies(camp)
{
    return [
        { x: camp.x, z: camp.z, radius: FIRE_RADIUS, height: FIRE_HEIGHT, who: 'fire' },
        { x: camp.tree.x, z: camp.tree.z, radius: TREE_RADIUS, height: 99, who: 'tree' },
        ...(camp.stone ? [{ x: camp.stone.x, z: camp.stone.z, radius: STONE_RADIUS, height: STONE_HEIGHT, who: 'stone' }] : []),
    ]
}
