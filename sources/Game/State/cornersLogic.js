// Camp corners: little arrangements of found things that the friends at camp love. There is no
// inventory: you carry one thing at a time (a stone, a log, some flowers, a mushroom or a shell),
// in plain sight, and set it down where you like. Three or more of a kind close together at camp
// make a corner, and one other kind of thing beside them gives it its character: three stones are
// a stone circle, three stones with a log beside them are sitting stones. Five kinds, so 25 corners.
// Every friend has a corner they would love (the seed picks it from what suits them); build it and
// it becomes theirs. Every corner you make goes in the Corner Journal, kept for every valley.
//
// The arrangement matches loosely, by kind and rough closeness, never by exact placement.
// Plain JS with no Game imports, so it runs in Node tests.
import { unit } from './weatherTimeline.js'

export const THINGS = {
    stone: { label: 'stone', a: 'a stone', some: 'stones' },
    log: { label: 'log', a: 'a log', some: 'logs' },
    flower: { label: 'flowers', a: 'some flowers', some: 'bunches of flowers' },
    mushroom: { label: 'mushroom', a: 'a mushroom', some: 'mushrooms' },
    shell: { label: 'shell', a: 'a shell', some: 'shells' },
}
export const KINDS = Object.keys(THINGS)

export const CORNER = {
    least: 3, // things of a kind that make a corner
    link: 2.4, // metres: things of a kind this close belong together
    beside: 2.2, // metres past the edge of a group that still counts as beside it
    zone: 28, // metres from the fire: corners are made at camp
    reward: 10, // echoes a friend gives for their corner
}

// what each corner is called: NAMES[base][beside], '' when nothing else is beside it
export const NAMES = {
    stone: { '': 'Stone circle', log: 'Sitting stones', flower: 'Rock garden', mushroom: 'Fairy stones', shell: 'Wishing stones' },
    log: { '': 'Log pile', stone: 'Woodcutter’s corner', flower: 'Garden bench', mushroom: 'Mossy logs', shell: 'Driftwood den' },
    flower: { '': 'Flower patch', stone: 'Flower bed', log: 'Picnic spot', mushroom: 'Wild garden', shell: 'Seaside posy' },
    mushroom: { '': 'Mushroom ring', stone: 'Toadstool hollow', log: 'Forest floor', flower: 'Fairy garden', shell: 'Rock pool' },
    shell: { '': 'Shell spiral', stone: 'Beachcomber’s corner', log: 'Shipwreck corner', flower: 'Mermaid’s garden', mushroom: 'Tide pool' },
}

/** Every corner there is, as keys like `stone+log` (or `stone+` for stones alone). */
export const ALL_CORNERS = KINDS.flatMap((base) => ['', ...KINDS.filter((kind) => kind !== base)].map((beside) => `${base}+${beside}`))

/** A corner from its key: { key, base, beside, name, recipe } or null. */
export function corner(key)
{
    const [base, beside = ''] = String(key).split('+')
    if(!THINGS[base] || (beside && (!THINGS[beside] || beside === base)))
        return null
    return { key: `${base}+${beside}`, base, beside, name: NAMES[base][beside], recipe: recipe(base, beside) }
}

/** How to make one, in words: "3 stones with a log beside them". */
export function recipe(base, beside)
{
    const what = `${CORNER.least} ${THINGS[base].some}`
    return beside ? `${what} with ${THINGS[beside].a} beside them` : `${what} together`
}

// ---------------------------------------------------------------- things to find
export const THING_CELL = 34 // metres
const CAMP_CLEAR = 22 // metres round the fire kept free of found things (camp is tidy)

/** The found things lying in cell (cx, cz): none, one or two. Shells on the shore, the rest inland. */
export function thingsInCell(seed, cx, cz, elevation)
{
    const key = `${seed}:things:${cx}:${cz}`
    let n = 0
    const r = () => unit(key, n++)
    const count = r() < 0.55 ? 1 + (r() < 0.3 ? 1 : 0) : 0
    const out = []
    for(let i = 0; i < count; i++)
    {
        const x = (cx + 0.15 + r() * 0.7) * THING_CELL
        const z = (cz + 0.15 + r() * 0.7) * THING_CELL
        const y = elevation(x, z)
        const pick = r()
        const turn = r() * Math.PI * 2
        if(!(y > 0.35))
            continue // in the water
        let kind
        if(y < 1.8)
            kind = pick < 0.7 ? 'shell' : 'stone'
        else
            kind = pick < 0.32 ? 'stone' : pick < 0.52 ? 'log' : pick < 0.8 ? 'flower' : 'mushroom'
        out.push({ id: `t:${cx}:${cz}:${i}`, kind, x, z, turn })
    }
    return out
}

/**
 * A few things waiting a short walk from camp, so the first corner is quick to make: three
 * stones, a log and two bunches of flowers, just past the tents, away from the way in.
 */
export function starterThings(camp, elevation)
{
    const way = Math.atan2(camp.spawn.x - camp.x, camp.spawn.z - camp.z)
    const kinds = ['stone', 'stone', 'stone', 'log', 'flower', 'flower']
    const out = []
    for(let tries = 0; tries < 12 && !out.length; tries++)
    {
        const a = way + Math.PI * 0.5 + tries * 0.5
        const cx = camp.x + Math.sin(a) * 25
        const cz = camp.z + Math.cos(a) * 25
        const spots = kinds.map((kind, i) =>
        {
            const t = a + (i - 2.5) * 0.11
            return { id: `start:${i}`, kind, x: camp.x + Math.sin(t) * (24 + (i % 2) * 1.5), z: camp.z + Math.cos(t) * (24 + (i % 2) * 1.5), turn: i * 1.3 }
        })
        if(elevation(cx, cz) > 0.5 && spots.every((s) => elevation(s.x, s.z) > 0.4))
            out.push(...spots)
    }
    return out
}

/** Every found thing within `radius` of (x, z), with the starter things near camp. */
export function thingsAround(seed, camp, x, z, radius, elevation)
{
    const out = []
    for(let cx = Math.floor((x - radius) / THING_CELL); cx <= Math.floor((x + radius) / THING_CELL); cx++)
        for(let cz = Math.floor((z - radius) / THING_CELL); cz <= Math.floor((z + radius) / THING_CELL); cz++)
            for(const thing of thingsInCell(seed, cx, cz, elevation))
                if(Math.hypot(thing.x - x, thing.z - z) <= radius && Math.hypot(thing.x - camp.x, thing.z - camp.z) > CAMP_CLEAR)
                    out.push(thing)
    return out
}

// ---------------------------------------------------------------- corners
/**
 * The corners made by `placed` things ([{ id, kind, x, z }], only those at camp): every group of
 * at least three of a kind, each close to another, with the kind of thing most often beside it.
 */
export function findCorners(placed)
{
    const out = []
    for(const base of KINDS)
    {
        const mine = placed.filter((thing) => thing.kind === base)
        const seen = new Set()
        for(const start of mine)
        {
            if(seen.has(start.id))
                continue
            // everything of this kind linked to it, one hop at a time
            const group = [start]
            seen.add(start.id)
            for(let i = 0; i < group.length; i++)
                for(const other of mine)
                    if(!seen.has(other.id) && Math.hypot(other.x - group[i].x, other.z - group[i].z) <= CORNER.link)
                    {
                        seen.add(other.id)
                        group.push(other)
                    }
            if(group.length < CORNER.least)
                continue
            const x = group.reduce((sum, t) => sum + t.x, 0) / group.length
            const z = group.reduce((sum, t) => sum + t.z, 0) / group.length
            const radius = Math.max(...group.map((t) => Math.hypot(t.x - x, t.z - z)))
            const counts = {}
            for(const thing of placed)
                if(thing.kind !== base && Math.hypot(thing.x - x, thing.z - z) <= radius + CORNER.beside)
                    counts[thing.kind] = (counts[thing.kind] ?? 0) + 1
            const beside = KINDS.filter((kind) => counts[kind]).sort((a, b) => counts[b] - counts[a])[0] ?? ''
            out.push({ ...corner(`${base}+${beside}`), x, z, radius, things: group.map((t) => t.id) })
        }
    }
    return out
}

// what suits each friend: two kinds of thing they might build a corner from
export const LIKES = {
    a: ['flower', 'mushroom'], // Old Tam, the hermit
    b: ['log', 'flower'], // Kofi, the neighbour
    c: ['stone', 'log'], // Dex
    d: ['log', 'stone'], // Bumper
    e: ['flower', 'shell'], // Maya
    f: ['shell', 'flower'], // Zuri
    g: ['stone', 'shell'], // the robots like neat stones
    h: ['stone', 'mushroom'],
    i: ['log', 'mushroom'], // Grandpa Ned
    j: ['stone', 'flower'], // Officer Reyes
    k: ['flower', 'log'], // Bram
    l: ['mushroom', 'stone'], // Mr. Graves
    m: ['mushroom', 'flower'], // Rowan
    n: ['flower', 'shell'], // Suki
    o: ['stone', 'log'], // Grut
    p: ['shell', 'log'], // Captain Saltbeard
    q: ['log', 'stone'], // Marcus
    r: ['stone', 'mushroom'], // Kage
}

/** The corner each friend would love in this valley: a key for every letter given. */
export function tastesFor(seed, letters)
{
    const out = {}
    for(const letter of letters)
    {
        const likes = LIKES[letter] ?? KINDS
        const r = (n) => unit(`${seed}:taste:${letter}`, n)
        const base = likes[Math.floor(r(0) * likes.length)]
        const others = KINDS.filter((kind) => kind !== base)
        const beside = r(1) < 0.2 ? '' : others[Math.floor(r(2) * others.length)]
        out[letter] = `${base}+${beside}`
    }
    return out
}

/** Who at camp now has the corner they wanted: [{ letter, corner }] for those not already claimed. */
export function claims(corners, tastes, atCamp, claimed)
{
    const out = []
    const taken = new Set()
    for(const letter of atCamp)
    {
        if(claimed[letter])
            continue
        const match = corners.find((c) => c.key === tastes[letter] && !taken.has(c.things[0]))
        if(match)
        {
            taken.add(match.things[0])
            out.push({ letter, corner: match })
        }
    }
    return out
}

/** Where a thing set down by a player at (x, z) facing `rotation` lands: a step in front. */
export function dropSpot(x, z, rotation, reach = 1.3)
{
    return { x: x - Math.sin(rotation) * reach, z: z - Math.cos(rotation) * reach }
}
