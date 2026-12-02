// Scenery: the valley floors and slopes filled in. Like the echoes and herds, everything is placed by
// the seed on a grid of cells, so the same valley always has the same groves in the same places.
// What a cell holds depends on its ground: groves, meadows, rocks and fallen logs low down, pine
// stands and boulders up the slopes, nothing in water or on steep ground, and now and then a ring of
// old standing stones. Nothing is put where camp, homes, the cave or the lookouts are.
//
// Plain JS with no Game imports, so it runs in Node tests.
import { unit } from './weatherTimeline.js'

export const SCENERY_CELL = 36 // metres
export const FLOWER_COLOURS = ['#ffd84d', '#ff8fb1', '#ffffff', '#b58cff', '#ff7a4d', '#7ec8ff']

/**
 * Solid kinds, and the size of the body each has (scaled by the item's scale): matched to the
 * KayKit models drawn near the player (natureKit.js), measured at the foot of the trunk, so you
 * bump into the bark rather than walking into it.
 */
export const BODY = {
    pine: { radius: 0.33, height: 9 },
    oak: { radius: 0.65, height: 9 },
    birch: { radius: 0.3, height: 9 },
    rock: { radius: 1.15, height: 1.1 },
    stone: { radius: 1.1, height: 2.6 },
    log: { radius: 0.5, height: 0.6 },
}

const STEEP = 0.75 // metres of rise per metre: too steep for trees

/** How steep the ground is at (x, z): the biggest rise per metre over a couple of metres. */
export function steepness(elevation, x, z, reach = 2)
{
    const dx = (elevation(x + reach, z) - elevation(x - reach, z)) / (2 * reach)
    const dz = (elevation(x, z + reach) - elevation(x, z - reach)) / (2 * reach)
    return Math.hypot(dx, dz)
}

/** Whether (x, z) is clear of everything in `avoid`: circles ({ x, z, r }), or ({ near(x, z, pad) }). */
const clear = (avoid, x, z, pad = 0) => avoid.every((a) => (a.near ? !a.near(x, z, pad) : Math.hypot(a.x - x, a.z - z) > a.r + pad))

/**
 * The scenery in cell (cx, cz): [{ id, kind, x, y, z, scale, turn, colour, lean }]. `elevation` is
 * the terrain height; `avoid` lists places to keep clear.
 */
export function sceneryInCell(seed, cx, cz, elevation, avoid = [])
{
    const key = `${seed}:scenery:${cx}:${cz}`
    const x0 = (cx + 0.5) * SCENERY_CELL
    const z0 = (cz + 0.5) * SCENERY_CELL
    const ground = elevation(x0, z0)
    const out = []
    let n = 0
    const r = () => unit(key, n++)
    const add = (kind, x, z, scale, extra = {}) =>
    {
        const y = elevation(x, z)
        if(!(y > 0.35))
            return // never in or right at the water
        const solid = BODY[kind]
        if(solid && kind !== 'rock' && steepness(elevation, x, z) > STEEP)
            return
        if(!clear(avoid, x, z, (solid?.radius ?? 0.3) * scale))
            return
        out.push({ id: `s:${cx}:${cz}:${out.length}`, kind, x, y, z, scale, turn: r() * Math.PI * 2, ...extra })
    }
    // somewhere in the cell, away from its edges
    const spot = () => [x0 + (r() - 0.5) * SCENERY_CELL * 0.7, z0 + (r() - 0.5) * SCENERY_CELL * 0.7]
    const around = (cx0, cz0, spread) =>
    {
        const a = r() * Math.PI * 2
        const d = Math.sqrt(r()) * spread
        return [cx0 + Math.sin(a) * d, cz0 + Math.cos(a) * d]
    }

    if(!(ground > 0.4))
        return out // water

    const pick = r()
    // a ring of old standing stones, now and then, on the low ground
    if(ground < 30 && pick < 0.025)
    {
        const [sx, sz] = spot()
        const count = 6 + Math.floor(r() * 3)
        for(let i = 0; i < count; i++)
        {
            if(r() < 0.15)
                continue // one or two have fallen away
            const a = (i / count) * Math.PI * 2
            add('stone', sx + Math.sin(a) * 5, sz + Math.cos(a) * 5, 0.8 + r() * 0.5, { lean: (r() - 0.5) * 0.25 })
        }
        return out
    }

    if(ground < 25)
    {
        // the valley floor
        if(pick < 0.5)
        {
            // a grove of leafy trees and birches, with bushes round it
            const [gx, gz] = spot()
            const trees = 4 + Math.floor(r() * 7)
            for(let i = 0; i < trees; i++)
            {
                const [x, z] = around(gx, gz, 9)
                add(r() < 0.3 ? 'birch' : 'oak', x, z, 1 + r() * 0.6, { colour: r() })
            }
            for(let i = 0; i < 3; i++)
            {
                const [x, z] = around(gx, gz, 12)
                add('bush', x, z, 0.7 + r() * 0.6, { colour: r() })
            }
        }
        else if(pick < 0.76)
        {
            // a wildflower meadow, a colour or two
            const [mx, mz] = spot()
            const colours = [Math.floor(r() * FLOWER_COLOURS.length), Math.floor(r() * FLOWER_COLOURS.length)]
            const flowers = 14 + Math.floor(r() * 16)
            for(let i = 0; i < flowers; i++)
            {
                const [x, z] = around(mx, mz, 7)
                add('flower', x, z, 0.8 + r() * 0.5, { colour: colours[r() < 0.7 ? 0 : 1] })
            }
            if(r() < 0.5)
                add('oak', ...around(mx, mz, 3), 1 + r() * 0.4, { colour: r() }) // a lone tree in the meadow
        }
        else if(pick < 0.86)
        {
            // a scatter of rocks
            const [rx, rz] = spot()
            const rocks = 2 + Math.floor(r() * 4)
            for(let i = 0; i < rocks; i++)
                add('rock', ...around(rx, rz, 4), 0.5 + r() * 1.1)
        }
        else if(pick < 0.95)
        {
            // a fallen log and a stump or two
            const [lx, lz] = spot()
            add('log', lx, lz, 0.9 + r() * 0.4)
            add('stump', ...around(lx, lz, 3), 0.8 + r() * 0.4)
            add('bush', ...around(lx, lz, 4), 0.8 + r() * 0.4, { colour: r() })
        }
    }
    else if(ground < 70)
    {
        // up the slopes
        if(pick < 0.62)
        {
            const [px, pz] = spot()
            const pines = 3 + Math.floor(r() * 6)
            for(let i = 0; i < pines; i++)
                add('pine', ...around(px, pz, 9), 1 + r() * 0.7, { colour: r() })
        }
        else if(pick < 0.85)
        {
            const [rx, rz] = spot()
            for(let i = 0; i < 2 + Math.floor(r() * 3); i++)
                add('rock', ...around(rx, rz, 5), 0.7 + r() * 1.4)
        }
    }
    else if(pick < 0.35)
        add('rock', ...spot(), 1 + r() * 1.5) // high up: a boulder here and there
    // and on the lower ground, often a lone tree of its own somewhere in the cell
    if(ground < 40 && r() < 0.45)
        add(ground < 25 ? (r() < 0.25 ? 'birch' : 'oak') : 'pine', ...spot(), 1.1 + r() * 0.6, { colour: r() })
    return out
}

/** Every item of scenery in the cells within `radius` of (x, z). */
export function sceneryAround(seed, x, z, radius, elevation, avoid = [], cache = null)
{
    const out = []
    for(let cx = Math.floor((x - radius) / SCENERY_CELL); cx <= Math.floor((x + radius) / SCENERY_CELL); cx++)
        for(let cz = Math.floor((z - radius) / SCENERY_CELL); cz <= Math.floor((z + radius) / SCENERY_CELL); cz++)
        {
            const k = `${cx}:${cz}`
            let items = cache?.get(k)
            if(!items)
            {
                items = sceneryInCell(seed, cx, cz, elevation, avoid)
                cache?.set(k, items)
            }
            out.push(...items)
        }
    return out
}

/** The solid bodies of some scenery, for the player to bump into (or jump over the low ones). */
export function bodiesOf(items)
{
    return items.filter((item) => BODY[item.kind]).map((item) => ({
        x: item.x,
        z: item.z,
        radius: BODY[item.kind].radius * item.scale,
        height: BODY[item.kind].height * item.scale,
        scenery: item.kind,
    }))
}
