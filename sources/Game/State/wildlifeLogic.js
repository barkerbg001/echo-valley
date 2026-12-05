// Where the valley's herds live and how they behave. Plain JS with no Game imports, so it runs in
// Node tests. Herds are placed by the seed on a grid of cells, so the same seed always has the
// same herds in the same places; each herd then grazes, wanders near home and runs from the player.
import { hash, unit } from './weatherTimeline.js'

export const CELL = 120 // metres; at most one herd per cell
export const SPAWN_RADIUS = 260 // herds within this distance of the player exist
export const DESPAWN_RADIUS = 340 // and are dropped beyond this one
export const HOME_RANGE = 28 // how far a herd wanders from home
export const MIN_ELEVATION = 0.6 // no herds in the lakes

export const SPECIES = {
    deer:   { chance: 0.4,  size: [3, 6], walk: 1.4, run: 9,  flee: 22, safe: 55, label: 'Deer' },
    goat:   { chance: 0.18, size: [2, 5], walk: 1.1, run: 6,  flee: 14, safe: 40, label: 'Goats' },
    rabbit: { chance: 0.22, size: [2, 4], walk: 0.8, run: 7,  flee: 10, safe: 30, label: 'Rabbits' },
    fox:    { chance: 0.1,  size: [1, 2], walk: 1.3, run: 9,  flee: 16, safe: 45, curious: 3, label: 'Foxes' }, // shy, seldom more than two, but curious: walk up gently and they let you within `curious` metres
    bird:   { chance: 0.1,  size: [5, 9], walk: 0,   run: 11, flee: 16, safe: 45, label: 'Birds' },
}
const HERD_CHANCE = 0.5
export const CREEP_SPEED = 5 // metres a second: walking, not running

/** A small seeded random generator (mulberry32). */
export function rng(seed)
{
    let a = seed >>> 0
    return () =>
    {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** The herd that lives in cell (cx, cz), or null. Pure: the seed and the cell decide everything. */
export function herdInCell(seed, cx, cz)
{
    const key = `${seed}:herd:${cx}:${cz}`
    if(unit(key, 0) >= HERD_CHANCE)
        return null
    let r = unit(key, 1)
    let species = 'deer'
    for(const [name, spec] of Object.entries(SPECIES))
    {
        r -= spec.chance
        if(r < 0)
        {
            species = name
            break
        }
    }
    const [lo, hi] = SPECIES[species].size
    return {
        id: `${cx}:${cz}`,
        species,
        size: lo + Math.floor(unit(key, 2) * (hi - lo + 1)),
        homeX: (cx + 0.15 + unit(key, 3) * 0.7) * CELL,
        homeZ: (cz + 0.15 + unit(key, 4) * 0.7) * CELL,
        rngSeed: hash(key, 5),
    }
}

/**
 * A dry home for a herd: its own home if that is land, else the nearest dry spot on a fixed ring of
 * candidates around it (so the choice is the same every time). Null while the ground is not loaded
 * or when the whole neighbourhood is water. (Birds too: they fly over lakes but settle on land.)
 */
export function dryHome(spec, elevation)
{
    const candidates = [[0, 0]]
    for(const reach of [15, 30, 45])
        for(let k = 0; k < 8; k++)
            candidates.push([Math.sin(k * Math.PI / 4) * reach, Math.cos(k * Math.PI / 4) * reach])
    for(const [dx, dz] of candidates)
    {
        const ground = elevation(spec.homeX + dx, spec.homeZ + dz)
        if(typeof ground !== 'number')
            return dx === 0 && dz === 0 ? null : undefined // not loaded: decide later
        if(ground > MIN_ELEVATION + 0.5)
            return { ...spec, homeX: spec.homeX + dx, homeZ: spec.homeZ + dz }
    }
    return false
}

/** Every herd whose cell lies within `radius` of (x, z). */
export function herdsAround(seed, x, z, radius = SPAWN_RADIUS)
{
    const out = []
    const c0x = Math.floor((x - radius) / CELL)
    const c1x = Math.floor((x + radius) / CELL)
    const c0z = Math.floor((z - radius) / CELL)
    const c1z = Math.floor((z + radius) / CELL)
    for(let cx = c0x; cx <= c1x; cx++)
        for(let cz = c0z; cz <= c1z; cz++)
        {
            const herd = herdInCell(seed, cx, cz)
            if(herd && Math.hypot(herd.homeX - x, herd.homeZ - z) <= radius)
                out.push(herd)
        }
    return out
}

/** A live herd at its home, grazing. */
export function createHerd(spec)
{
    const random = rng(spec.rngSeed)
    return {
        ...spec,
        random,
        x: spec.homeX,
        z: spec.homeZ,
        heading: random() * Math.PI * 2,
        mode: 'graze', // graze | walk | flee
        timer: 2 + random() * 6,
        targetX: spec.homeX,
        targetZ: spec.homeZ,
        moving: false,
        speed: 0,
        clock: random() * 100, // drives leg swing and wing beats
    }
}

const turnTowards = (from, to, maxStep) =>
{
    let d = to - from
    d = Math.atan2(Math.sin(d), Math.cos(d))
    return from + Math.max(-maxStep, Math.min(maxStep, d))
}

/**
 * Advance a herd by `dt` seconds. `player` is the player's {x, z} and, optionally, `calm`: a
 * multiplier on how close it can come before the herd runs; `elevation(x, z)` gives the ground
 * height there, or a non-number while that ground is not loaded yet.
 */
export function stepHerd(herd, dt, player, elevation)
{
    const spec = SPECIES[herd.species]
    const random = herd.random
    const distance = Math.hypot(herd.x - player.x, herd.z - player.z)
    let calm = player.calm ?? 1 // some characters let animals come closer before they run
    // a curious animal only bolts at a distance if you come running; walk up and it stays
    if(spec.curious && typeof player.speed === 'number' && player.speed <= CREEP_SPEED)
        calm = Math.min(calm, spec.curious / spec.flee)
    herd.clock += dt
    herd.panic = Math.max(0, (herd.panic ?? 0) - dt) // a fright (a ground pound) makes it run regardless

    // Too close: run (or fly) straight away from the player until it is a safe distance behind
    if((distance < spec.flee * calm || herd.panic > 0) && herd.mode !== 'flee')
    {
        herd.mode = 'flee'
        herd.timer = 0
    }
    if(herd.mode === 'flee')
    {
        // a flock over a lake flies on until it is over land: birds never settle on the water
        if(distance > spec.safe * calm && herd.panic <= 0 && !(herd.species === 'bird' && overWater(herd, elevation)))
        {
            // safe: settle and graze here; later wandering drifts back toward home
            herd.mode = 'graze'
            herd.timer = 6 + random() * 8
            herd.moving = false
            herd.speed = 0
            return herd
        }
        else
        {
            const away = Math.atan2(herd.x - player.x, herd.z - player.z)
            herd.heading = turnTowards(herd.heading, away, dt * 6)
            moveIfLand(herd, spec.run * dt, elevation)
            herd.moving = true
            herd.speed = spec.run
            return herd
        }
    }

    if(herd.mode === 'graze')
    {
        herd.moving = false
        herd.speed = 0
        herd.timer -= dt
        if(herd.timer <= 0 && spec.walk > 0)
        {
            // wander to somewhere near home
            herd.mode = 'walk'
            const angle = random() * Math.PI * 2
            const reach = random() * HOME_RANGE
            herd.targetX = herd.homeX + Math.sin(angle) * reach
            herd.targetZ = herd.homeZ + Math.cos(angle) * reach
        }
        else if(herd.timer <= 0)
            herd.timer = 3 + random() * 6
        return herd
    }

    // walk
    const dx = herd.targetX - herd.x
    const dz = herd.targetZ - herd.z
    const left = Math.hypot(dx, dz)
    if(left < 0.5)
    {
        herd.mode = 'graze'
        herd.timer = 4 + random() * 8
        herd.moving = false
        herd.speed = 0
        return herd
    }
    herd.heading = turnTowards(herd.heading, Math.atan2(dx, dz), dt * 2)
    const moved = moveIfLand(herd, Math.min(left, spec.walk * dt), elevation)
    if(!moved) // water or unloaded ground ahead: graze here instead
    {
        herd.mode = 'graze'
        herd.timer = 2 + random() * 4
    }
    herd.moving = moved
    herd.speed = moved ? spec.walk : 0
    return herd
}

/** True when the ground under a herd is lake (or not loaded yet), so it cannot settle there. */
export function overWater(herd, elevation)
{
    const ground = elevation(herd.x, herd.z)
    return !(typeof ground === 'number' && ground > MIN_ELEVATION)
}

/** Step forward along the heading unless that ground is water or not loaded. */
function moveIfLand(herd, step, elevation)
{
    const x = herd.x + Math.sin(herd.heading) * step
    const z = herd.z + Math.cos(herd.heading) * step
    const ground = elevation(x, z)
    if(herd.species !== 'bird' && !(typeof ground === 'number' && ground > MIN_ELEVATION))
        return false
    herd.x = x
    herd.z = z
    return true
}

/** Where each member of a herd stands, relative to the herd: a loose cluster, the same every frame. */
export function memberOffset(herd, m)
{
    if(m === 0)
        return { x: 0, z: 0 }
    const angle = m * 2.4
    const radius = (2 + (m % 3) * 1.6) * (herd.species === 'rabbit' ? 0.9 : herd.species === 'goat' ? 1.3 : 1.6)
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius }
}

/**
 * Where member `m` of a herd stands, kept out of the water: the herd itself stays on land, but its
 * members spread round it, so near a shore one might be over a lake. Such a member steps in towards
 * the herd until it is on dry ground. Returns { x, z } in the world. (Birds in the air don't mind.)
 */
export function memberSpot(herd, m, elevation, dry = 0.3)
{
    const offset = memberOffset(herd, m)
    for(const share of [1, 0.75, 0.5, 0.25])
    {
        const x = herd.x + offset.x * share
        const z = herd.z + offset.z * share
        const h = elevation(x, z)
        if(typeof h !== 'number' || h > dry)
            return { x, z }
    }
    return { x: herd.x, z: herd.z }
}
