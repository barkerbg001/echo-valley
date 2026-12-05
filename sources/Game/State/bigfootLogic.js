// Bigfoot: a shy, gentle giant who lives in one wooded patch of each valley, a fair walk from camp.
// He wanders his woods leaving big footprints. Come running and he hears you from far off and
// crashes away through the trees; walk up and he notices you and slips off; but creep up (sneaking,
// or standing still while he ambles near) and he lets you close, turns, and waves. Meeting him is
// a rare thing, worth echoes and a little gift left at camp.
// Plain JS with no Game imports, so it runs in Node tests.

import { rng } from './wildlifeLogic.js'
import { hash } from './weatherTimeline.js'

export const BIGFOOT = {
    height: 2.6, // metres
    radius: 0.6, // metres: solid, like a tree trunk
    range: 45, // metres he wanders from home
    walk: 1.1, // metres a second, ambling
    run: 5, // metres a second, crashing off
    stride: 1.25, // metres between footprints
    hear: { run: 45, walk: 24, creep: 9 }, // metres at which he notices you, by how you move
    creep: 2.2, // metres a second: slower than this is creeping (or sneaking)
    notice: 1.2, // seconds he stops and stares when he notices you
    wave: 3.2, // seconds he waves
    flee: 45, // metres he runs before slowing to a walk again
    calm: 25, // seconds after a fright before he can be met again
    near: [140, 420], // metres from camp his home may be
}

/**
 * Where Bigfoot lives in a valley: a dry, gentle, wooded spot a fair walk from camp. `elevation`
 * gives the ground height; `trees(x, z)` how many trees stand round a spot (more is better).
 * The seed picks among the best few, so every valley has its own.
 */
export function homeFor(seed, camp, elevation, trees = () => 0)
{
    const random = rng(hash(`${seed}:bigfoot`))
    const spots = []
    for(let i = 0; i < 90; i++)
    {
        const angle = random() * Math.PI * 2
        const distance = BIGFOOT.near[0] + random() * (BIGFOOT.near[1] - BIGFOOT.near[0])
        const x = camp.x + Math.sin(angle) * distance
        const z = camp.z + Math.cos(angle) * distance
        const h = elevation(x, z)
        if(!(h > 1.5) || h > 60)
            continue
        const rough = Math.abs(elevation(x + 8, z) - h) + Math.abs(elevation(x, z + 8) - h)
        if(rough > 6)
            continue
        spots.push({ x, z, score: trees(x, z) * 2 - rough + random() })
    }
    spots.sort((a, b) => b.score - a.score)
    const pick = spots[Math.floor(random() * Math.min(3, spots.length))]
    return pick ? { x: pick.x, z: pick.z } : null
}

/** Bigfoot at home, ready to wander. */
export function createBigfoot(home, seed = 'bigfoot')
{
    return {
        home,
        x: home.x,
        z: home.z,
        heading: 0,
        mode: 'idle', // idle | walk | notice | wave | flee | leave
        timer: 2,
        target: { x: home.x, z: home.z },
        speed: 0,
        stride: 0, // metres walked since the last footprint
        foot: 0, // which foot comes next (0 left, 1 right)
        calm: 0, // seconds before he can be met again after a fright
        random: rng(hash(`${seed}:bigfoot:walk`)),
    }
}

/** How Bigfoot hears the player moving at `speed` (sneaking counts as creeping): 'run', 'walk' or 'creep'. */
export function howMoving(speed, sneaking = false)
{
    if(sneaking || speed < BIGFOOT.creep)
        return 'creep'
    return speed > 6 ? 'run' : 'walk'
}

const turnTowards = (from, to, step) =>
{
    const d = Math.atan2(Math.sin(to - from), Math.cos(to - from))
    return from + Math.max(-step, Math.min(step, d))
}

/**
 * Move Bigfoot on by `dt`. `player` is { x, z, speed, sneaking }; `elevation(x, z)` the ground
 * (a non-number where it isn't loaded). Returns what happened, as a list of events:
 * { type: 'step', x, z, heading, foot } for a footprint, 'notice', 'wave' (met!), 'flee', 'calm'.
 */
export function stepBigfoot(b, dt, player, elevation)
{
    const events = []
    const random = b.random
    const toPlayer = Math.hypot(player.x - b.x, player.z - b.z)
    const faceThePlayer = Math.atan2(player.x - b.x, player.z - b.z)
    const moving = howMoving(player.speed ?? 0, player.sneaking)
    b.calm = Math.max(0, b.calm - dt)
    b.timer -= dt

    // he hears you
    if((b.mode === 'idle' || b.mode === 'walk') && !b.calm && toPlayer < BIGFOOT.hear[moving])
    {
        b.mode = 'notice'
        b.timer = BIGFOOT.notice
        b.speed = 0
        events.push({ type: 'notice', how: moving })
    }

    const go = (speed, to) =>
    {
        b.heading = turnTowards(b.heading, Math.atan2(to.x - b.x, to.z - b.z), dt * 3)
        const step = speed * dt
        const nx = b.x + Math.sin(b.heading) * step
        const nz = b.z + Math.cos(b.heading) * step
        const h = elevation(nx, nz)
        if(typeof h === 'number' && h < 0.5)
        {
            // water ahead: turn back towards home instead
            b.target = { x: b.home.x, z: b.home.z }
            return false
        }
        b.x = nx
        b.z = nz
        b.speed = speed
        b.stride += step
        if(b.stride >= BIGFOOT.stride)
        {
            b.stride -= BIGFOOT.stride
            const side = b.foot ? 1 : -1
            events.push({ type: 'step', x: b.x + Math.cos(b.heading) * 0.32 * side, z: b.z - Math.sin(b.heading) * 0.32 * side, heading: b.heading, foot: b.foot })
            b.foot = 1 - b.foot
        }
        return true
    }

    switch(b.mode)
    {
        case 'idle':
            b.speed = 0
            if(b.timer <= 0)
            {
                const angle = random() * Math.PI * 2
                const reach = 8 + random() * (BIGFOOT.range - 8)
                b.target = { x: b.home.x + Math.sin(angle) * reach, z: b.home.z + Math.cos(angle) * reach }
                b.mode = 'walk'
            }
            break
        case 'walk':
            if(Math.hypot(b.target.x - b.x, b.target.z - b.z) < 1 || !go(BIGFOOT.walk, b.target))
            {
                b.mode = 'idle'
                b.timer = 4 + random() * 8
            }
            break
        case 'notice':
            b.speed = 0
            b.heading = turnTowards(b.heading, faceThePlayer, dt * 4)
            if(b.timer <= 0)
            {
                // you crept up: he lets you near, and waves. Otherwise off he goes.
                const gentle = moving === 'creep' && toPlayer < BIGFOOT.hear.walk
                if(gentle)
                {
                    b.mode = 'wave'
                    b.timer = BIGFOOT.wave
                    events.push({ type: 'wave' })
                }
                else
                {
                    const away = faceThePlayer + Math.PI
                    const run = moving === 'run' // a runner sends him crashing off; a walker, he just slips away
                    b.mode = run ? 'flee' : 'leave'
                    b.target = { x: b.x + Math.sin(away) * BIGFOOT.flee, z: b.z + Math.cos(away) * BIGFOOT.flee }
                    events.push({ type: 'flee', running: run })
                }
            }
            break
        case 'wave':
            b.speed = 0
            b.heading = turnTowards(b.heading, faceThePlayer, dt * 3)
            if(b.timer <= 0)
            {
                // and then he ambles off, back into his woods
                const away = faceThePlayer + Math.PI
                b.mode = 'leave'
                b.target = { x: b.x + Math.sin(away) * 25, z: b.z + Math.cos(away) * 25 }
            }
            break
        case 'flee':
        case 'leave':
            if(Math.hypot(b.target.x - b.x, b.target.z - b.z) < 1.5 || !go(b.mode === 'flee' ? BIGFOOT.run : BIGFOOT.walk * 1.4, b.target))
            {
                b.mode = 'idle'
                b.timer = 5 + random() * 6
                b.calm = BIGFOOT.calm
                events.push({ type: 'calm' })
            }
            break
    }
    return events
}
