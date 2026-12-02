// Grut's cave: where it goes, that it can be walked into, and that its walls are whole.
import { describe, it, expect } from 'vitest'
import { campFor, terrainSampler, roughness } from '../sources/Game/State/campLogic.js'
import { residentsFor } from '../sources/Game/State/favoursLogic.js'
import { lookoutsFor } from '../sources/Game/State/lookoutsLogic.js'
import { PLAYER_RADIUS, resolve } from '../sources/Game/State/collisionLogic.js'
import { CAVE, caveFor, inside, roomBehind, doorAngle } from '../sources/Game/State/caveLogic.js'

const seeds = Array.from({ length: 20 }, (_, i) => `cave-${i}`).concat(['p', 'echo', 'moss-run'])
const build = (seed) =>
{
    const elevation = terrainSampler(seed)
    const camp = campFor(seed, elevation)
    const homes = residentsFor(seed, camp, elevation)
    const lookouts = lookoutsFor(seed, camp, elevation)
    const avoid = lookouts.flatMap((l) => [{ ...l.foot, gap: 6 }, ...l.stones.map((s) => ({ ...s, gap: 3 })), { ...l.isle, gap: 6 }])
    return { elevation, camp, homes, lookouts, cave: caveFor(seed, camp, elevation, homes, avoid) }
}

/** Walk a body in a straight line from (x, z) towards (tx, tz), sliding round the walls. */
function walk(cave, x, z, tx, tz, steps = 400)
{
    for(let i = 0; i < steps; i++)
    {
        const dx = tx - x
        const dz = tz - z
        const d = Math.hypot(dx, dz)
        if(d < 0.1)
            break
        x += (dx / d) * Math.min(0.1, d)
        z += (dz / d) * Math.min(0.1, d)
        ;({ x, z } = resolve(x, z, PLAYER_RADIUS, cave.bodies, 0))
    }
    return { x, z }
}

describe('where the cave is', () =>
{
    it('on flat, dry ground near Grut, away from camp, the other homes and the lookouts', () =>
    {
        for(const seed of seeds)
        {
            const { elevation, camp, homes, lookouts, cave } = build(seed)
            const ground = roughness(elevation, cave.x, cave.z, CAVE.radius + 2)
            expect(ground.low, seed).toBeGreaterThan(0.8)
            expect(ground.spread, seed).toBeLessThan(3)
            expect(Math.hypot(cave.x - camp.x, cave.z - camp.z), seed).toBeGreaterThan(35)
            const home = homes.o
            expect(Math.hypot(cave.x - home.homeX, cave.z - home.homeZ), seed).toBeLessThan(90)
            for(const other of Object.values(homes).filter((h) => h.letter !== 'o'))
                expect(Math.hypot(other.homeX - cave.x, other.homeZ - cave.z), seed).toBeGreaterThan(CAVE.radius + 4)
            for(const l of lookouts)
                expect(Math.hypot(l.foot.x - cave.x, l.foot.z - cave.z), seed).toBeGreaterThan(CAVE.radius + 3)
        }
    })

    it('its mouth faces Grut\'s home, and the same seed always gives the same cave', () =>
    {
        const { cave, homes } = build('p')
        const toHome = Math.atan2(homes.o.homeX - cave.x, homes.o.homeZ - cave.z)
        expect(Math.cos(cave.facing - toHome)).toBeCloseTo(1, 5)
        expect(build('p').cave).toEqual(cave)
    })
})

describe('getting in', () =>
{
    it('you can walk in through the mouth to the middle', () =>
    {
        for(const seed of seeds)
        {
            const { cave } = build(seed)
            const out = { x: cave.x + Math.sin(cave.facing) * 12, z: cave.z + Math.cos(cave.facing) * 12 }
            const end = walk(cave, out.x, out.z, cave.x, cave.z)
            expect(inside(cave, end.x, end.z), seed).toBe(true)
        }
    })

    it('the walls are whole everywhere else: walking at them from outside never gets in', () =>
    {
        const { cave } = build('p')
        for(let k = 0; k < 24; k++)
        {
            const a = cave.facing + doorAngle() * 1.5 + (k / 24) * (Math.PI * 2 - doorAngle() * 3)
            const end = walk(cave, cave.x + Math.sin(a) * 12, cave.z + Math.cos(a) * 12, cave.x, cave.z)
            expect(inside(cave, end.x, end.z), `angle ${a.toFixed(2)}`).toBe(false)
        }
    })

    it('the echoes in the den are inside, clear of the walls', () =>
    {
        const { cave } = build('p')
        expect(cave.echoes).toHaveLength(CAVE.echoCount)
        for(const echo of cave.echoes)
            expect(inside(cave, echo.x, echo.z)).toBe(true)
    })
})

describe('the camera in the cave', () =>
{
    it('tucks in so it stays inside, and is free outside', () =>
    {
        const { cave } = build('p')
        const focus = [cave.x, cave.y + 1.6, cave.z]
        for(let k = 1; k < 8; k++)
        {
            const a = cave.facing + (k / 8) * Math.PI * 2 // every way but out of the mouth
            const room = roomBehind(cave, focus, Math.sin(a), Math.cos(a))
            expect(room).toBeCloseTo(CAVE.radius - 0.9, 5)
        }
        // straight out through the mouth: free
        expect(roomBehind(cave, focus, Math.sin(cave.facing), Math.cos(cave.facing))).toBe(Infinity)
        // backed up against the far wall, it keeps a little room rather than none
        const back = [cave.x - Math.sin(cave.facing) * 4.5, cave.y, cave.z - Math.cos(cave.facing) * 4.5]
        expect(roomBehind(cave, back, -Math.sin(cave.facing), -Math.cos(cave.facing))).toBe(1.6)
        expect(roomBehind(cave, [cave.x + 30, 0, cave.z], 1, 0)).toBe(Infinity)
    })
})
