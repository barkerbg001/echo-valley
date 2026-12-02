// Scenery: the valley floors and slopes filled in, the same for every visit to a seed.
import { describe, it, expect } from 'vitest'
import { campFor, terrainSampler } from '../sources/Game/State/campLogic.js'
import { SCENERY_CELL, BODY, sceneryInCell, sceneryAround, bodiesOf, steepness } from '../sources/Game/State/sceneryLogic.js'

const seeds = ['p', 'echo', 'moss-run', 'scenery-1', 'scenery-2']

describe('what grows where', () =>
{
    it('the same seed always grows the same scenery', () =>
    {
        const elevation = terrainSampler('p')
        expect(sceneryInCell('p', 3, -2, elevation)).toEqual(sceneryInCell('p', 3, -2, elevation))
    })

    it('nothing stands in the water, and no tree on steep ground', () =>
    {
        for(const seed of seeds)
        {
            const elevation = terrainSampler(seed)
            for(const item of sceneryAround(seed, 0, 0, 400, elevation))
            {
                expect(item.y, `${seed} ${item.kind}`).toBeGreaterThan(0.35)
                if(['pine', 'oak', 'birch', 'stone', 'log'].includes(item.kind))
                    expect(steepness(elevation, item.x, item.z), `${seed} ${item.kind}`).toBeLessThanOrEqual(0.75)
            }
        }
    })

    it('the valley is filled in: groves, meadows and rocks around every start', () =>
    {
        for(const seed of seeds)
        {
            const elevation = terrainSampler(seed)
            const kinds = new Set(sceneryAround(seed, 0, 0, 400, elevation).map((item) => item.kind))
            for(const kind of ['flower', 'rock'])
                expect(kinds.has(kind), `${seed} ${kind}`).toBe(true)
            expect(kinds.has('oak') || kinds.has('pine'), seed).toBe(true)
        }
    })

    it('rings of standing stones turn up now and then', () =>
    {
        let rings = 0
        for(const seed of seeds)
        {
            const elevation = terrainSampler(seed)
            rings += sceneryAround(seed, 0, 0, 900, elevation).filter((item) => item.kind === 'stone').length
        }
        expect(rings).toBeGreaterThan(0)
    })
})

describe('keeping clear', () =>
{
    it('nothing grows on camp, homes or anything else asked to stay clear', () =>
    {
        const elevation = terrainSampler('p')
        const camp = campFor('p', elevation)
        const avoid = [{ x: camp.x, z: camp.z, r: 30 }, { x: camp.x + 60, z: camp.z, r: 10 }]
        for(const item of sceneryAround('p', camp.x, camp.z, 120, elevation, avoid))
            for(const a of avoid)
                expect(Math.hypot(item.x - a.x, item.z - a.z), item.kind).toBeGreaterThan(a.r)
    })

    it('trees, rocks and stones are solid; flowers and bushes are not', () =>
    {
        const items = [
            { kind: 'oak', x: 0, z: 0, scale: 1 }, { kind: 'flower', x: 1, z: 1, scale: 1 },
            { kind: 'rock', x: 2, z: 2, scale: 2 }, { kind: 'bush', x: 3, z: 3, scale: 1 },
        ]
        const bodies = bodiesOf(items)
        expect(bodies.map((b) => b.scenery)).toEqual(['oak', 'rock'])
        expect(bodies[1].radius).toBeCloseTo(BODY.rock.radius * 2, 5)
    })

    it('a cache gives the same scenery as working it out again', () =>
    {
        const elevation = terrainSampler('echo')
        const cache = new Map()
        const first = sceneryAround('echo', 50, 50, 80, elevation, [], cache)
        expect(cache.size).toBeGreaterThan(0)
        expect(sceneryAround('echo', 50, 50, 80, elevation, [], cache)).toEqual(first)
        expect(SCENERY_CELL).toBeGreaterThan(10)
    })
})

describe('solid scenery', () =>
{
    it('is at least as wide as the trees and rocks drawn (KayKit models, measured at the foot)', () =>
    {
        // the widest common trunk or rock of each kind at scale 1, from the models
        const drawn = { oak: 0.64, birch: 0.27, pine: 0.31, rock: 1.1, stone: 1.0 }
        for(const [kind, radius] of Object.entries(drawn))
            expect(BODY[kind].radius).toBeGreaterThanOrEqual(radius)
    })
})
