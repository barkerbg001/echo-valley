// Mountain trails: peaks picked round camp, and a trail up to each that a walker could follow.
import { describe, it, expect } from 'vitest'
import { TRAIL, peaksNear, trailTo, trailsFor, distanceToTrail } from '../sources/Game/State/trailLogic.js'
import { terrainSampler, campFor } from '../sources/Game/State/campLogic.js'

// a lone round hill 300 m north of the origin, on flat ground
const hill = (x, z) => 2 + 60 * Math.exp(-((x * x) + (z - 300) * (z - 300)) / (2 * 90 * 90))

describe('trails', () =>
{
    it('finds the top of a hill, and nothing on flat ground', () =>
    {
        const peaks = peaksNear(hill, 0, 0)
        expect(peaks.length).toBeGreaterThanOrEqual(1)
        expect(Math.hypot(peaks[0].x, peaks[0].z - 300)).toBeLessThan(TRAIL.grid)
        expect(peaksNear(() => 2, 0, 0)).toEqual([])
    })

    it('walks up to it a step at a time, and round a lake rather than through it', () =>
    {
        const points = trailTo(hill, { x: 0, z: 0 }, { x: 0, z: 300 })
        expect(points[0]).toEqual({ x: 0, z: 0 })
        expect(points.at(-1)).toEqual({ x: 0, z: 300 })
        for(let i = 1; i < points.length - 1; i++)
        {
            const step = Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z)
            expect(step).toBeGreaterThan(TRAIL.step * 0.5)
            expect(step).toBeLessThanOrEqual(TRAIL.step + 1e-9)
        }
        const lake = (x, z) => (Math.hypot(x, z - 120) < 50 ? -3 : hill(x, z))
        const round = trailTo(lake, { x: 0, z: 0 }, { x: 0, z: 300 })
        expect(round).not.toBe(null)
        expect(round.every((p) => lake(p.x, p.z) > TRAIL.dry)).toBe(true)
        // and gives up on a peak in the middle of the sea
        const island = (x, z) => (Math.hypot(x, z - 300) < 60 ? 40 : -5)
        expect(trailTo(island, { x: 0, z: 0 }, { x: 0, z: 300 })).toBe(null)
    })

    it('takes a steep face at an angle rather than straight up it', () =>
    {
        const ridge = (x, z) => 2 + Math.max(0, z) * 0.9
        const points = trailTo(ridge, { x: 0, z: 0 }, { x: 0, z: 150 })
        expect(points).not.toBe(null)
        let steepest = 0
        for(let i = 1; i < points.length - 1; i++)
            steepest = Math.max(steepest, Math.abs(ridge(points[i].x, points[i].z) - ridge(points[i - 1].x, points[i - 1].z)) / TRAIL.step)
        expect(steepest).toBeLessThan(0.85)
    })

    it('measures how far a spot is from a trail', () =>
    {
        const trails = [{ points: [{ x: 0, z: 0 }, { x: 0, z: 10 }] }]
        expect(distanceToTrail(trails, 3, 5)).toBeCloseTo(3, 5)
        expect(distanceToTrail(trails, 0, 14)).toBeCloseTo(4, 5)
        expect(distanceToTrail([], 0, 0)).toBe(Infinity)
    })

    it('gives most real valleys a trail or two up into the hills', () =>
    {
        let withTrails = 0
        for(const seed of ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'])
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed)
            const trails = trailsFor(elevation, camp)
            if(trails.length)
                withTrails++
            for(const trail of trails)
            {
                expect(trail.to.height).toBeGreaterThan(elevation(camp.x, camp.z) + TRAIL.climb)
                // on dry ground (rounding a corner by a shore may just touch the water's edge)
                expect(trail.points.every((p) => elevation(p.x, p.z) > -0.5)).toBe(true)
            }
        }
        expect(withTrails).toBeGreaterThanOrEqual(4)
    })
})
