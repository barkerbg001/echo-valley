// Other people out walking in the valley. Plain JS with no Game imports, so it runs in Node tests.
// Like the herds, wanderers are placed by the seed on a grid of cells, so the same seed always has
// the same people in the same places. Each one strolls between spots near home, stops to look
// around, and turns to wave when the player comes close.
import { hash, unit } from './weatherTimeline.js'
import { rng, MIN_ELEVATION } from './wildlifeLogic.js'
import { PLAYER_RADIUS, BODIES, overlaps } from './collisionLogic.js'

export const CELL = 180 // metres; at most one group of wanderers per cell
export const SPAWN_RADIUS = 240
export const DESPAWN_RADIUS = 320
export const HOME_RANGE = 45 // how far a wanderer strolls from home
export const WALK_SPEED = 1.3 // metres per second
export const TRAVEL_SPEED = 2.6 // metres per second, heading to camp after a favour
export const GREET_DISTANCE = 7 // metres: close enough to wave
export const GREET_TIME = 2.4 // seconds the wave lasts
export const GREET_COOLDOWN = 25 // seconds before the same wanderer waves again
export const CHARACTERS = 'abcdefghijklmnopqr'.split('')
const GROUP_CHANCE = 0.4

/** The wanderers who live in cell (cx, cz): an empty list or one to three people. */
export function wanderersInCell(seed, cx, cz)
{
    const key = `${seed}:wanderers:${cx}:${cz}`
    if(unit(key, 0) >= GROUP_CHANCE)
        return []
    const count = 1 + Math.floor(unit(key, 1) * 3)
    const homeX = (cx + 0.2 + unit(key, 2) * 0.6) * CELL
    const homeZ = (cz + 0.2 + unit(key, 3) * 0.6) * CELL
    const people = []
    for(let i = 0; i < count; i++)
        people.push({
            id: `${cx}:${cz}:${i}`,
            character: CHARACTERS[Math.floor(unit(key, 10 + i) * CHARACTERS.length)],
            homeX: homeX + (i ? (unit(key, 20 + i) - 0.5) * 6 : 0),
            homeZ: homeZ + (i ? (unit(key, 30 + i) - 0.5) * 6 : 0),
            height: 1.65 + unit(key, 40 + i) * 0.3,
            rngSeed: hash(key, 50 + i),
        })
    return people
}

/** Every wanderer whose cell lies within `radius` of (x, z). */
export function wanderersAround(seed, x, z, radius = SPAWN_RADIUS)
{
    const out = []
    for(let cx = Math.floor((x - radius) / CELL); cx <= Math.floor((x + radius) / CELL); cx++)
        for(let cz = Math.floor((z - radius) / CELL); cz <= Math.floor((z + radius) / CELL); cz++)
            for(const person of wanderersInCell(seed, cx, cz))
                if(Math.hypot(person.homeX - x, person.homeZ - z) <= radius)
                    out.push(person)
    return out
}

export function createWanderer(spec)
{
    const random = rng(spec.rngSeed)
    return {
        ...spec,
        random,
        x: spec.homeX,
        z: spec.homeZ,
        heading: random() * Math.PI * 2,
        mode: 'idle', // idle | walk | greet
        timer: 1 + random() * 5,
        targetX: spec.homeX,
        targetZ: spec.homeZ,
        moving: false,
        lastGreet: -Infinity,
        clock: 0,
    }
}

const turnTowards = (from, to, maxStep) =>
{
    let d = to - from
    d = Math.atan2(Math.sin(d), Math.cos(d))
    return from + Math.max(-maxStep, Math.min(maxStep, d))
}

/** Send a wanderer off to `spot` ({x, z, face}), where they will stay. */
export function sendTo(person, spot)
{
    person.goal = spot
    person.homeX = spot.x
    person.homeZ = spot.z
    person.mode = 'travel'
    person.settled = false
}

/**
 * Advance a wanderer by `dt` seconds. `player` is {x, z}; `elevation(x, z)` gives the ground
 * height there, or a non-number while that ground is not loaded yet.
 */
export function stepWanderer(person, dt, player, elevation)
{
    const random = person.random
    person.clock += dt
    const toPlayer = Math.hypot(player.x - person.x, player.z - person.z)
    const greetDistance = GREET_DISTANCE * (player.greetRange ?? 1) // friendly characters get noticed sooner

    // On the way to camp: straight there, at a good pace, over anything in the way
    if(person.goal)
    {
        const dx = person.goal.x - person.x
        const dz = person.goal.z - person.z
        const left = Math.hypot(dx, dz)
        if(left < 0.3)
        {
            person.x = person.goal.x
            person.z = person.goal.z
            person.face = person.goal.face
            person.goal = null
            person.settled = true
            person.mode = 'idle'
            person.timer = 2
            person.moving = false
            return person
        }
        person.heading = turnTowards(person.heading, Math.atan2(dx, dz), dt * 4)
        const step = Math.min(left, TRAVEL_SPEED * dt)
        const x = person.x + Math.sin(person.heading) * step
        const z = person.z + Math.cos(person.heading) * step
        person.moving = !overlaps(x, z, BODIES.person.radius, player.x, player.z, PLAYER_RADIUS + 0.1)
        if(person.moving)
        {
            person.x = x
            person.z = z
        }
        return person
    }

    // The player comes close: stop, turn to face them and wave (not again for a while)
    if(person.mode !== 'greet' && toPlayer < greetDistance && person.clock - person.lastGreet > GREET_COOLDOWN)
    {
        person.mode = 'greet'
        person.timer = GREET_TIME
        person.lastGreet = person.clock
    }

    if(person.mode === 'greet')
    {
        person.moving = false
        if(!person.settled) // seated at camp: they say hello without getting up
            person.heading = turnTowards(person.heading, Math.atan2(player.x - person.x, player.z - person.z), dt * 5)
        person.timer -= dt
        if(person.timer <= 0)
        {
            person.mode = 'idle'
            person.timer = 2 + random() * 3
        }
        return person
    }

    if(person.mode === 'idle' && person.settled)
    {
        // at camp: stay put, facing the fire
        person.moving = false
        person.heading = turnTowards(person.heading, person.face ?? person.heading, dt * 2)
        return person
    }

    if(person.mode === 'idle')
    {
        person.moving = false
        person.timer -= dt
        if(person.timer <= 0)
        {
            const angle = random() * Math.PI * 2
            const reach = 8 + random() * (HOME_RANGE - 8)
            person.targetX = person.homeX + Math.sin(angle) * reach
            person.targetZ = person.homeZ + Math.cos(angle) * reach
            person.mode = 'walk'
        }
        return person
    }

    // walk
    const dx = person.targetX - person.x
    const dz = person.targetZ - person.z
    const left = Math.hypot(dx, dz)
    if(left < 0.4)
    {
        person.mode = 'idle'
        person.timer = 3 + random() * 7
        person.moving = false
        return person
    }
    person.heading = turnTowards(person.heading, Math.atan2(dx, dz), dt * 3)
    const step = Math.min(left, WALK_SPEED * dt)
    const x = person.x + Math.sin(person.heading) * step
    const z = person.z + Math.cos(person.heading) * step
    // never walk through the player: wait for them to move out of the way
    if(overlaps(x, z, BODIES.person.radius, player.x, player.z, PLAYER_RADIUS + 0.1))
    {
        person.moving = false
        return person
    }
    const ground = elevation(x, z)
    if(typeof ground === 'number' && ground > MIN_ELEVATION)
    {
        person.x = x
        person.z = z
        person.moving = true
    }
    else
    {
        // water or unloaded ground ahead: stop and pick somewhere else later
        person.mode = 'idle'
        person.timer = 1 + random() * 3
        person.moving = false
    }
    return person
}
