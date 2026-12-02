// Sky lookouts: islands floating over the valley, each at the top of a trail of floating stepping
// stones. They can be seen from far away long before they can be climbed: each trail's steps rise
// more than the last, so the higher ones open up as the player's jumps grow (the echo stone's
// upgrades, a Spring, or the Feather waiting at the foot of the last trail). Reaching the top earns
// a bundle of echoes and a view over the valley.
//
// Plain JS with no Game imports, so it runs in Node tests.
import { unit } from './weatherTimeline.js'

export const STEP_RADIUS = 0.9 // metres: each stepping stone is a disc this wide
export const STEP_THICKNESS = 0.45
export const ISLE_RADIUS = 3.6
export const ISLE_THICKNESS = 1.2 // the solid part under the grass; the rock tapers away below it
export const GAP = 1.4 // metres from the edge of one stone to the edge of the next
export const STEP_UP = 0.4 // walking onto something this much higher just steps up
export const LANDING = 0.15 // how far above a stone the top of a jump must be to land on it
export const BODY_HEIGHT = 1.6
export const REWARD = 8 // echoes waiting on each lookout

/**
 * The four trails, in the order they open up. `rise` is how much higher each stone is than the one
 * before (the ground counts as the first); `needs` says what usually gets you up.
 */
export const TIERS = [
    { name: 'Stepping stones', rise: 0.9, steps: 4, needs: 'a jump' },
    { name: 'High steps', rise: 1.7, steps: 4, needs: 'a double jump' },
    { name: 'Sky steps', rise: 2.6, steps: 3, needs: 'springier jumps' },
    { name: 'Feather steps', rise: 3.6, steps: 3, needs: 'a Feather', feather: true },
]

const CAMP_CLEAR = 30 // metres: trails stay this far from the fire
const APART = 30 // and this far from one another

/** The stones and island of a trail that starts at `foot` (on the ground there, `base`) heading `heading`, bending by `bend` per stone. */
export function trail(tier, foot, base, heading, bend)
{
    const stones = []
    let x = foot.x
    let z = foot.z
    let angle = heading
    let reach = GAP + STEP_RADIUS // the foot is a point on the ground
    for(let i = 0; i < tier.steps; i++)
    {
        x += Math.sin(angle) * reach
        z += Math.cos(angle) * reach
        stones.push({ x, z, radius: STEP_RADIUS, top: base + tier.rise * (i + 1), thickness: STEP_THICKNESS })
        angle += bend
        reach = STEP_RADIUS * 2 + GAP
    }
    reach = STEP_RADIUS + GAP + ISLE_RADIUS
    const isle = {
        x: x + Math.sin(angle) * reach,
        z: z + Math.cos(angle) * reach,
        radius: ISLE_RADIUS,
        top: base + tier.rise * (tier.steps + 1),
        thickness: ISLE_THICKNESS,
        isle: true,
    }
    return { stones, isle }
}

/** How far the ground pokes up into a trail anywhere under it (0 or less: clear everywhere). */
function intrusion(elevation, stones, isle)
{
    let worst = -Infinity
    for(const s of [...stones, isle])
    {
        const under = s.top - s.thickness - 0.2 // keep a little air under each
        for(let k = 0; k <= 6; k++)
        {
            const a = (k / 6) * Math.PI * 2
            const r = k === 6 ? 0 : s.radius
            worst = Math.max(worst, elevation(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r) - under)
        }
    }
    return worst
}

/**
 * The seed's four lookouts round the camp, nearest first: each is { tier, index, name, foot,
 * stones, isle, feather }, where `foot` is where the trail starts (dry ground) and `feather` is
 * where a Feather waits for the trail that needs one.
 */
export function lookoutsFor(seed, camp, elevation)
{
    const out = []
    for(const [index, tier] of TIERS.entries())
    {
        const key = `${seed}:lookout:${index}`
        let best = null
        for(let attempt = 0; attempt < 60 && !(best && best.worst <= 0); attempt++)
        {
            // spread round the camp, each further out than the last
            const angle = index * Math.PI * 0.5 + unit(key, attempt * 4) * Math.PI * 2 * (attempt < 20 ? 0.25 : 1)
            const distance = 50 + index * 28 + unit(key, attempt * 4 + 1) * 24
            const foot = { x: camp.x + Math.sin(angle) * distance, z: camp.z + Math.cos(angle) * distance }
            const base = elevation(foot.x, foot.z)
            if(!(base > 0.6))
                continue // the foot of the trail is on dry land
            const bend = (unit(key, attempt * 4 + 2) - 0.5) * 0.6
            for(let h = 0; h < 12; h++)
            {
                const heading = (h / 12) * Math.PI * 2 + unit(key, attempt * 4 + 3)
                const { stones, isle } = trail(tier, foot, base, heading, bend)
                const near = [foot, ...stones, isle].some((s) => Math.hypot(s.x - camp.x, s.z - camp.z) < CAMP_CLEAR + (s.radius ?? 0))
                    || out.some((other) => Math.hypot(isle.x - other.isle.x, isle.z - other.isle.z) < APART || Math.hypot(foot.x - other.foot.x, foot.z - other.foot.z) < APART)
                if(near)
                    continue
                const worst = intrusion(elevation, stones, isle)
                if(!best || worst < best.worst)
                    best = { worst, foot, base, stones, isle }
                if(worst <= 0)
                    break
            }
        }
        // in the rare valley with nowhere clear, lift the trail clear of the ground: still a climb
        const lift = Math.max(0, best.worst)
        const raise = (s) => ({ ...s, top: s.top + lift })
        const stones = best.stones.map(raise)
        const isle = raise(best.isle)
        const ahead = Math.atan2(stones[0].x - best.foot.x, stones[0].z - best.foot.z)
        out.push({
            tier,
            index,
            name: tier.name,
            foot: { ...best.foot, y: best.base },
            stones,
            isle,
            // the Feather waits a few steps back from the first stone
            feather: tier.feather ? { x: best.foot.x - Math.sin(ahead) * 2.5, z: best.foot.z - Math.cos(ahead) * 2.5 } : null,
            lifted: lift,
        })
    }
    return out
}

/** Every surface to stand on, from a list of lookouts. */
export const surfacesOf = (lookouts) => lookouts.flatMap((lookout) => [...lookout.stones, lookout.isle])

/**
 * The height to stand at over (x, z) for feet at `y`: the terrain, or a stone or island under the
 * feet (or just a step up from them), whichever is higher.
 */
export function groundAt(surfaces, x, z, y, terrain)
{
    let ground = terrain
    for(const s of surfaces)
    {
        if(s.top <= ground || s.top > y + STEP_UP)
            continue
        const dx = x - s.x
        const dz = z - s.z
        if(dx * dx + dz * dz <= s.radius * s.radius)
            ground = s.top
    }
    return ground
}

/**
 * Move a body of `radius` at (x, z), feet at `y`, out of the side of any stone or island it has
 * walked or jumped into. Returns { x, z, bonk } (`bonk`: it hit the underside of one from below).
 */
export function pushOut(surfaces, x, z, y, radius)
{
    let bonk = false
    for(const s of surfaces)
    {
        const bottom = s.top - s.thickness
        if(y + BODY_HEIGHT <= bottom || y >= s.top - STEP_UP)
            continue // above it, or below it with room to spare
        const dx = x - s.x
        const dz = z - s.z
        const reach = s.radius + radius
        const distance = Math.hypot(dx, dz)
        if(distance >= reach)
            continue
        if(y + BODY_HEIGHT - bottom < 0.35 && distance < s.radius)
        {
            bonk = true // head against its underside: stop rising, do not shove sideways
            continue
        }
        const scale = distance < 1e-6 ? 0 : reach / distance
        x = distance < 1e-6 ? s.x + reach : s.x + dx * scale
        z = distance < 1e-6 ? s.z : s.z + dz * scale
    }
    return { x, z, bonk }
}

/** Whether feet at (x, y, z) stand on this lookout's island. */
export function onIsle(lookout, x, y, z)
{
    const { isle } = lookout
    return Math.abs(y - isle.top) < 0.3 && Math.hypot(x - isle.x, z - isle.z) < isle.radius
}

/**
 * The best climb with these jump settings (from jumpLogic.js, with upgrades and power-ups applied):
 * jumping again at the top of each jump, as many times as allowed, holding to glide on the way
 * down. Returns the highest point and a function telling whether a stone `rise` higher with its
 * edge `gap` away can be landed on at `speed` metres per second.
 */
export function climb(settings, speed, airDash = 0)
{
    const arcs = []
    for(let uses = 1; uses <= settings.max; uses++)
    {
        const points = []
        let y = 0
        let x = 0
        let v = settings.first
        let jumps = 1
        const dt = 1 / 240
        for(let t = 0; t < 8 && y > -0.5; t += dt)
        {
            if(v <= 0 && jumps < uses)
            {
                v = settings.second
                jumps++
            }
            const gliding = settings.glide > 0 && v < 0
            y += v * dt
            v += settings.gravity * (gliding ? settings.glide : 1) * dt
            if(gliding)
                v = Math.max(v, -settings.glideFall)
            x += speed * (jumps >= 2 && airDash ? airDash : 1) * dt
            points.push([x, y, v])
        }
        arcs.push(points)
    }
    const height = Math.max(...arcs.map((points) => Math.max(...points.map((p) => p[1]))))
    const canLand = (rise, gap = GAP, radius = 0.35) =>
    {
        if(height < rise + LANDING)
            return false
        // The stone is solid from the side, so the way across its edge can only be made once the
        // feet are nearly up to its top (the last STEP_UP is stepped up onto); before that, the
        // player can close in no further than touching its side.
        const low = rise - STEP_UP
        return arcs.some((points) =>
        {
            const first = points.findIndex(([, y]) => y >= low)
            let last = -1
            for(let i = points.length - 1; i >= 0; i--)
                if(points[i][1] >= low)
                {
                    last = i
                    break
                }
            if(first < 0 || last <= first)
                return false
            const before = Math.min(gap - radius, points[first][0])
            const across = points[last][0] - points[first][0]
            return before + across >= gap + 0.3
        })
    }
    return { height, canLand }
}
