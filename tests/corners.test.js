// Camp corners: the recipe grammar, the found things, matching loosely, and what friends would love.
import { describe, it, expect } from 'vitest'
import { LETTERS } from '../sources/Game/characterProfiles.js'
import { campFor, terrainSampler } from '../sources/Game/State/campLogic.js'
import { THINGS, KINDS, CORNER, NAMES, ALL_CORNERS, corner, recipe, thingsInCell, thingsAround, starterThings, findCorners, LIKES, tastesFor, claims, dropSpot } from '../sources/Game/State/cornersLogic.js'

const at = (kind, x, z, id = `${kind}:${x}:${z}`) => ({ id, kind, x, z })

describe('the corners there are', () =>
{
    it('five kinds of thing make 25 corners, each with its own name and recipe', () =>
    {
        expect(KINDS).toHaveLength(5)
        expect(ALL_CORNERS).toHaveLength(25)
        const names = ALL_CORNERS.map((key) => corner(key).name)
        expect(new Set(names).size).toBe(25)
        expect(names.every(Boolean)).toBe(true)
        expect(corner('stone+log')).toMatchObject({ name: 'Sitting stones', recipe: '3 stones with a log beside them' })
        expect(corner('flower+')).toMatchObject({ name: 'Flower patch', recipe: '3 bunches of flowers together' })
        expect(corner('stone+stone')).toBe(null)
        expect(corner('gold+')).toBe(null)
        expect(Object.keys(NAMES)).toEqual(KINDS)
        expect(recipe('shell', 'mushroom')).toBe('3 shells with a mushroom beside them')
    })
})

describe('found things', () =>
{
    it('lie on dry land, shells by the shore, the same every visit', () =>
    {
        for(const seed of ['p', 'echo', 'corners-1'])
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed, elevation)
            const things = thingsAround(seed, camp, camp.x, camp.z, 300, elevation)
            expect(things.length, seed).toBeGreaterThan(20)
            for(const thing of things)
            {
                const y = elevation(thing.x, thing.z)
                expect(y).toBeGreaterThan(0.35)
                expect(KINDS).toContain(thing.kind)
                if(thing.kind === 'shell')
                    expect(y).toBeLessThan(1.8)
                expect(Math.hypot(thing.x - camp.x, thing.z - camp.z)).toBeGreaterThan(22) // camp stays tidy
            }
            expect(thingsAround(seed, camp, camp.x, camp.z, 300, elevation)).toEqual(things)
            expect(thingsInCell(seed, 3, -2, elevation)).toEqual(thingsInCell(seed, 3, -2, elevation))
        }
    })

    it('a few wait a short walk from camp: enough for a first corner', () =>
    {
        for(const seed of ['p', 'echo', 'moss-run', 'corners-1', 'corners-2'])
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed, elevation)
            const start = starterThings(camp, elevation)
            expect(start, seed).toHaveLength(6)
            expect(start.filter((t) => t.kind === 'stone')).toHaveLength(3)
            for(const thing of start)
            {
                const d = Math.hypot(thing.x - camp.x, thing.z - camp.z)
                expect(d).toBeGreaterThan(20)
                expect(d).toBeLessThan(30)
                expect(elevation(thing.x, thing.z)).toBeGreaterThan(0.4)
            }
        }
    })
})

describe('making corners', () =>
{
    it('three of a kind together make one; two do not; too far apart do not', () =>
    {
        expect(findCorners([at('stone', 0, 0), at('stone', 1, 0)])).toEqual([])
        expect(findCorners([at('stone', 0, 0), at('stone', 5, 0), at('stone', 10, 0)])).toEqual([])
        const [one] = findCorners([at('stone', 0, 0), at('stone', 1.5, 0), at('stone', 0.7, 1.4)])
        expect(one).toMatchObject({ key: 'stone+', name: 'Stone circle' })
        expect(one.things).toHaveLength(3)
    })

    it('a loose chain still counts, and what is beside it gives it its character', () =>
    {
        const placed = [at('stone', 0, 0), at('stone', 2.2, 0), at('stone', 4.3, 0.5), at('log', 2, 2.5), at('flower', 9, 9)]
        const [one] = findCorners(placed)
        expect(one.key).toBe('stone+log')
        expect(one.name).toBe('Sitting stones')
    })

    it('the kind most often beside it wins', () =>
    {
        const placed = [at('flower', 0, 0), at('flower', 1, 0), at('flower', 0, 1), at('stone', -2, 0), at('shell', 2.5, 0), at('shell', 0, 2.6)]
        expect(findCorners(placed)[0].key).toBe('flower+shell')
    })

    it('two groups make two corners', () =>
    {
        const placed = [at('log', 0, 0), at('log', 1, 0), at('log', 2, 0), at('mushroom', 20, 0), at('mushroom', 21, 0), at('mushroom', 20, 1), at('log', 21, 1.5)]
        expect(findCorners(placed).map((c) => c.key).sort()).toEqual(['log+', 'mushroom+log'])
    })

    it('a thing is set down a step in front of the player', () =>
    {
        const spot = dropSpot(10, 10, 0)
        expect(spot.x).toBeCloseTo(10, 5)
        expect(spot.z).toBeCloseTo(10 - 1.3, 5)
    })
})

describe('what friends would love', () =>
{
    it('everyone has a corner that suits them, the same every visit, different in other valleys', () =>
    {
        const tastes = tastesFor('p', LETTERS)
        for(const letter of LETTERS)
        {
            const wish = corner(tastes[letter])
            expect(wish, letter).not.toBe(null)
            expect(LIKES[letter]).toContain(wish.base)
        }
        expect(tastesFor('p', LETTERS)).toEqual(tastes)
        expect(tastesFor('echo', LETTERS)).not.toEqual(tastes)
    })

    it('a friend at camp claims a matching corner once, and two friends cannot share one', () =>
    {
        const placed = [at('stone', 0, 0), at('stone', 1, 0), at('stone', 0, 1), at('log', 1.5, 1.5)]
        const corners = findCorners(placed)
        const tastes = { o: 'stone+log', c: 'stone+log', a: 'flower+' }
        expect(claims(corners, tastes, ['a', 'o', 'c'], {})).toEqual([{ letter: 'o', corner: corners[0] }])
        expect(claims(corners, tastes, ['o', 'c'], { o: 'stone+log' })).toEqual([{ letter: 'c', corner: corners[0] }])
        expect(claims(corners, tastes, ['a'], {})).toEqual([])
    })

    it('every friend’s likes are real kinds', () =>
    {
        for(const letter of LETTERS)
            for(const kind of LIKES[letter])
                expect(THINGS[kind], letter).toBeTruthy()
        expect(CORNER.zone).toBeGreaterThan(20)
    })
})
