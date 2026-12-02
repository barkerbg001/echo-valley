// Echoes to collect and power-ups to grab. Plain JS with no Game imports, so it runs in Node tests.
// Like the herds and wanderers, everything is placed by the seed on a grid of cells, so the same
// seed always hides the same echoes in the same places.
import { unit } from './weatherTimeline.js'

// ---------------------------------------------------------------- echoes
export const ECHO_CELL = 60 // metres
export const ECHO_CHANCE = 0.5 // share of cells with echoes in them
export const ECHO_LOW = 1.1 // metres above the ground: reachable on foot
export const ECHO_HIGH = 3.7 // a sky echo: needs a double jump (or a power-up)
export const ECHO_SKY_CHANCE = 0.25

/**
 * The echoes in cell (cx, cz): none, or a small cluster or a short trail of 1–5. Each has a stable
 * id, a position, and a height above the ground.
 */
export function echoesInCell(seed, cx, cz)
{
    const key = `${seed}:echoes:${cx}:${cz}`
    if(unit(key, 0) >= ECHO_CHANCE)
        return []
    const count = 1 + Math.floor(unit(key, 1) * 5)
    const x0 = (cx + 0.2 + unit(key, 2) * 0.6) * ECHO_CELL
    const z0 = (cz + 0.2 + unit(key, 3) * 0.6) * ECHO_CELL
    const trail = unit(key, 4) < 0.5 // a line of echoes leading somewhere, or a ring around a spot
    const angle = unit(key, 5) * Math.PI * 2
    const sky = unit(key, 6) < ECHO_SKY_CHANCE
    const out = []
    for(let i = 0; i < count; i++)
    {
        let x
        let z
        if(trail)
        {
            x = x0 + Math.sin(angle) * i * 3.5
            z = z0 + Math.cos(angle) * i * 3.5
        }
        else
        {
            const a = angle + (i / count) * Math.PI * 2
            const r = count === 1 ? 0 : 3
            x = x0 + Math.sin(a) * r
            z = z0 + Math.cos(a) * r
        }
        // in a sky group, the last echo of the trail (or the middle of a ring) floats high
        const high = sky && (trail ? i === count - 1 : i === 0)
        out.push({ id: `e:${cx}:${cz}:${i}`, x, z, lift: high ? ECHO_HIGH : ECHO_LOW, high })
    }
    return out
}

/** Every echo whose cell lies within `radius` of (x, z). */
export function echoesAround(seed, x, z, radius)
{
    const out = []
    for(let cx = Math.floor((x - radius) / ECHO_CELL); cx <= Math.floor((x + radius) / ECHO_CELL); cx++)
        for(let cz = Math.floor((z - radius) / ECHO_CELL); cz <= Math.floor((z + radius) / ECHO_CELL); cz++)
            for(const echo of echoesInCell(seed, cx, cz))
                if(Math.hypot(echo.x - x, echo.z - z) <= radius)
                    out.push(echo)
    return out
}

// ---------------------------------------------------------------- power-ups
export const POWER_CELL = 150 // metres
export const POWER_CHANCE = 0.45
export const POWER_LIFT = 1.1
export const POWER_DURATION = 20 // seconds a power-up lasts
export const POWER_RESPAWN = 90 // seconds before a taken power-up appears again

export const POWER_UPS = {
    boots:  { label: 'Swift boots', hint: 'run and walk 60% faster', colour: '#ffd23f', effect: { speed: 1.6 } },
    feather:{ label: 'Feather', hint: 'lighter, higher jumps', colour: '#f4f1ff', effect: { gravity: 0.5 } },
    spring: { label: 'Spring', hint: 'one extra jump in the air', colour: '#7bd389', effect: { extraJumps: 1 } },
    leaf:   { label: 'Calm leaf', hint: 'animals let you walk right up', colour: '#3fb6a8', effect: { animalCalm: 0.15 } },
    magnet: { label: 'Magnet', hint: 'pulls nearby echoes to you', colour: '#ff5d5d', effect: { magnet: 16 } },
}
export const POWER_KINDS = Object.keys(POWER_UPS)

/** The power-up waiting in cell (cx, cz), or null. */
export function powerUpInCell(seed, cx, cz)
{
    const key = `${seed}:power:${cx}:${cz}`
    if(unit(key, 0) >= POWER_CHANCE)
        return null
    return {
        id: `p:${cx}:${cz}`,
        kind: POWER_KINDS[Math.floor(unit(key, 1) * POWER_KINDS.length)],
        x: (cx + 0.25 + unit(key, 2) * 0.5) * POWER_CELL,
        z: (cz + 0.25 + unit(key, 3) * 0.5) * POWER_CELL,
        lift: POWER_LIFT,
    }
}

export function powerUpsAround(seed, x, z, radius)
{
    const out = []
    for(let cx = Math.floor((x - radius) / POWER_CELL); cx <= Math.floor((x + radius) / POWER_CELL); cx++)
        for(let cz = Math.floor((z - radius) / POWER_CELL); cz <= Math.floor((z + radius) / POWER_CELL); cz++)
        {
            const power = powerUpInCell(seed, cx, cz)
            if(power && Math.hypot(power.x - x, power.z - z) <= radius)
                out.push(power)
        }
    return out
}

/**
 * The combined effect of the power-ups active at time `now`. `active` maps kind -> end time.
 * Neutral values when none is active.
 */
export function powerEffects(active, now)
{
    const out = { speed: 1, gravity: 1, extraJumps: 0, animalCalm: 1, magnet: 0 }
    for(const [kind, until] of Object.entries(active))
    {
        if(until <= now)
            continue
        const e = POWER_UPS[kind].effect
        if(e.speed)
            out.speed *= e.speed
        if(e.gravity)
            out.gravity *= e.gravity
        if(e.extraJumps)
            out.extraJumps += e.extraJumps
        if(e.animalCalm)
            out.animalCalm = Math.min(out.animalCalm, e.animalCalm)
        if(e.magnet)
            out.magnet = Math.max(out.magnet, e.magnet)
    }
    return out
}

// ---------------------------------------------------------------- picking up
export const PICKUP_REACH = 1.1 // metres from the middle of the player's body
export const BODY_MIDDLE = 0.9 // metres above the feet

/**
 * Whether the player, standing at (x, feetY, z), can reach an item floating at (ix, iy, iz).
 */
export function canReach(x, feetY, z, ix, iy, iz)
{
    const dy = feetY + BODY_MIDDLE - iy
    return (x - ix) * (x - ix) + dy * dy + (z - iz) * (z - iz) <= PICKUP_REACH * PICKUP_REACH
}
