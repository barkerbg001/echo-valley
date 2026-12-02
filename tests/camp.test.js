// The camp: a seeded, flat, dry landmark near the start, with the player starting beside it.
import { describe, it, expect, beforeAll } from 'vitest'
import { fileURLToPath } from 'node:url'
import { loadWorker, terrainRequest } from './workerHarness.js'
import {
    START, SPAWN_DISTANCE, FIRE_HEIGHT, SEAT_RADIUS, STONE_DISTANCE,
    terrainSampler, roughness, goodSite, campFor, facing, campBodies,
} from '../sources/Game/State/campLogic.js'
import { resolve, PLAYER_RADIUS } from '../sources/Game/State/collisionLogic.js'

const SEEDS = ['p', 'hello', 'valley', '42', 'storm', 'abc', 'zz', 'echo', 'moss', 'lake']

describe('the terrain height outside the worker', () =>
{
    let worker
    beforeAll(async () =>
    {
        worker = await loadWorker(fileURLToPath(new URL('../sources/Game/Workers/Terrain.js', import.meta.url)))
    })

    it('matches the terrain worker exactly, for any seed', () =>
    {
        for(const seed of ['p', 'hello'])
        {
            const out = worker(terrainRequest(seed, { x: 40, z: -80, size: 320 }))
            const height = terrainSampler(seed)
            const segments = 41
            for(const [iX, iZ] of [[0, 0], [7, 30], [20, 20], [40, 3]])
            {
                const i = (iZ * segments + iX) * 3
                const [x, y, z] = [out.positions[i], out.positions[i + 1], out.positions[i + 2]]
                expect(height(x, z)).toBeCloseTo(y, 3)
            }
        }
    })
})

describe('where the camp is', () =>
{
    it('the seed decides it: same seed, same camp', () =>
    {
        expect(campFor('p')).toEqual(campFor('p'))
        expect(campFor('p')).not.toEqual(campFor('hello'))
    })

    it('is on dry, nearly flat ground near the start, for many seeds', () =>
    {
        for(const seed of SEEDS)
        {
            const camp = campFor(seed)
            const height = terrainSampler(seed)
            expect(goodSite(height, camp.x, camp.z), seed).toBe(true)
            expect(Math.hypot(camp.x - START.x, camp.z - START.z), seed).toBeLessThan(1010)
        }
    })

    it('the player starts on dry land a few steps from the fire, looking at it', () =>
    {
        for(const seed of SEEDS)
        {
            const camp = campFor(seed)
            const height = terrainSampler(seed)
            expect(Math.hypot(camp.spawn.x - camp.x, camp.spawn.z - camp.z)).toBeCloseTo(SPAWN_DISTANCE, 5)
            expect(height(camp.spawn.x, camp.spawn.z), seed).toBeGreaterThan(0.8)
            // walking forward from the spawn heads to the fire
            const step = { x: camp.spawn.x - Math.sin(camp.facing), z: camp.spawn.z - Math.cos(camp.facing) }
            expect(Math.hypot(step.x - camp.x, step.z - camp.z)).toBeCloseTo(SPAWN_DISTANCE - 1, 5)
        }
    })

    it('falls back to the flattest dry spot when there is no good one', () =>
    {
        const sea = () => -5
        const camp = campFor('p', sea)
        expect(Number.isFinite(camp.x)).toBe(true)
        expect(Number.isFinite(camp.spawn.x)).toBe(true)
        const tilted = (x) => x * 0.5 + 10 // a steady slope everywhere
        expect(goodSite(tilted, 0, 0)).toBe(false)
        expect(roughness(tilted, 0, 0).spread).toBeCloseTo(9, 5)
        expect(Number.isFinite(campFor('p', tilted).x)).toBe(true)
    })

    it('a seat for each of 17 friends rings the fire, clear of the tree, with a way in', () =>
    {
        for(const seed of SEEDS)
        {
            const camp = campFor(seed)
            expect(camp.seats.length, seed).toBeGreaterThanOrEqual(17)
            for(const seat of camp.seats)
            {
                expect(Math.hypot(seat.x - camp.x, seat.z - camp.z)).toBeCloseTo(SEAT_RADIUS, 5)
                expect(Math.hypot(seat.x - camp.tree.x, seat.z - camp.tree.z)).toBeGreaterThan(1.4)
                for(const other of camp.seats)
                    if(other !== seat)
                        expect(Math.hypot(other.x - seat.x, other.z - seat.z)).toBeGreaterThan(0.9)
                // sitting facing the fire: a step forward gets closer to it
                expect(Math.hypot(seat.x + Math.sin(seat.face) - camp.x, seat.z + Math.cos(seat.face) - camp.z)).toBeLessThan(SEAT_RADIUS)
            }
            // the straight line from the start to the fire passes between seats
            for(let t = 0; t <= 1; t += 0.05)
            {
                const x = camp.spawn.x + (camp.x - camp.spawn.x) * t
                const z = camp.spawn.z + (camp.z - camp.spawn.z) * t
                for(const seat of camp.seats)
                    expect(Math.hypot(seat.x - x, seat.z - z), seed).toBeGreaterThan(0.6)
            }
        }
    })

    it('the first friends fill the ring evenly, not all on one side', () =>
    {
        const camp = campFor('p')
        const first = camp.seats.slice(0, 4)
        const centre = first.reduce((c, s) => ({ x: c.x + (s.x - camp.x) / 4, z: c.z + (s.z - camp.z) / 4 }), { x: 0, z: 0 })
        expect(Math.hypot(centre.x, centre.z)).toBeLessThan(SEAT_RADIUS * 0.5)
    })

    it('the echo stone stands by the way in, on level ground, clear of the tree, seats and path', () =>
    {
        for(const seed of SEEDS)
        {
            const camp = campFor(seed)
            const height = terrainSampler(seed)
            const stone = camp.stone
            expect(Math.hypot(stone.x - camp.x, stone.z - camp.z)).toBeCloseTo(STONE_DISTANCE, 5)
            expect(Math.hypot(stone.x - camp.tree.x, stone.z - camp.tree.z), seed).toBeGreaterThan(3)
            expect(height(stone.x, stone.z), seed).toBeGreaterThan(0.6)
            for(const seat of camp.seats)
                expect(Math.hypot(stone.x - seat.x, stone.z - seat.z)).toBeGreaterThan(2)
            for(const tent of camp.tents)
                expect(Math.hypot(stone.x - tent.x, stone.z - tent.z)).toBeGreaterThan(2.5)
            // not in the way from the start to the fire
            for(let t = 0; t <= 1; t += 0.05)
            {
                const x = camp.spawn.x + (camp.x - camp.spawn.x) * t
                const z = camp.spawn.z + (camp.z - camp.spawn.z) * t
                expect(Math.hypot(stone.x - x, stone.z - z), seed).toBeGreaterThan(1.5)
            }
        }
    })

    it('a tent for each of 17 friends, on dry ground level with camp, clear of the tree and the way in', () =>
    {
        for(const seed of SEEDS)
        {
            const camp = campFor(seed)
            const height = terrainSampler(seed)
            expect(camp.tents.length, seed).toBeGreaterThanOrEqual(17)
            for(const tent of camp.tents)
            {
                expect(height(tent.x, tent.z)).toBeGreaterThan(0.6)
                expect(Math.abs(height(tent.x, tent.z) - height(camp.x, camp.z))).toBeLessThan(2.5)
                expect(Math.hypot(tent.x - camp.tree.x, tent.z - camp.tree.z)).toBeGreaterThan(3.2)
                expect(Math.hypot(tent.x - camp.spawn.x, tent.z - camp.spawn.z)).toBeGreaterThan(4)
            }
        }
    })

    it('facing points along the player\'s forward direction', () =>
    {
        const h = facing(0, 0, 0, -10) // straight ahead is -z
        expect(-Math.sin(h)).toBeCloseTo(0, 5)
        expect(-Math.cos(h)).toBeCloseTo(-1, 5)
    })
})

describe('the camp is solid', () =>
{
    it('you cannot walk through the fire or the tree, but you can jump over the fire', () =>
    {
        const camp = campFor('p')
        const bodies = campBodies(camp)
        const intoFire = resolve(camp.x + 0.2, camp.z, PLAYER_RADIUS, bodies, 0)
        expect(Math.hypot(intoFire.x - camp.x, intoFire.z - camp.z)).toBeGreaterThan(0.9)
        const overFire = resolve(camp.x + 0.2, camp.z, PLAYER_RADIUS, bodies, FIRE_HEIGHT + 0.1)
        expect(overFire.x).toBeCloseTo(camp.x + 0.2, 5)
        const intoTree = resolve(camp.tree.x, camp.tree.z + 0.1, PLAYER_RADIUS, bodies, 5)
        expect(Math.hypot(intoTree.x - camp.tree.x, intoTree.z - camp.tree.z)).toBeGreaterThan(0.8)
    })
})
