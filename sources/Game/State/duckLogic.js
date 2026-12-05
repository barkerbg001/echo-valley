// Ducks: little flocks on the valley's ponds and lakes. Each flock paddles slowly about its patch
// of water, now and then a duck tips tail-up to feed, and they quack. Come running along the bank,
// or swim close, and they burst up and fly off, landing on open water further along.
// The seed places the flocks, cell by cell, so a lake has the same ducks every visit.
// Some flocks have a mother hen with a brood of ducklings paddling after her in a line. Ducklings
// can't fly, so when the flock takes off she stays, and hurries them away across the water instead.
// Plain JS with no Game imports, so it runs in Node tests.

import { rng } from './wildlifeLogic.js'
import { hash } from './weatherTimeline.js'

export const DUCK = {
    cell: 110, // metres: one flock at most to a square this size
    chance: 0.6, // of a watery cell having a flock
    deep: -0.6, // ground below this is water deep enough to paddle on
    size: [3, 6], // ducks in a flock
    range: 16, // metres a flock drifts from its spot
    paddle: 0.7, // metres a second
    fly: 9, // metres a second
    spook: { swim: 7, run: 14, walk: 5 }, // metres at which the player startles them, by how they move
    away: 55, // metres they fly before looking for water to land on
    rest: 18, // seconds before a startled flock drifts back towards its spot
}

export const BROOD = {
    chance: 0.45, // of a flock having a mother hen with ducklings
    size: [3, 5], // ducklings in a brood
    gap: 0.42, // metres between each duckling and the one ahead
    range: 9, // metres the mother wanders from the flock's spot
    paddle: 0.55, // metres a second, an easy pace for little legs
    hurry: 2.2, // metres a second, leading them away from you
    catchUp: 3.4, // metres a second, the fastest a duckling paddles
    scared: 5, // seconds she keeps hurrying after you were close
}

/** The flocks whose cells lie within `radius` of (x, z): [{ id, x, z, size }]. */
export function flocksAround(seed, x, z, radius, elevation)
{
    const out = []
    const c = DUCK.cell
    const span = Math.ceil(radius / c)
    const cx0 = Math.floor(x / c)
    const cz0 = Math.floor(z / c)
    for(let i = -span; i <= span; i++)
        for(let j = -span; j <= span; j++)
        {
            const cx = cx0 + i
            const cz = cz0 + j
            const random = rng(hash(`${seed}:ducks:${cx}:${cz}`))
            if(random() > DUCK.chance)
                continue
            const px = (cx + 0.15 + random() * 0.7) * c
            const pz = (cz + 0.15 + random() * 0.7) * c
            if(Math.hypot(px - x, pz - z) > radius)
                continue
            const h = elevation(px, pz)
            if(!(h < DUCK.deep))
                continue
            const size = DUCK.size[0] + Math.floor(random() * (DUCK.size[1] - DUCK.size[0] + 1))
            out.push({ id: `${cx}:${cz}`, x: px, z: pz, size })
        }
    return out
}

/** A flock on its water: each duck with its place, heading, and whether it is a drake. */
export function createFlock(spec, seed = 'ducks')
{
    const random = rng(hash(`${seed}:flock:${spec.id}`))
    const ducks = Array.from({ length: spec.size }, (_, i) =>
    {
        const a = random() * Math.PI * 2
        const r = 1 + random() * 4
        return {
            x: spec.x + Math.sin(a) * r,
            z: spec.z + Math.cos(a) * r,
            heading: random() * Math.PI * 2,
            drake: i % 2 === 0,
            dabble: 0, // seconds left tipped tail-up
            height: 0, // metres above the water while flying
            flap: random() * 10,
            target: null,
        }
    })
    const flock = { ...spec, home: { x: spec.x, z: spec.z }, ducks, mode: 'paddle', timer: 0, random }
    // a mother and her ducklings (from their own dice, so the rest of the flock is as it always was)
    const roll = rng(hash(`${seed}:brood:${spec.id}`))
    if(roll() < BROOD.chance)
    {
        const heading = roll() * Math.PI * 2
        const mother = { x: spec.x, z: spec.z, heading, drake: false, mother: true, dabble: 0, height: 0, flap: 0, target: null }
        ducks.push(mother) // last, so she never leads the flock's flight
        const count = BROOD.size[0] + Math.floor(roll() * (BROOD.size[1] - BROOD.size[0] + 1))
        const ducklings = Array.from({ length: count }, (_, i) => ({
            x: mother.x - Math.sin(heading) * BROOD.gap * (i + 1),
            z: mother.z - Math.cos(heading) * BROOD.gap * (i + 1),
            heading,
            speed: 0,
            wobble: roll() * Math.PI * 2,
        }))
        flock.brood = { mother, ducklings, scared: 0 }
    }
    return flock
}

/** The brood: she wanders near the flock's spot (or hurries away from you), and they follow in a line. */
function stepBrood(flock, dt, player, wet, close)
{
    const events = []
    const brood = flock.brood
    const random = flock.random
    const mother = brood.mother
    if(close)
    {
        if(brood.scared <= 0)
            events.push({ type: 'scurry', x: mother.x, z: mother.z })
        brood.scared = BROOD.scared
    }
    brood.scared = Math.max(0, brood.scared - dt)
    const hurrying = brood.scared > 0

    if(hurrying)
    {
        // away from you, over open water: try straight away, then a little to either side
        mother.dabble = 0
        mother.target = null
        const away = Math.atan2(mother.x - player.x, mother.z - player.z)
        let want = away
        for(const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4])
        {
            const a = away + turn
            if(wet(mother.x + Math.sin(a) * 3, mother.z + Math.cos(a) * 3))
            {
                want = a
                break
            }
        }
        mother.heading = turnTowards(mother.heading, want, dt * 5)
        const nx = mother.x + Math.sin(mother.heading) * BROOD.hurry * dt
        const nz = mother.z + Math.cos(mother.heading) * BROOD.hurry * dt
        if(wet(nx, nz))
        {
            mother.x = nx
            mother.z = nz
        }
    }
    else if(mother.dabble > 0)
        mother.dabble -= dt
    else
    {
        if(!mother.target || Math.hypot(mother.target.x - mother.x, mother.target.z - mother.z) < 0.4)
        {
            const a = random() * Math.PI * 2
            const r = random() * BROOD.range
            const tx = flock.home.x + Math.sin(a) * r
            const tz = flock.home.z + Math.cos(a) * r
            mother.target = wet(tx, tz) ? { x: tx, z: tz } : { ...flock.home }
            if(random() < 0.15)
                mother.dabble = 1.2 + random() * 1.5 // a quick bite; they wait for her
        }
        mother.heading = turnTowards(mother.heading, Math.atan2(mother.target.x - mother.x, mother.target.z - mother.z), dt * 2)
        const nx = mother.x + Math.sin(mother.heading) * BROOD.paddle * dt
        const nz = mother.z + Math.cos(mother.heading) * BROOD.paddle * dt
        if(wet(nx, nz))
        {
            mother.x = nx
            mother.z = nz
        }
        else
            mother.target = null
    }

    // each duckling keeps a little way behind the one ahead, wobbling from side to side
    let ahead = mother
    for(const duckling of brood.ducklings)
    {
        duckling.wobble += dt * (2 + duckling.speed)
        const side = Math.sin(duckling.wobble) * 0.12
        const back = ahead.heading
        const tx = ahead.x - Math.sin(back) * BROOD.gap + Math.cos(back) * side
        const tz = ahead.z - Math.cos(back) * BROOD.gap - Math.sin(back) * side
        const dx = tx - duckling.x
        const dz = tz - duckling.z
        const distance = Math.hypot(dx, dz)
        const speed = Math.min(BROOD.catchUp, distance * 4)
        if(distance > 0.02)
        {
            const step = Math.min(distance, speed * dt)
            duckling.x += (dx / distance) * step
            duckling.z += (dz / distance) * step
            if(distance > 0.06)
                duckling.heading = turnTowards(duckling.heading, Math.atan2(dx, dz), dt * 8)
        }
        duckling.speed = speed
        ahead = duckling
    }
    if(random() < dt * (hurrying ? 2.5 : 0.35))
    {
        const d = brood.ducklings[Math.floor(random() * brood.ducklings.length)]
        events.push({ type: 'peep', x: d.x, z: d.z })
    }
    return events
}

const turnTowards = (from, to, step) =>
{
    const d = Math.atan2(Math.sin(to - from), Math.cos(to - from))
    return from + Math.max(-step, Math.min(step, d))
}

/**
 * Move a flock on by `dt`. `player` is { x, z, speed, swimming }; `elevation(x, z)` the ground
 * height. Returns events: 'spook' (they take off), 'land', 'quack' ({ x, z }), and for a brood,
 * 'scurry' ({ x, z }: she starts hurrying them away) and 'peep' ({ x, z }).
 */
export function stepFlock(flock, dt, player, elevation)
{
    const events = []
    const random = flock.random
    const wet = (x, z) => { const h = elevation(x, z); return typeof h === 'number' && h < DUCK.deep }
    const nearest = Math.min(...flock.ducks.map((d) => Math.hypot(d.x - player.x, d.z - player.z)))
    const how = player.swimming ? 'swim' : (player.speed ?? 0) > 6 ? 'run' : (player.speed ?? 0) > 2.2 ? 'walk' : null
    flock.timer -= dt
    const flyers = flock.brood ? flock.ducks.filter((d) => !d.mother) : flock.ducks

    if(flock.brood)
    {
        const mother = flock.brood.mother
        const close = Math.hypot(mother.x - player.x, mother.z - player.z) < (how ? DUCK.spook[how] : 0) + 2
        events.push(...stepBrood(flock, dt, player, wet, close))
    }

    if(flock.mode !== 'fly' && how && nearest < DUCK.spook[how])
    {
        // up they go, away from the player
        flock.mode = 'fly'
        const cx = flyers.reduce((s, d) => s + d.x, 0) / flyers.length
        const cz = flyers.reduce((s, d) => s + d.z, 0) / flyers.length
        const away = Math.atan2(cx - player.x, cz - player.z)
        flock.flight = { heading: away, flown: 0 }
        for(const d of flyers)
        {
            d.heading = away + (random() - 0.5) * 0.6
            d.dabble = 0
        }
        events.push({ type: 'spook' })
    }

    if(flock.mode === 'fly')
    {
        const f = flock.flight
        f.flown += DUCK.fly * dt
        let landing = false
        for(const [i, d] of flyers.entries())
        {
            d.flap += dt * 14
            d.height = Math.min(6 + i * 0.4, d.height + dt * 5)
            d.heading = turnTowards(d.heading, f.heading, dt)
            d.x += Math.sin(d.heading) * DUCK.fly * dt
            d.z += Math.cos(d.heading) * DUCK.fly * dt
        }
        // far enough: land on the first open water beneath (or turn for home if there's none)
        if(f.flown > DUCK.away)
        {
            const lead = flock.ducks[0]
            if(wet(lead.x, lead.z))
                landing = true
            else if(f.flown > DUCK.away * 2.5)
                f.heading = Math.atan2(flock.home.x - lead.x, flock.home.z - lead.z)
            if(f.flown > DUCK.away * 6)
                landing = true // a long way: come down anyway (at home, see below)
        }
        if(landing)
        {
            // they come down together: any duck over land closes in round the lead (or round home)
            const lead = flock.ducks[0]
            const centre = wet(lead.x, lead.z) ? { x: lead.x, z: lead.z } : { ...flock.home }
            for(const d of flyers)
            {
                if(!wet(d.x, d.z))
                {
                    const a = random() * Math.PI * 2
                    const r = 0.8 + random() * 2
                    d.x = centre.x + Math.sin(a) * r
                    d.z = centre.z + Math.cos(a) * r
                    if(!wet(d.x, d.z))
                    {
                        d.x = centre.x
                        d.z = centre.z
                    }
                }
                d.height = 0
                d.target = null
            }
            flock.mode = 'paddle'
            flock.timer = DUCK.rest
            flock.x = flock.ducks[0].x
            flock.z = flock.ducks[0].z
            events.push({ type: 'land' })
        }
        return events
    }

    // paddling: each duck drifts to a spot near the flock's centre, and now and then dabbles
    const centre = flock.timer > 0 ? { x: flock.x, z: flock.z } : flock.home
    for(const d of flyers)
    {
        d.flap = 0
        if(d.dabble > 0)
        {
            d.dabble -= dt
            continue
        }
        if(!d.target || Math.hypot(d.target.x - d.x, d.target.z - d.z) < 0.4)
        {
            const a = random() * Math.PI * 2
            const r = random() * DUCK.range
            const tx = centre.x + Math.sin(a) * r
            const tz = centre.z + Math.cos(a) * r
            d.target = wet(tx, tz) ? { x: tx, z: tz } : { x: centre.x, z: centre.z }
            if(random() < 0.3)
                d.dabble = 1.5 + random() * 2.5 // bottoms up
        }
        d.heading = turnTowards(d.heading, Math.atan2(d.target.x - d.x, d.target.z - d.z), dt * 2)
        const nx = d.x + Math.sin(d.heading) * DUCK.paddle * dt
        const nz = d.z + Math.cos(d.heading) * DUCK.paddle * dt
        if(wet(nx, nz))
        {
            d.x = nx
            d.z = nz
        }
        else
            d.target = null
    }
    if(random() < dt * 0.25)
    {
        const d = flock.ducks[Math.floor(random() * flock.ducks.length)]
        events.push({ type: 'quack', x: d.x, z: d.z })
    }
    return events
}
