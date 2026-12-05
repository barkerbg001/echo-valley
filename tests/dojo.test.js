// The karate cow's dojo: where it stands, its walls and doors, its floor and steps, its rooms and belts.
import { describe, it, expect } from 'vitest'

import { PLAN, DOJO, dojoFor, toWorld, toLocal, wallPosts, groundAt, inside, roomAt, beltFor, senseiWords } from '../sources/Game/State/dojoLogic.js'
import { terrainSampler, campFor } from '../sources/Game/State/campLogic.js'
import { WATER } from '../sources/Game/State/waterLogic.js'

const SEEDS = ['echo', 'moo', 'dojo-1', 'valley-42', 'sprout']

describe('where the dojo stands', () =>
{
    it('is on dry ground, out from camp, its gate towards camp', () =>
    {
        for(const seed of SEEDS)
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed)
            const dojo = dojoFor(seed, camp, elevation)
            const far = Math.hypot(dojo.x - camp.x, dojo.z - camp.z)
            expect(far).toBeGreaterThanOrEqual(DOJO.near - 1)
            expect(far).toBeLessThanOrEqual(DOJO.far + 1)
            // the gate is nearer camp than the back wall is
            const gate = toWorld(dojo, 0, 15)
            const back = toWorld(dojo, 0, -6)
            expect(Math.hypot(gate.x - camp.x, gate.z - camp.z)).toBeLessThan(Math.hypot(back.x - camp.x, back.z - camp.z))
            // the floor is above every bit of ground under the house, and above the water
            for(const [lx, lz] of [[-9, -6], [9, -6], [-9, 6], [9, 6], [0, 0]])
            {
                const p = toWorld(dojo, lx, lz)
                expect(dojo.floor).toBeGreaterThan(elevation(p.x, p.z))
            }
            expect(dojo.floor).toBeGreaterThan(WATER.level)
        }
    })

    it('is the same every time for a seed', () =>
    {
        const elevation = terrainSampler('moo')
        const camp = campFor('moo')
        expect(dojoFor('moo', camp, elevation).x).toBe(dojoFor('moo', camp, elevation).x)
    })

    it('keeps clear of places to avoid', () =>
    {
        const elevation = terrainSampler('echo')
        const camp = campFor('echo')
        const first = dojoFor('echo', camp, elevation)
        const moved = dojoFor('echo', camp, elevation, [{ x: first.x, z: first.z, gap: 10 }])
        expect(Math.hypot(moved.x - first.x, moved.z - first.z)).toBeGreaterThan(20)
    })
})

describe('the plan', () =>
{
    const dojo = { x: 40, z: -25, facing: 1.1, floor: 5.6, plan: PLAN }

    it('turns plan points into the valley and back', () =>
    {
        for(const [lx, lz] of [[0, 0], [3, -4], [-9, 6], [1.5, 15]])
        {
            const w = toWorld(dojo, lx, lz)
            const l = toLocal(dojo, w.x, w.z)
            expect(l.x).toBeCloseTo(lx, 6)
            expect(l.z).toBeCloseTo(lz, 6)
        }
    })

    it('leaves the doorways open in the walls', () =>
    {
        const posts = wallPosts()
        const near = (x, z) => posts.some((p) => Math.hypot(p.x - x, p.z - z) < DOJO.post + 0.35)
        expect(near(0, 6)).toBe(false) // the front door
        expect(near(0, 2.5)).toBe(false) // genkan into the hall
        expect(near(-5.3, 2.5)).toBe(false) // changing room into the hall
        expect(near(5.3, 2.5)).toBe(false) // tea room into the hall
        expect(near(-5, 6)).toBe(true) // a wall
        expect(near(9, 0)).toBe(true)
        // no gaps a player could squeeze through elsewhere
        for(const p of posts)
            expect(posts.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) <= DOJO.gap + 1e-6)).toBe(true)
    })

    it('raises the floor over the house and slopes the steps down', () =>
    {
        const at = (lx, lz, terrain = 5) =>
        {
            const w = toWorld(dojo, lx, lz)
            return groundAt(dojo, w.x, w.z, terrain)
        }
        expect(at(0, 0)).toBe(dojo.floor)
        expect(at(0, 7)).toBeCloseTo(dojo.floor - 0.02) // the veranda
        expect(at(0, 8.45)).toBeCloseTo(dojo.floor, 1) // top step
        expect(at(0, 9.75)).toBeCloseTo(5, 1) // bottom step
        expect(at(0, 9.1)).toBeLessThan(dojo.floor)
        expect(at(0, 9.1)).toBeGreaterThan(5)
        expect(at(0, 13)).toBe(5) // the yard
        expect(at(0, 0, 8)).toBe(8) // never below the ground
        expect(groundAt(dojo, 0, 0, null)).toBe(null)
    })

    it('knows indoors and its rooms', () =>
    {
        const room = (lx, lz) =>
        {
            const w = toWorld(dojo, lx, lz)
            return roomAt(dojo, w.x, w.z)?.id ?? null
        }
        expect(room(0, -3)).toBe('hall')
        expect(room(0, 4)).toBe('genkan')
        expect(room(-5, 4)).toBe('changing')
        expect(room(5, 4)).toBe('office')
        expect(room(0, 7)).toBe(null)
        const w = toWorld(dojo, 0, 7)
        expect(inside(dojo, w.x, w.z)).toBe(false)
    })
})

describe('belts', () =>
{
    it('goes white to black by lessons', () =>
    {
        expect(beltFor(0).belt.name).toBe('White')
        expect(beltFor(0).toGo).toBe(1)
        expect(beltFor(1).belt.name).toBe('Yellow')
        expect(beltFor(4).belt.name).toBe('Orange')
        expect(beltFor(4).toGo).toBe(1)
        expect(beltFor(15).belt.name).toBe('Black')
        expect(beltFor(99).next).toBe(null)
    })

    it('gives Sensei words for every belt', () =>
    {
        expect(senseiWords(0, true).text).toMatch(/Sensei Moo/)
        expect(senseiWords(3, false).hint).toMatch(/orange belt: 2 more lessons to green/)
        expect(senseiWords(7, false).hint).toMatch(/1 more lesson to blue/)
        expect(senseiWords(20, false).text).toMatch(/black belt/i)
    })
})
