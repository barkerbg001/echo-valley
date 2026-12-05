// Bigfoot: where he lives, his wandering and footprints, and how he takes to being approached.
import { describe, it, expect } from 'vitest'
import { BIGFOOT, homeFor, createBigfoot, stepBigfoot, howMoving } from '../sources/Game/State/bigfootLogic.js'
import { terrainSampler, campFor } from '../sources/Game/State/campLogic.js'

const flat = () => 5
const run = (b, seconds, player, ground = flat) =>
{
    const events = []
    for(let i = 0; i < seconds * 20; i++)
        events.push(...stepBigfoot(b, 0.05, player, ground))
    return events
}
const far = { x: 5000, z: 5000, speed: 0 }

describe('Bigfoot', () =>
{
    it('lives in a dry, wooded spot a fair walk from camp, the same each visit', () =>
    {
        const camp = { x: 0, z: 0 }
        const trees = (x) => (x > 0 ? 10 : 0) // the woods are to the east
        const home = homeFor('alpha', camp, flat, trees)
        const dist = Math.hypot(home.x, home.z)
        expect(dist).toBeGreaterThanOrEqual(BIGFOOT.near[0] - 1)
        expect(dist).toBeLessThanOrEqual(BIGFOOT.near[1] + 1)
        expect(home.x).toBeGreaterThan(0)
        expect(homeFor('alpha', camp, flat, trees)).toEqual(home)
        expect(homeFor('alpha', camp, () => -5)).toBe(null) // all water: nowhere to live
    })

    it('finds a home in real valleys', () =>
    {
        for(const seed of ['alpha', 'bravo', 'charlie'])
        {
            const elevation = terrainSampler(seed)
            const home = homeFor(seed, campFor(seed), elevation)
            expect(home).not.toBe(null)
            expect(elevation(home.x, home.z)).toBeGreaterThan(1.5)
        }
    })

    it('wanders his woods, leaving footprints a stride apart, left and right in turn', () =>
    {
        const b = createBigfoot({ x: 0, z: 0 }, 'alpha')
        const steps = run(b, 60, far).filter((e) => e.type === 'step')
        expect(steps.length).toBeGreaterThan(10)
        for(let i = 1; i < steps.length; i++)
            expect(steps[i].foot).not.toBe(steps[i - 1].foot)
        expect(Math.hypot(b.x, b.z)).toBeLessThan(BIGFOOT.range + 2)
    })

    it('hears a runner from far off and crashes away', () =>
    {
        const b = createBigfoot({ x: 0, z: 0 }, 'alpha')
        const events = run(b, 2, { x: 40, z: 0, speed: 9 })
        expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['notice', 'flee']))
        expect(events.find((e) => e.type === 'flee').running).toBe(true)
        expect(b.mode).toBe('flee')
        run(b, 3, { x: 40, z: 0, speed: 0 })
        expect(b.x).toBeLessThan(-5) // off, away from the player
    })

    it('slips away from someone just walking up', () =>
    {
        const b = createBigfoot({ x: 0, z: 0 }, 'alpha')
        const events = run(b, 2, { x: 20, z: 0, speed: 4.5 })
        expect(events.find((e) => e.type === 'flee')?.running).toBe(false)
        expect(events.some((e) => e.type === 'wave')).toBe(false)
    })

    it('lets someone creeping up come close, and waves', () =>
    {
        const b = createBigfoot({ x: 0, z: 0 }, 'alpha')
        // far off he doesn't hear you creeping
        run(b, 1, { x: 30, z: 0, speed: 1, sneaking: true })
        expect(b.mode === 'idle' || b.mode === 'walk').toBe(true)
        const events = run(b, 2.5, { x: b.x + 6, z: b.z, speed: 0.8, sneaking: true })
        expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['notice', 'wave']))
        expect(b.mode).toBe('wave')
        run(b, BIGFOOT.wave + 0.2, { x: b.x + 6, z: b.z, speed: 0 })
        expect(b.mode).toBe('leave') // and then off he ambles
    })

    it('is wary for a while after a fright', () =>
    {
        const b = createBigfoot({ x: 0, z: 0 }, 'alpha')
        run(b, 20, { x: 40, z: 0, speed: 9 }) // fled, and settled
        expect(b.calm).toBeGreaterThan(0)
        const again = run(b, 1, { x: b.x + 6, z: b.z, speed: 0.5, sneaking: true })
        expect(again.some((e) => e.type === 'notice')).toBe(false)
    })

    it('never walks into the water', () =>
    {
        const b = createBigfoot({ x: 0, z: 0 }, 'alpha')
        const lake = (x) => (x > 10 ? -3 : 5)
        run(b, 120, far, lake)
        expect(b.x).toBeLessThan(10.5)
    })

    it('tells creeping from walking and running', () =>
    {
        expect(howMoving(0)).toBe('creep')
        expect(howMoving(1.5)).toBe('creep')
        expect(howMoving(4.5)).toBe('walk')
        expect(howMoving(9)).toBe('run')
        expect(howMoving(4.5, true)).toBe('creep')
    })
})
