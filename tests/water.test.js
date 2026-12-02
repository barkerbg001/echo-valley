// Water: dry land, wading and swimming; floating at the surface; slower through water.
import { describe, it, expect } from 'vitest'
import { WATER, depthAt, waterMode, floorFor, waterSpeeds } from '../sources/Game/State/waterLogic.js'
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
