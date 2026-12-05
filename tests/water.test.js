// Water: dry land, wading and swimming; floating at the surface; slower through water.
import { describe, it, expect } from 'vitest'
import { WATER, DIVE, HEAVY, depthAt, waterMode, floorFor, waterSpeeds, createDive, stepDive, diveRoom, dipFor } from '../sources/Game/State/waterLogic.js'
import { terrainSampler } from '../sources/Game/State/campLogic.js'

describe('water', () =>
{
    it('is dry above the water line, wading in the shallows and swimming when deep', () =>
    {
        expect(waterMode(3)).toBe('dry')
        expect(waterMode(-0.1)).toBe('dry') // a puddle at the edge
        expect(waterMode(-0.5)).toBe('wade')
        expect(waterMode(-WATER.float - 0.01)).toBe('swim')
        expect(waterMode(-40)).toBe('swim')
        expect(waterMode(undefined)).toBe('dry')
        expect(depthAt(-2.5)).toBe(2.5)
        expect(depthAt(4)).toBe(0)
    })

    it('floats the swimmer at the surface however deep, and lets them walk out where it shallows', () =>
    {
        expect(floorFor(-30)).toBe(WATER.level - WATER.float)
        expect(floorFor(-0.5)).toBe(-0.5) // wading: feet on the bed
        expect(floorFor(2)).toBe(2)
        expect(floorFor(undefined)).toBe(undefined)
        // walking out of a lake: the floor rises smoothly from the float line up the bank
        const bank = [-6, -3, -1.2, -1, -0.8, -0.2, 0.5].map(floorFor)
        for(let i = 1; i < bank.length; i++)
            expect(bank[i]).toBeGreaterThanOrEqual(bank[i - 1])
    })

    it('is slower to wade and slower still to swim, and running swims a little faster', () =>
    {
        const land = waterSpeeds('dry', 4.5, 9)
        const wade = waterSpeeds('wade', 4.5, 9)
        const swim = waterSpeeds('swim', 4.5, 9)
        expect(land).toEqual({ walk: 4.5, run: 9 })
        expect(wade.walk).toBeLessThan(land.walk)
        expect(swim.walk).toBeLessThan(wade.walk)
        expect(swim.run).toBeGreaterThan(swim.walk)
        expect(swim.run).toBeLessThan(land.walk)
    })

    it('fills some hollows in most valleys (each seed its own)', () =>
    {
        let wet = 0
        for(const seed of ['alpha', 'bravo', 'charlie', 'delta', 'echo'])
        {
            const elevation = terrainSampler(seed)
            let deep = 0
            for(let x = -1500; x <= 1500; x += 60)
                for(let z = -1500; z <= 1500; z += 60)
                    if(waterMode(elevation(x, z)) === 'swim')
                        deep++
            if(deep > 0)
                wet++
        }
        expect(wet).toBeGreaterThanOrEqual(4)
    })
})

describe('diving', () =>
{
    const deep = -20
    const run = (dive, seconds, input) => { for(let i = 0; i < seconds * 20; i++) stepDive(dive, 0.05, input); return dive }

    it('dives while crouch is held, swims up with jump, and floats up on its own', () =>
    {
        const dive = run(createDive(), 2, { down: true, ground: deep })
        expect(dive.depth).toBeCloseTo(DIVE.down * 2, 1)
        const held = dive.depth
        run(dive, 0.5, { ground: deep })
        expect(dive.depth).toBeLessThan(held) // drifting up
        run(dive, 2, { up: true, ground: deep })
        expect(dive.depth).toBe(0)
    })

    it('never goes through the lake bed, nor dives in the shallows', () =>
    {
        const dive = run(createDive(), 5, { down: true, ground: -3 })
        expect(dive.depth).toBeCloseTo(diveRoom(-3), 5)
        expect(WATER.level - WATER.float - dive.depth).toBeGreaterThan(-3)
        expect(diveRoom(-1.2)).toBe(0)
        expect(diveRoom(undefined)).toBe(0)
    })

    it('runs out of breath after a while and floats up for air, unharmed', () =>
    {
        const dive = run(createDive(), DIVE.breath + 1, { down: true, ground: -8 })
        expect(dive.gasping).toBe(true)
        const deepest = dive.depth
        run(dive, 1, { down: true, ground: -8 })
        expect(dive.depth).toBeLessThan(deepest) // up, whatever is held
        run(dive, 10, { ground: -8 })
        expect(dive.depth).toBe(0)
        expect(dive.gasping).toBe(false)
        expect(dive.breath).toBeGreaterThan(DIVE.breath * 0.6)
    })

    it('sinks a little going in fast, more the faster, never too far', () =>
    {
        expect(dipFor(2)).toBeLessThan(dipFor(8))
        expect(dipFor(100)).toBe(DIVE.dipMost)
        expect(dipFor(-8)).toBe(dipFor(8))
    })
})

describe('sinking with a stone', () =>
{
    const run = (dive, seconds, input) => { for(let i = 0; i < seconds * 20; i++) stepDive(dive, 0.05, input); return dive }

    it('a stone in your hands drags you to the bottom, swimming up or not', () =>
    {
        expect(HEAVY.has('stone')).toBe(true)
        expect(HEAVY.has('mushroom')).toBe(false)
        const dive = run(createDive(), 2, { heavy: true, up: true, ground: -20 })
        expect(dive.depth).toBeCloseTo(DIVE.sink * 2, 1)
        const bed = run(createDive(), 5, { heavy: true, ground: -6 })
        expect(bed.depth).toBeCloseTo(diveRoom(-6), 5) // on the lake bed, and no further
    })

    it('lets you float up once you let go, or once your breath runs out', () =>
    {
        const dive = run(createDive(), 3, { heavy: true, ground: -20 })
        const deep = dive.depth
        run(dive, 1, { ground: -20 })
        expect(dive.depth).toBeLessThan(deep)
        const held = run(createDive(), DIVE.breath + 0.5, { heavy: true, ground: -60 })
        expect(held.gasping).toBe(true)
        const bottom = held.depth
        run(held, 1, { heavy: true, ground: -60 })
        expect(held.depth).toBeLessThan(bottom) // gasping: up you go
    })
})

