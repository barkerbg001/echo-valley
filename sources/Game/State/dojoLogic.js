// The karate cow's dojo: where it stands in a valley, its solid walls and props, its raised floor
// and steps, its rooms, and the belts you earn there. Its floor plan (dojoPlan.json) is shared with
// Blender (art/dojo/build_dojo.py), so the model and the walls agree. The building is put on top of
// the ground (the terrain cannot be hollowed out): a stone base up to a level floor. Plain JS with no
// Game imports, so it runs in Node tests.
import PLAN from './dojoPlan.json'
import { unit } from './weatherTimeline.js'
import { WATER } from './waterLogic.js'

export { PLAN }

export const DOJO = {
    near: 110, // metres from camp, at least
    far: 340, // and at most
    post: 0.28, // radius of each wall body
    gap: 0.42, // metres between wall bodies
    reward: 8, // echoes for finding it
    strikes: 5, // makiwara strikes that make a lesson
}

/** A point of the plan (local x, z) out in the valley. Local +z, the front, faces `facing`. */
export function toWorld(dojo, lx, lz)
{
    const s = Math.sin(dojo.facing)
    const c = Math.cos(dojo.facing)
    return { x: dojo.x + lx * c + lz * s, z: dojo.z - lx * s + lz * c }
}

/** A point of the valley in the plan's terms. */
export function toLocal(dojo, x, z)
{
    const dx = x - dojo.x
    const dz = z - dojo.z
    const s = Math.sin(dojo.facing)
    const c = Math.cos(dojo.facing)
    return { x: dx * c - dz * s, z: dx * s + dz * c }
}

const within = ([x0, x1, z0, z1], p, pad = 0) => p.x > x0 - pad && p.x < x1 + pad && p.z > z0 - pad && p.z < z1 + pad

/** Sample points over a box of the plan, every `step` metres. */
function samples([x0, x1, z0, z1], step)
{
    const out = []
    for(let x = x0; x <= x1 + 1e-6; x += step)
        for(let z = z0; z <= z1 + 1e-6; z += step)
            out.push({ x, z })
    return out
}

/** The wall bodies: upright cylinders along every wall, leaving the doorways open. In plan terms. */
export function wallPosts(plan = PLAN)
{
    const out = []
    for(const wall of plan.walls)
    {
        const [[x0, z0], [x1, z1]] = [wall.from, wall.to]
        const alongX = z0 === z1
        const [a0, a1] = alongX ? [x0, x1] : [z0, z1]
        const count = Math.ceil((a1 - a0) / DOJO.gap)
        for(let i = 0; i <= count; i++)
        {
            const a = a0 + ((a1 - a0) * i) / count
            if((wall.doors ?? []).some(([d0, d1]) => a > d0 - DOJO.post * 0.6 && a < d1 + DOJO.post * 0.6))
                continue
            out.push(alongX ? { x: a, z: z0 } : { x: x0, z: a })
        }
    }
    return out
}

/**
 * The dojo for a seed: { x, z, facing, base (the ground line its model stands on), floor (the
 * floor's height), bodies, ... }. On dry, gentle ground well out from camp, its gate turned towards
 * camp, clear of homes and anything in `avoid` ([{ x, z, gap }]).
 */
export function dojoFor(gameSeed, camp, elevation, avoid = [], plan = PLAN)
{
    const key = `${gameSeed}:dojo`
    const house = samples([plan.veranda[0], plan.veranda[1], plan.house[2], plan.porch[3]], 3)
    const yard = samples(plan.yard, 4)
    let best = null
    for(let k = 0; k < 260; k++)
    {
        const a = unit(key, k * 2) * Math.PI * 2
        const r = DOJO.near + unit(key, k * 2 + 1) * (DOJO.far - DOJO.near)
        const x = camp.x + Math.sin(a) * r
        const z = camp.z + Math.cos(a) * r
        const facing = Math.atan2(camp.x - x, camp.z - z)
        const site = { x, z, facing }
        const ground = (p) =>
        {
            const w = toWorld(site, p.x, p.z)
            return elevation(w.x, w.z)
        }
        const under = house.map(ground)
        const around = yard.map(ground)
        const low = Math.min(...around)
        const high = Math.max(...under)
        let score = (high - Math.min(...under)) * 2 + (Math.max(...around) - low) * 0.5
        if(low < WATER.level + 0.8)
            score += 1000 // no wet feet
        if(high > 60)
            score += 200 // not up a mountain
        for(const spot of avoid)
            if(Math.hypot(spot.x - x, spot.z - z) < 16 + (spot.gap ?? 4))
                score += 500
        if(!best || score < best.score)
            best = { ...site, score, high }
        if(score < 2.5)
            break
    }
    const dojo = { name: plan.name, x: best.x, z: best.z, facing: best.facing, plan }
    dojo.base = best.high // the floor stands level above the highest ground under it
    dojo.floor = dojo.base + plan.floor
    const body = (p, radius, height = 20, what = 'wall') => ({ ...toWorld(dojo, p.x, p.z), radius, height, dojo: what })
    dojo.bodies = [
        ...wallPosts(plan).map((p) => body(p, DOJO.post)),
        ...plan.solid.map((s) => body(s, s.r, s.what === 'post' || s.what === 'gate post' ? 20 : 2.5, s.what)),
    ]
    dojo.sensei = { ...toWorld(dojo, plan.sensei.x, plan.sensei.z), heading: dojo.facing + plan.sensei.facing }
    dojo.calves = plan.calves.map(([x, z]) => ({ ...toWorld(dojo, x, z), heading: dojo.facing + Math.PI }))
    dojo.makiwara = [...plan.makiwara, ...plan.solid.filter((s) => s.what === 'makiwara' && s.z > 8)].map((m) => toWorld(dojo, m.x, m.z))
    dojo.gate = toWorld(dojo, 0, 15)
    return dojo
}

/**
 * The ground at (x, z) with the dojo on it: its floor over the house, the veranda and the porch, its
 * steps sloping down to the ground in front, and the plain `terrain` everywhere else.
 */
export function groundAt(dojo, x, z, terrain)
{
    if(typeof terrain !== 'number')
        return terrain
    const p = toLocal(dojo, x, z)
    const plan = dojo.plan
    if(within(plan.house, p) || within(plan.veranda, p) || within(plan.porch, p))
        return Math.max(terrain, within(plan.house, p) ? dojo.floor : dojo.floor - 0.02)
    const [sx0, sx1, sz0, sz1] = plan.steps
    if(within([sx0 - 0.3, sx1 + 0.3, sz0, sz1], p))
    {
        const t = (p.z - sz0) / (sz1 - sz0)
        return Math.max(terrain, dojo.floor + (terrain - dojo.floor) * t)
    }
    return terrain
}

/** Whether (x, z) is indoors (the house, not the veranda). */
export function inside(dojo, x, z, pad = 0)
{
    return within(dojo.plan.house, toLocal(dojo, x, z), pad)
}

/** The room at (x, z), or null outside. */
export function roomAt(dojo, x, z)
{
    const p = toLocal(dojo, x, z)
    return dojo.plan.rooms.find((room) => within(room.box, p)) ?? null
}

/** The belt for a number of lessons: { index, belt, next (or null at black), toGo }. */
export function beltFor(lessons, plan = PLAN)
{
    let index = 0
    for(const [i, belt] of plan.belts.entries())
        if(lessons >= belt.lessons)
            index = i
    const next = plan.belts[index + 1] ?? null
    return { index, belt: plan.belts[index], next, toGo: next ? next.lessons - lessons : 0 }
}

/** What Sensei says, by your belt. */
export function senseiWords(lessons, first, plan = PLAN)
{
    const { belt, next, toGo } = beltFor(lessons, plan)
    if(first)
        return {
            text: 'Moo! Welcome to the Moo-Do Dojo. Bow as you come in, and shoes off in the genkan. I am Sensei Moo, and these four are my students.',
            hint: `You wear the ${belt.name.toLowerCase()} belt. Every lesson brings you closer to the next: take one of my chops out in the valley (or outrun me), or strike the makiwara here ${DOJO.strikes} times.`,
        }
    if(!next)
        return { text: 'A black belt! The calves bow when you pass now. Come and train whenever you like.', hint: 'You have every belt in the dojo.' }
    const lines = [
        'Moo. Again! Feet wide, hoof high, then down: HI-YAH!',
        'A good student comes back. A great one sweeps the floor after.',
        'The makiwara does not hit back. I do. Both will teach you.',
        'Breathe from the belly. Like chewing the cud, but braver.',
    ]
    return {
        text: lines[lessons % lines.length],
        hint: `You wear the ${belt.name.toLowerCase()} belt: ${toGo} more ${toGo === 1 ? 'lesson' : 'lessons'} to ${next.name.toLowerCase()}.`,
    }
}
