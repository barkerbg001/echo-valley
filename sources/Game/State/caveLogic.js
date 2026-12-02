// Grut's cave: a hollow mound of rock near the orc wrestler's home, with a mouth facing his house
// and a cosy den inside (and echoes to find there). The terrain is a height map and cannot be
// hollowed out, so the cave is built on top of the ground: a dome with solid walls. Plain JS with
// no Game imports, so it runs in Node tests.
import { roughness } from './campLogic.js'
import { unit } from './weatherTimeline.js'

export const CAVE = {
    radius: 6, // metres from the middle to the inside of the wall
    height: 4.6, // inside, under the middle of the roof
    door: 1.35, // half the width of the mouth
    doorHeight: 2.7, // the lintel boulder over the mouth sits above this
    post: 0.75, // radius of each wall body
    owner: 'o', // Grut, the orc wrestler
    echoCount: 6,
}

const CAMP_CLEAR = 35
const HOME_CLEAR = 9 // not on top of anyone's home

/** The mouth's half-angle, seen from the middle, wide enough for the door and a wall body either side. */
export const doorAngle = (cave = CAVE) => Math.asin(Math.min(1, (cave.door + cave.post) / cave.radius))

/** The bodies that make up the wall: a ring of upright cylinders, with a gap at the mouth. */
export function wallBodies(x, z, facing, cave = CAVE)
{
    const ring = cave.radius + cave.post * 0.6
    const count = Math.ceil((Math.PI * 2 * ring) / (cave.post * 1.6))
    const gap = doorAngle(cave)
    const out = []
    for(let i = 0; i < count; i++)
    {
        const a = (i / count) * Math.PI * 2
        const off = Math.atan2(Math.sin(a - facing), Math.cos(a - facing))
        if(Math.abs(off) < gap)
            continue
        out.push({ x: x + Math.sin(a) * ring, z: z + Math.cos(a) * ring, radius: cave.post, height: 20, cave: true })
    }
    return out
}

/**
 * The cave for a seed: { x, z, y (the floor), facing (the angle the mouth faces), bodies, echoes,
 * owner }. It sits on flat, dry ground a short walk from Grut's home, well away from camp, the other
 * homes and anything in `avoid` ([{ x, z, gap }]), with its mouth turned towards his home.
 */
export function caveFor(gameSeed, camp, elevation, homes, avoid = [], cave = CAVE)
{
    const home = homes[cave.owner]
    const others = Object.values(homes).filter((h) => h.letter !== cave.owner)
    const key = `${gameSeed}:cave`
    let best = null
    for(let k = 0; k < 400; k++)
    {
        // close to home first, then further out
        const a = unit(key, k * 2) * Math.PI * 2
        const r = 14 + Math.min(k, 200) * 0.3 + unit(key, k * 2 + 1) * 8
        const x = home.homeX + Math.sin(a) * r
        const z = home.homeZ + Math.cos(a) * r
        const ground = roughness(elevation, x, z, cave.radius + 2)
        let score = ground.spread + (ground.low > 0.8 ? 0 : 1000) + r * 0.01
        if(Math.hypot(x - camp.x, z - camp.z) < CAMP_CLEAR)
            score += 1000
        for(const other of others)
            if(Math.hypot(other.homeX - x, other.homeZ - z) < cave.radius + HOME_CLEAR)
                score += 500
        for(const spot of avoid)
            if(Math.hypot(spot.x - x, spot.z - z) < cave.radius + (spot.gap ?? 4))
                score += 500
        if(!best || score < best.score)
            best = { x, z, score, low: ground.low }
        if(score < 1.6)
            break
    }
    const { x, z } = best
    const facing = Math.atan2(home.homeX - x, home.homeZ - z)
    // the floor: the ground in the middle, so the den is level with where you walk in
    const y = elevation(x, z)
    const echoes = []
    for(let i = 0; i < cave.echoCount; i++)
    {
        // a crescent round the back of the den, facing the mouth
        const t = facing + Math.PI + (i / (cave.echoCount - 1) - 0.5) * Math.PI * 1.1
        echoes.push({ id: `cave:${i}`, x: x + Math.sin(t) * 3.4, z: z + Math.cos(t) * 3.4, lift: 1.1, high: false })
    }
    return { ...cave, x, z, y, facing, owner: cave.owner, bodies: wallBodies(x, z, facing, cave), echoes }
}

/** Whether (x, z) is inside the cave, away from the walls. */
export function inside(cave, x, z)
{
    return Math.hypot(x - cave.x, z - cave.z) < cave.radius - 0.4
}

/**
 * How far the camera may stand back from `focus` ([x, y, z]) along the horizontal direction
 * (dx, dz) and still be inside the cave, when the focus is in it: the camera tucks in rather than
 * looking at the outside of the wall. Returns Infinity when the focus is not inside.
 */
export function roomBehind(cave, focus, dx, dz)
{
    const fx = focus[0] - cave.x
    const fz = focus[2] - cave.z
    const room = cave.radius - 0.9
    if(Math.hypot(fx, fz) > cave.radius + 0.5)
        return Infinity
    const length = Math.hypot(dx, dz) || 1
    const ux = dx / length
    const uz = dz / length
    // |f + t u| = room, the positive root
    const b = fx * ux + fz * uz
    const c = fx * fx + fz * fz - room * room
    const t = -b + Math.sqrt(Math.max(0, b * b - c))
    // looking back out through the mouth: nothing in the way
    const out = Math.atan2(fx + ux * t, fz + uz * t)
    if(Math.cos(out - cave.facing) > Math.cos(doorAngle(cave) * 0.7))
        return Infinity
    return Math.max(1.6, t)
}
