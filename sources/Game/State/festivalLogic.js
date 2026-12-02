import { rng } from './wildlifeLogic.js'
import { hash } from './weatherTimeline.js'
import { SEAT_RADIUS } from './campLogic.js'

/*
 * The night festival: the end of a valley's story. Once every friend has come to camp, the next
 * night you spend at camp brings lanterns, music and echoes bursting in the sky over the fire. It
 * runs until dawn, and then the game offers another valley (a new seed); this one stays open.
 *
 * Plain logic with no Game imports, so it is tested in Node.
 */

export const FESTIVAL_REACH = 45 // metres from the fire: close enough for the festival to begin
export const FESTIVAL_MIN = 25 // seconds: the festival lasts at least this long...
export const FESTIVAL_MAX = 75 // ...and ends by now even if the night is longer
export const POLES = 8
export const POLE_RADIUS = SEAT_RADIUS + 1.7 // just outside the seats, inside the tents
export const POLE_HEIGHT = 2.6
export const LANTERNS_PER_STRING = 3
export const SAG = 0.45 // metres the strings hang down between poles

/** A fresh festival: nothing has happened yet. */
export function newFestival(done = false)
{
    return { status: done ? 'done' : 'waiting', startedAt: null }
}

/**
 * Moves the festival on. `now` is in seconds; `allHome` means every friend has reached camp;
 * `night` and `near` (the player is within FESTIVAL_REACH of the fire) decide when it starts.
 * Returns the events that happened: 'ready', 'start', 'end'.
 */
export function stepFestival(festival, { now, allHome, night, near })
{
    const events = []
    if(festival.status === 'waiting' && allHome)
    {
        festival.status = 'ready'
        events.push('ready')
    }
    if(festival.status === 'ready' && night && near)
    {
        festival.status = 'on'
        festival.startedAt = now
        events.push('start')
    }
    if(festival.status === 'on')
    {
        const length = now - festival.startedAt
        if((length >= FESTIVAL_MIN && !night) || length >= FESTIVAL_MAX)
        {
            festival.status = 'done'
            events.push('end')
        }
    }
    return events
}

/** How far through the festival it is, 0–1 (by its longest length). */
export function festivalProgress(festival, now)
{
    if(festival.status === 'done')
        return 1
    if(festival.status !== 'on')
        return 0
    return Math.min(1, (now - festival.startedAt) / FESTIVAL_MAX)
}

/**
 * Where the lantern poles stand round the fire, and where each lantern hangs on the strings
 * between them. Poles keep clear of the tree, the stone and the way in from the start.
 * Heights are above the ground under each point.
 */
export function lanternsFor(camp)
{
    const way = Math.atan2(camp.spawn.x - camp.x, camp.spawn.z - camp.z)
    const at = (angle) => ({ x: camp.x + Math.sin(angle) * POLE_RADIUS, z: camp.z + Math.cos(angle) * POLE_RADIUS })
    const things = [camp.tree, camp.stone].filter(Boolean)
    // the shortest distance to the way in, from the start to the fire
    const fromWay = (p) =>
    {
        const dx = camp.x - camp.spawn.x
        const dz = camp.z - camp.spawn.z
        const t = Math.max(0, Math.min(1, ((p.x - camp.spawn.x) * dx + (p.z - camp.spawn.z) * dz) / (dx * dx + dz * dz)))
        return Math.hypot(p.x - (camp.spawn.x + dx * t), p.z - (camp.spawn.z + dz * t))
    }
    const clear = (p) => fromWay(p) > 1.5 && things.every((thing) => Math.hypot(p.x - thing.x, p.z - thing.z) > 1.4)
    const poles = []
    for(let i = 0; i < POLES; i++)
    {
        const angle = way + Math.PI / POLES + (i / POLES) * Math.PI * 2 // the way in falls between two poles
        // a pole in the way of the tree or the stone steps round the ring, whichever way is clear
        const tries = [0, 0.35, -0.35, 0.6, -0.6].map((turn) => at(angle + turn))
        poles.push(tries.find(clear) ?? tries[0])
    }
    const lanterns = []
    const colours = ['#ffb347', '#ff6f61', '#ffd76a', '#9fe8ff', '#c39bff']
    for(let i = 0; i < POLES; i++)
    {
        const a = poles[i]
        const b = poles[(i + 1) % POLES]
        for(let k = 1; k <= LANTERNS_PER_STRING; k++)
        {
            const t = k / (LANTERNS_PER_STRING + 1)
            lanterns.push({
                x: a.x + (b.x - a.x) * t,
                z: a.z + (b.z - a.z) * t,
                drop: sagAt(t) + 0.25, // below the string
                colour: colours[(i * LANTERNS_PER_STRING + k) % colours.length],
            })
        }
    }
    return { poles, lanterns }
}

/** How far a string hangs below the pole tops at `t` (0–1) along it. */
export function sagAt(t)
{
    return SAG * 4 * t * (1 - t)
}

const FIRST = ['amber', 'birch', 'cedar', 'cloud', 'copper', 'dawn', 'ember', 'fern', 'frost', 'hazel', 'heather', 'juniper', 'maple', 'meadow', 'misty', 'moss', 'river', 'rowan', 'sage', 'willow']
const SECOND = ['brook', 'crest', 'dale', 'fall', 'field', 'ford', 'glen', 'hollow', 'hill', 'lake', 'marsh', 'moor', 'peak', 'ridge', 'run', 'shore', 'spring', 'vale', 'wood', 'wold']

/** A name for the next valley to play: a new seed, always different from this one. */
export function nextSeed(seed, attempt = 0)
{
    const random = rng(hash(`${seed}`, 7 + attempt))
    const name = `${FIRST[Math.floor(random() * FIRST.length)]}-${SECOND[Math.floor(random() * SECOND.length)]}`
    return name === `${seed}` ? nextSeed(seed, attempt + 1) : name
}
