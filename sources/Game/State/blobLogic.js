// Elemental blobs: little jelly creatures of the valley, in four kinds, each living where its
// element is: water blobs on the lake shores (they float out onto the water too), moss blobs in the
// lowland meadows and woods, breeze blobs on the hills (they hop high and drift down), and ember
// blobs up on the high rocks. They hop about their spot in little groups. Walk up calmly and they
// come over to look at you, and stay with you a while; come running and they bounce away.
// The seed places the groups, cell by cell, so a hill has the same blobs every visit.
// Plain JS with no Game imports, so it runs in Node tests.

import { rng } from './wildlifeLogic.js'
import { hash } from './weatherTimeline.js'

export const BLOB = {
    cell: 100, // metres: one group at most to a square this size
    chance: 0.5, // of a cell having a group, if its spot suits a kind
    size: [2, 4], // blobs in a group
    range: 7, // metres they wander from their spot
    deep: -0.6, // ground below this is deep water
    gravity: 14,
    curious: 11, // metres: a calm player this close draws them over
    close: 1.9, // metres: how near they come
    shy: { run: 10, walk: 0 }, // metres at which a running player sends them bouncing off
    follow: 22, // metres from home they will follow a calm player
    calm: 3, // metres a second: slower than this is calm
    big: [1.45, 1.85], // the size of a group's big one
    small: [0.5, 1.05], // and of the rest
}

/**
 * The kinds, by where they live: `fits(h, nearWater)` says whether a spot of ground height `h` suits
 * it. Their hops: `hop` (launch speed up), `step` (metres a second along while in the air),
 * `float` (how gently they come down: 1 is not at all), and `pause` (seconds between hops).
 */
export const KINDS = {
    water: { fits: (h, wet) => wet && h > 0.1 && h < 3, hop: 3.4, step: 2.2, float: 1, pause: [0.4, 2.2], swims: true },
    moss: { fits: (h) => h >= 1 && h < 12, hop: 2.8, step: 1.6, float: 1, pause: [0.8, 3.2] },
    breeze: { fits: (h) => h >= 14 && h < 36, hop: 4.6, step: 2.6, float: 0.22, pause: [0.3, 1.8] },
    ember: { fits: (h) => h >= 38, hop: 3.8, step: 2.4, float: 1, pause: [0.3, 1.6] },
}

/** Whether there's deep water within `reach` metres of (x, z). */
export function nearWater(x, z, elevation, reach = 14)
{
    for(let a = 0; a < 8; a++)
        for(const r of [reach * 0.5, reach])
        {
            const h = elevation(x + Math.sin(a * Math.PI / 4) * r, z + Math.cos(a * Math.PI / 4) * r)
            if(typeof h === 'number' && h < BLOB.deep)
                return true
        }
    return false
}

/** Which kind would live at (x, z), or null: the water's edge first, then by height. */
export function kindAt(x, z, elevation)
{
    const h = elevation(x, z)
    if(typeof h !== 'number')
        return null
    const wet = h < 3 && nearWater(x, z, elevation)
    for(const [kind, spec] of Object.entries(KINDS))
        if(spec.fits(h, wet))
            return kind
    return null
}

/** The groups whose cells lie within `radius` of (x, z): [{ id, x, z, kind, size }]. */
export function groupsAround(seed, x, z, radius, elevation)
{
    const out = []
    const c = BLOB.cell
    const span = Math.ceil(radius / c)
    const cx0 = Math.floor(x / c)
    const cz0 = Math.floor(z / c)
    for(let i = -span; i <= span; i++)
        for(let j = -span; j <= span; j++)
        {
            const cx = cx0 + i
            const cz = cz0 + j
            const random = rng(hash(`${seed}:blobs:${cx}:${cz}`))
            if(random() > BLOB.chance)
                continue
            const px = (cx + 0.15 + random() * 0.7) * c
            const pz = (cz + 0.15 + random() * 0.7) * c
            if(Math.hypot(px - x, pz - z) > radius)
                continue
            const kind = kindAt(px, pz, elevation)
            if(!kind)
                continue
            const size = BLOB.size[0] + Math.floor(random() * (BLOB.size[1] - BLOB.size[0] + 1))
            out.push({ id: `${cx}:${cz}`, x: px, z: pz, kind, size })
        }
    return out
}

/** A blob's size: the first of a group is a big one, the rest little ones and middling ones. */
export function sizeOf(i, random)
{
    return i === 0 ? BLOB.big[0] + random() * (BLOB.big[1] - BLOB.big[0]) : BLOB.small[0] + random() * (BLOB.small[1] - BLOB.small[0])
}

/** A group on its spot: each blob with its place, size and a hop of its own. */
export function createGroup(spec, seed = 'blobs')
{
    const random = rng(hash(`${seed}:group:${spec.id}`))
    const blobs = Array.from({ length: spec.size }, (_, i) =>
    {
        const a = random() * Math.PI * 2
        const r = 0.8 + random() * 3
        return {
            x: spec.x + Math.sin(a) * r,
            z: spec.z + Math.cos(a) * r,
            y: 0, // metres above the ground (or the water) mid-hop
            vy: 0,
            heading: random() * Math.PI * 2,
            scale: sizeOf(i, random),
            squash: 0, // 1 just landed (flattened), eases back to 0
            wait: random() * 2, // seconds before the next hop
            target: null,
            seed: random() * 100,
        }
    })
    return { ...spec, home: { x: spec.x, z: spec.z }, blobs, mood: 'idle', random }
}

const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

/**
 * Move a group on by `dt`. `player` is { x, z, speed }; `elevation(x, z)` the ground height.
 * Returns events: 'curious' (they notice a calm player and come over), 'shy' (they bounce away),
 * 'land' ({ x, z, kind, big }) when a blob comes down from a hop.
 */
export function stepGroup(group, dt, player, elevation)
{
    const events = []
    const kind = KINDS[group.kind]
    const random = group.random
    const ok = (x, z) =>
    {
        const h = elevation(x, z)
        return typeof h === 'number' && (kind.swims || h >= BLOB.deep)
    }
    const nearest = Math.min(...group.blobs.map((b) => Math.hypot(b.x - player.x, b.z - player.z)))
    const fromHome = Math.hypot(player.x - group.home.x, player.z - group.home.z)
    const speed = player.speed ?? 0

    // how they feel about the player
    const was = group.mood
    if(speed > 6 && nearest < BLOB.shy.run)
        group.mood = 'shy'
    else if(group.mood === 'shy' && nearest > BLOB.shy.run * 1.6)
        group.mood = 'idle'
    else if(group.mood !== 'shy' && speed < BLOB.calm && nearest < BLOB.curious && fromHome < BLOB.follow)
        group.mood = 'curious'
    else if(group.mood === 'curious' && (fromHome > BLOB.follow || nearest > BLOB.curious * 1.8 || speed > 6))
        group.mood = 'idle'
    if(group.mood !== was && group.mood !== 'idle')
        events.push({ type: group.mood })

    for(const [i, b] of group.blobs.entries())
    {
        b.squash = Math.max(0, b.squash - dt * 4)
        if(b.y > 0 || b.vy > 0)
        {
            // mid-hop: along, and up then down (a breeze blob drifts down slowly)
            b.vy -= BLOB.gravity * (b.vy < 0 ? kind.float : 1) * dt
            b.y += b.vy * dt
            const pace = kind.step * (group.mood === 'shy' ? 1.8 : 1)
            const nx = b.x + Math.sin(b.heading) * pace * dt
            const nz = b.z + Math.cos(b.heading) * pace * dt
            if(ok(nx, nz))
            {
                b.x = nx
                b.z = nz
            }
            if(b.y <= 0)
            {
                const big = b.vy < -kind.hop * 0.9
                b.y = 0
                b.vy = 0
                b.squash = 1
                b.wait = kind.pause[0] + random() * (kind.pause[1] - kind.pause[0])
                if(group.mood !== 'idle')
                    b.wait *= 0.3 // eager: on their way to you, or away from you
                events.push({ type: 'land', x: b.x, z: b.z, kind: group.kind, big })
            }
            continue
        }

        // on the ground: where to next
        if(group.mood === 'curious')
        {
            // round the player, each to its own side, facing them
            const a = Math.atan2(b.x - player.x, b.z - player.z) + (i - (group.blobs.length - 1) / 2) * 0.15
            const spot = { x: player.x + Math.sin(a) * BLOB.close, z: player.z + Math.cos(a) * BLOB.close }
            const far = Math.hypot(spot.x - b.x, spot.z - b.z)
            const face = Math.atan2(player.x - b.x, player.z - b.z)
            if(far < 0.6)
            {
                b.heading += angleTo(b.heading, face) * Math.min(1, dt * 6)
                b.target = null
                b.wait -= dt
                if(b.wait <= 0)
                {
                    // a little hop on the spot, now and then: pleased to see you
                    b.vy = kind.hop * 0.6
                    b.y = 0.001
                    b.wait = 1 + random() * 2.5
                    b.heading = face
                }
                continue
            }
            b.target = spot
        }
        else if(group.mood === 'shy')
            b.target = { x: b.x + (b.x - player.x), z: b.z + (b.z - player.z) }
        else if(!b.target || Math.hypot(b.target.x - b.x, b.target.z - b.z) < 0.8)
        {
            const a = random() * Math.PI * 2
            const r = random() * BLOB.range
            b.target = { x: group.home.x + Math.sin(a) * r, z: group.home.z + Math.cos(a) * r }
        }

        b.wait -= dt
        if(b.wait > 0)
            continue
        // hop towards the target
        const want = Math.atan2(b.target.x - b.x, b.target.z - b.z)
        b.heading = want
        b.vy = kind.hop * (0.85 + random() * 0.3) / Math.sqrt(b.scale) // the big ones hop lower
        b.y = 0.001
        if(!ok(b.x + Math.sin(want), b.z + Math.cos(want)))
            b.target = null
    }
    return events
}
