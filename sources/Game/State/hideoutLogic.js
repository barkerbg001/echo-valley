// Kage the ninja's hideout: a plain-looking woodshed in a bamboo grove by a little waterfall, a short
// walk from Kage's home, with three secrets: a trapdoor down to a tea cellar, a spinning wall into a
// shadow room, and a hidden ladder up to a loft. Its floor plan (hideoutPlan.json) is shared with
// Blender (art/hideout/build_hideout.py), so the model and the walls agree. The terrain cannot be
// hollowed out, so the house stands on a stone base, high enough to hide the cellar inside it.
// Plain JS with no Game imports, so it runs in Node tests.
import PLAN from './hideoutPlan.json'
import { unit } from './weatherTimeline.js'
import { WATER } from './waterLogic.js'
import { toWorld, toLocal } from './dojoLogic.js'

export { PLAN, toWorld, toLocal }

export const HIDEOUT = {
    owner: 'r', // Kage, the ninja
    post: 0.26, // radius of each wall body
    gap: 0.4, // metres between wall bodies
    reward: 8, // echoes for finding it
    trickReward: 2, // and for each secret found
    near: 18, // metres from Kage's home, at least
    clear: 12, // from anyone else's home
    reach: 1.3, // metres from a ladder or the spinning wall to use it
    step: 0.6, // how far below a floor still counts as on it
}

const within = ([x0, x1, z0, z1], p, pad = 0) => p.x > x0 - pad && p.x < x1 + pad && p.z > z0 - pad && p.z < z1 + pad

function samples([x0, x1, z0, z1], step)
{
    const out = []
    for(let x = x0; x <= x1 + 1e-6; x += step)
        for(let z = z0; z <= z1 + 1e-6; z += step)
            out.push({ x, z })
    return out
}

/** The wall bodies along every wall, leaving the doorways open, each with its level. In plan terms. */
export function wallPosts(plan = PLAN)
{
    const out = []
    for(const wall of plan.walls)
    {
        const [[x0, z0], [x1, z1]] = [wall.from, wall.to]
        const alongX = z0 === z1
        const [a0, a1] = alongX ? [x0, x1] : [z0, z1]
        const count = Math.ceil((a1 - a0) / HIDEOUT.gap)
        for(let i = 0; i <= count; i++)
        {
            const a = a0 + ((a1 - a0) * i) / count
            if((wall.doors ?? []).some(([d0, d1]) => a > d0 - HIDEOUT.post * 0.6 && a < d1 + HIDEOUT.post * 0.6))
                continue
            out.push({ ...(alongX ? { x: a, z: z0 } : { x: x0, z: a }), level: wall.level })
        }
    }
    return out
}

/**
 * The hideout for a seed: { x, z, facing, base, floor, cellar, loft (heights), bodies, ... }. On dry,
 * gentle ground a short walk from Kage's home, its door turned towards it, clear of camp, the other
 * homes and anything in `avoid` ([{ x, z, gap }]).
 */
export function hideoutFor(gameSeed, camp, elevation, homes, avoid = [], plan = PLAN)
{
    const home = homes[HIDEOUT.owner]
    const others = Object.values(homes).filter((h) => h.letter !== HIDEOUT.owner)
    const key = `${gameSeed}:hideout`
    const house = samples([plan.house[0], plan.house[1], plan.house[2], plan.porch[3]], 2)
    const yard = samples(plan.yard, 4)
    let best = null
    for(let k = 0; k < 300; k++)
    {
        const a = unit(key, k * 2) * Math.PI * 2
        const r = HIDEOUT.near + Math.min(k, 200) * 0.25 + unit(key, k * 2 + 1) * 10
        const x = home.homeX + Math.sin(a) * r
        const z = home.homeZ + Math.cos(a) * r
        const facing = Math.atan2(home.homeX - x, home.homeZ - z)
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
        let score = (high - Math.min(...under)) * 2 + (Math.max(...around) - low) * 0.4 + r * 0.01
        if(low < WATER.level + 0.8)
            score += 1000 // no wet feet
        if(Math.hypot(camp.x - x, camp.z - z) < 60)
            score += 800
        for(const other of others)
            if(Math.hypot(other.homeX - x, other.homeZ - z) < HIDEOUT.clear + 12)
                score += 500
        for(const spot of avoid)
            if(Math.hypot(spot.x - x, spot.z - z) < 14 + (spot.gap ?? 4))
                score += 500
        if(!best || score < best.score)
            best = { ...site, score, high }
        if(score < 2)
            break
    }
    return build({ x: best.x, z: best.z, facing: best.facing, base: best.high }, plan)
}

/** The hideout at a site: its heights, bodies and the points the game needs, in the valley. */
export function build(site, plan = PLAN)
{
    const hideout = { name: plan.name, ...site, plan }
    hideout.floor = hideout.base + plan.floor
    hideout.cellar = hideout.base + plan.cellarFloor
    hideout.loft = hideout.base + plan.loft
    const body = (p, radius, level, what = 'wall') => ({ ...toWorld(hideout, p.x, p.z), radius, height: 20, level, hideout: what })
    hideout.bodies = [
        ...wallPosts(plan).map((p) => body(p, HIDEOUT.post, p.level)),
        ...plan.solid.map((s) => body(s, s.r, s.level, s.what)),
        ...plan.bamboo.map(([x, z, r]) => body({ x, z }, r, 'all', 'bamboo')),
    ]
    hideout.door = toWorld(hideout, 0, plan.steps[3] + 0.8)
    hideout.falls = toWorld(hideout, ...plan.falls.start)
    hideout.stars = plan.stars.map((s) => ({ ...toWorld(hideout, s.x, s.z), y: levelHeight(hideout, s.level, toWorld(hideout, s.x, s.z)), where: s.where }))
    return hideout
}

/** The floor height of a level (ground: the terrain under `at`, if `terrain` is given). */
export function levelHeight(hideout, level, at, terrain)
{
    if(level === 'cellar')
        return hideout.cellar
    if(level === 'loft')
        return hideout.loft
    if(level === 'house')
        return hideout.floor
    return typeof terrain === 'function' ? terrain(at.x, at.z) : null
}

/**
 * Which level someone at (x, z) and height y is on: 'cellar' (down in the tea cellar), 'loft' (up in
 * the loft), 'house' (on the main floor, the porch or the steps) or 'ground' (outside).
 */
export function levelAt(hideout, x, z, y)
{
    const plan = hideout.plan
    const p = toLocal(hideout, x, z)
    if(within(plan.cellar, p) && y < hideout.floor - HIDEOUT.step)
        return 'cellar'
    if(within(plan.loftBox, p) && y > hideout.loft - HIDEOUT.step)
        return 'loft'
    if(within(plan.house, p) || within(plan.porch, p))
        return 'house'
    return 'ground'
}

/**
 * The ground at (x, z) for someone at height y: the tea cellar's floor if they are down there (or
 * standing on the trapdoor, which drops them in), the loft if they are up on it, the main floor over
 * the house and the porch, the steps sloping down in front, and the plain `terrain` everywhere else.
 */
export function groundAt(hideout, x, z, y, terrain)
{
    if(typeof terrain !== 'number')
        return terrain
    const plan = hideout.plan
    const p = toLocal(hideout, x, z)
    if(within(plan.cellar, p) && (within(plan.hatch, p) || y < hideout.floor - HIDEOUT.step))
        return Math.max(terrain, hideout.cellar)
    if(within(plan.loftBox, p) && y > hideout.loft - HIDEOUT.step)
        return Math.max(terrain, hideout.loft)
    if(within(plan.house, p) || within(plan.porch, p))
        return Math.max(terrain, hideout.floor)
    const [sx0, sx1, sz0, sz1] = plan.steps
    if(within([sx0 - 0.3, sx1 + 0.3, sz0, sz1], p))
    {
        const t = (p.z - sz0) / (sz1 - sz0)
        return Math.max(terrain, hideout.floor + (terrain - hideout.floor) * t)
    }
    return terrain
}

/** Whether (x, z) is on the trapdoor. */
export function onHatch(hideout, x, z)
{
    return within(hideout.plan.hatch, toLocal(hideout, x, z))
}

/**
 * The bodies someone at (x, z), height y, can bump into: down in the cellar only its walls; up in
 * the loft the loft's things too; anywhere else the walls and things of the house and the grounds.
 * Only those within `range`.
 */
export function bodiesAt(hideout, x, z, y, range = 2.5)
{
    const level = levelAt(hideout, x, z, y)
    const counts = (b) => (level === 'cellar' ? b.level === 'cellar' : b.level === 'all' || b.level === 'house' || (level === 'loft' && b.level === 'loft'))
    return hideout.bodies.filter((b) => counts(b)
        && Math.abs(b.x - x) < range + b.radius && Math.abs(b.z - z) < range + b.radius)
}

/** Whether (x, z) is indoors at any level. */
export function inside(hideout, x, z, pad = 0)
{
    return within(hideout.plan.house, toLocal(hideout, x, z), pad)
}

/** The room at (x, z), height y, or null outside. */
export function roomAt(hideout, x, z, y)
{
    const p = toLocal(hideout, x, z)
    const level = levelAt(hideout, x, z, y)
    return hideout.plan.rooms.find((room) => room.level === level && within(room.box, p)) ?? null
}

/**
 * The secret someone at (x, z), height y, could use right now, or null: { id: 'spin', to } (through
 * the spinning wall, either way), { id: 'ladder', to } (up to the loft) or { id: 'climb', to } (up out
 * of the cellar). `to` is the spot in the valley they come out at, with its height.
 */
export function trickAt(hideout, x, z, y)
{
    const plan = hideout.plan
    const p = toLocal(hideout, x, z)
    const level = levelAt(hideout, x, z, y)
    const near = (lx, lz) => Math.hypot(p.x - lx, p.z - lz) < HIDEOUT.reach
    const out = (id, lx, lz, height) => ({ id, to: { ...toWorld(hideout, lx, lz), y: height } })
    if(level === 'cellar')
        return near(plan.cellarLadder.x, plan.cellarLadder.z) ? out('climb', ...plan.cellarLadder.to, hideout.floor) : null
    if(level !== 'house')
        return null
    const spin = plan.spin
    if(Math.abs(p.x - spin.x) < spin.half + 0.3)
    {
        if(near(spin.x, spin.front))
            return out('spin', spin.x, spin.back, hideout.floor)
        if(near(spin.x, spin.back))
            return out('spin', spin.x, spin.front, hideout.floor)
    }
    if(near(plan.ladder.x, plan.ladder.z))
        return out('ladder', ...plan.ladder.to, hideout.loft)
    return null
}
