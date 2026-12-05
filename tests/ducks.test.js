// Ducks: flocks on the water, paddling and dabbling, and flying off when startled.
import { describe, it, expect } from 'vitest'
import { DUCK, BROOD, flocksAround, createFlock, stepFlock } from '../sources/Game/State/duckLogic.js'

const lake = (x, z) => (Math.hypot(x, z) < 200 ? -3 : 4) // a round lake round the origin
const run = (flock, seconds, player, ground = lake) =>
{
    const events = []
    for(let i = 0; i < seconds * 20; i++)
        events.push(...stepFlock(flock, 0.05, player, ground))
    return events
}
const far = { x: 900, z: 900, speed: 0 }

describe('ducks', () =>
{
    it('live only on deep enough water, the same flocks every visit', () =>
    {
        const flocks = flocksAround('alpha', 0, 0, 400, lake)
        expect(flocks.length).toBeGreaterThan(0)
        for(const f of flocks)
        {
            expect(lake(f.x, f.z)).toBeLessThan(DUCK.deep)
            expect(f.size).toBeGreaterThanOrEqual(DUCK.size[0])
            expect(f.size).toBeLessThanOrEqual(DUCK.size[1])
        }
        expect(flocksAround('alpha', 0, 0, 400, lake)).toEqual(flocks)
        expect(flocksAround('alpha', 0, 0, 400, () => 5)).toEqual([]) // dry land: no ducks
    })

    it('paddle about their water, never onto land, and dabble and quack now and then', () =>
    {
        const flock = createFlock({ id: 'a', x: 190, z: 0, size: 5 }, 'alpha') // near the shore
        const events = run(flock, 120, far)
        for(const d of flock.ducks)
            expect(lake(d.x, d.z)).toBeLessThan(DUCK.deep)
        expect(events.some((e) => e.type === 'quack')).toBe(true)
        expect(flock.ducks.some((d) => d.dabble > 0) || events.length > 0).toBe(true)
        expect(flock.ducks.filter((d) => d.drake).length).toBeGreaterThan(0)
    })

    it('take off when someone runs up or swims close, and land on water further off', () =>
    {
        const flock = createFlock({ id: 'b', x: 0, z: 0, size: 4 }, 'alpha')
        const near = { x: flock.ducks[0].x + 10, z: flock.ducks[0].z, speed: 9 }
        const events = run(flock, 0.2, near)
        expect(events.some((e) => e.type === 'spook')).toBe(true)
        expect(flock.mode).toBe('fly')
        run(flock, 1, near)
        expect(flock.ducks[0].height).toBeGreaterThan(2)
        const landed = run(flock, 20, far)
        expect(landed.some((e) => e.type === 'land')).toBe(true)
        expect(flock.mode).toBe('paddle')
        for(const d of flock.ducks)
        {
            expect(d.height).toBe(0)
            expect(lake(d.x, d.z)).toBeLessThan(DUCK.deep)
        }
        expect(Math.hypot(flock.ducks[0].x - near.x, flock.ducks[0].z - near.z)).toBeGreaterThan(40)
    })

    it('stay put for a quiet walker some way off, but not for a swimmer close by', () =>
    {
        const flock = createFlock({ id: 'c', x: 0, z: 0, size: 3 }, 'alpha')
        const d = flock.ducks[0]
        expect(run(flock, 1, { x: d.x + 10, z: d.z, speed: 4 }).some((e) => e.type === 'spook')).toBe(false)
        expect(run(flock, 1, { x: d.x + 4, z: d.z, speed: 1, swimming: true }).some((e) => e.type === 'spook')).toBe(true)
    })

    it('fly home if there is no water ahead to land on', () =>
    {
        // a small pond: flying off in any direction finds land, so they come back
        const pond = (x, z) => (Math.hypot(x, z) < 25 ? -2 : 3)
        const flock = createFlock({ id: 'd', x: 0, z: 0, size: 3 }, 'alpha')
        run(flock, 0.2, { x: 5, z: 0, speed: 9 }, pond)
        run(flock, 120, far, pond)
        expect(flock.mode).toBe('paddle')
        for(const d of flock.ducks)
            expect(pond(d.x, d.z)).toBeLessThan(DUCK.deep)
    })

    describe('a mother and her ducklings', () =>
    {
        const brooding = (x = 0, z = 0) =>
        {
            for(let i = 0; i < 100; i++)
            {
                const flock = createFlock({ id: `m${i}`, x, z, size: 4 }, 'alpha')
                if(flock.brood)
                    return flock
            }
            throw new Error('no brood in 100 flocks')
        }

        it('some flocks have one, and a brood is the same every visit', () =>
        {
            const flocks = Array.from({ length: 60 }, (_, i) => createFlock({ id: `x${i}`, x: 0, z: 0, size: 4 }, 'alpha'))
            const broods = flocks.filter((f) => f.brood)
            expect(broods.length).toBeGreaterThan(10)
            expect(broods.length).toBeLessThan(50)
            for(const f of broods)
            {
                expect(f.brood.ducklings.length).toBeGreaterThanOrEqual(BROOD.size[0])
                expect(f.brood.ducklings.length).toBeLessThanOrEqual(BROOD.size[1])
                expect(f.brood.mother.drake).toBe(false)
                expect(f.ducks.at(-1)).toBe(f.brood.mother) // she never leads the flight
            }
            const again = createFlock({ id: broods[0].id, x: 0, z: 0, size: 4 }, 'alpha')
            expect(again.brood.ducklings.length).toBe(broods[0].brood.ducklings.length)
        })

        it('follow her in a line, close behind', () =>
        {
            const flock = brooding()
            run(flock, 60, far)
            let ahead = flock.brood.mother
            for(const duckling of flock.brood.ducklings)
            {
                expect(Math.hypot(duckling.x - ahead.x, duckling.z - ahead.z)).toBeLessThan(BROOD.gap * 3)
                ahead = duckling
            }
            expect(Math.hypot(flock.brood.mother.x - flock.home.x, flock.brood.mother.z - flock.home.z)).toBeLessThan(BROOD.range + 2)
        })

        it('stay on the water with her when the flock flies off, and she hurries them away', () =>
        {
            const flock = brooding()
            const mother = flock.brood.mother
            const near = { x: mother.x + 6, z: mother.z, speed: 9 }
            const events = run(flock, 3, near)
            expect(events.some((e) => e.type === 'spook')).toBe(true)
            expect(events.some((e) => e.type === 'scurry')).toBe(true)
            expect(events.some((e) => e.type === 'peep')).toBe(true)
            expect(mother.height).toBe(0)
            expect(Math.hypot(mother.x - near.x, mother.z - near.z)).toBeGreaterThan(9)
            for(const d of flock.brood.ducklings)
                expect(lake(d.x, d.z)).toBeLessThan(DUCK.deep)
            expect(flock.ducks.filter((d) => !d.mother).every((d) => d.height > 0)).toBe(true)
        })
    })
})
