// Camper jobs: everyone has one, the basket fills as it should, and the jobs sit clear of camp.
import { describe, it, expect } from 'vitest'
import { LETTERS } from '../sources/Game/characterProfiles.js'
import { campFor, terrainSampler, tentsFor, seatsFor, TREE_OFFSET } from '../sources/Game/State/campLogic.js'
import { JOBS, KINDS, BASKET, jobOf, workers, fillBasket, jobPlaces, festivalThanks } from '../sources/Game/State/jobsLogic.js'

describe('who does what', () =>
{
    it('every character has exactly one job', () =>
    {
        for(const letter of LETTERS)
        {
            const kinds = KINDS.filter((kind) => JOBS[kind].letters.includes(letter))
            expect(kinds, letter).toHaveLength(1)
            expect(jobOf(letter).kind).toBe(kinds[0])
        }
        expect(jobOf('zz')).toBe(null)
    })

    it('counts the workers at camp', () =>
    {
        expect(workers([])).toEqual({ gather: 0, garden: 0, fire: 0, lamps: 0, kite: 0 })
        expect(workers(['i', 'm', 'o', 'n'])).toMatchObject({ gather: 2, fire: 1, kite: 1, garden: 0 })
    })

    it('the festival thanks everyone for their work', () =>
    {
        const thanks = festivalThanks(['o', 'a'], (l) => ({ o: 'Grut', a: 'Old Tam' })[l])
        expect(thanks).toEqual(['Grut keeps the fire fed', 'Old Tam grows the flower beds'])
    })
})

describe('the echo basket', () =>
{
    it('nobody gathering, nothing gathered', () =>
    {
        expect(fillBasket({ echoes: 0, progress: 0 }, 0, 1000)).toEqual({ echoes: 0, progress: 0 })
    })

    it('fills at one echo per gatherer per while, faster with more gatherers', () =>
    {
        expect(fillBasket({ echoes: 0, progress: 0 }, 1, BASKET.every).echoes).toBe(1)
        expect(fillBasket({ echoes: 0, progress: 0 }, 3, BASKET.every).echoes).toBe(3)
        const half = fillBasket({ echoes: 0, progress: 0 }, 1, BASKET.every / 2)
        expect(half.echoes).toBe(0)
        expect(half.progress).toBeCloseTo(0.5, 5)
        // small steps add up the same as one big one
        let basket = { echoes: 0, progress: 0 }
        for(let i = 0; i < 600; i++)
            basket = fillBasket(basket, 2, BASKET.every / 100)
        expect(basket.echoes).toBe(12)
    })

    it('a full basket waits to be emptied', () =>
    {
        const full = fillBasket({ echoes: 0, progress: 0 }, 7, BASKET.every * 100)
        expect(full).toEqual({ echoes: BASKET.most, progress: 0 })
        expect(fillBasket(full, 7, 999)).toEqual(full)
    })
})

describe('where the jobs show', () =>
{
    it('the basket is by the echo stone; beds and posts keep clear of the tree, seats and tents', () =>
    {
        for(const seed of ['p', 'echo', 'moss-run', 'jobs-1', 'jobs-2'])
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed, elevation)
            const places = jobPlaces(camp)
            expect(Math.hypot(places.basket.x - camp.stone.x, places.basket.z - camp.stone.z), seed).toBeLessThan(2.5)
            const tree = { x: camp.x + TREE_OFFSET.x, z: camp.z + TREE_OFFSET.z }
            const tents = tentsFor(camp, elevation)
            for(const spot of [...places.beds, ...places.posts])
            {
                expect(Math.hypot(spot.x - tree.x, spot.z - tree.z), seed).toBeGreaterThan(2)
                for(const seat of seatsFor(camp))
                    expect(Math.hypot(spot.x - seat.x, spot.z - seat.z), seed).toBeGreaterThan(1.5)
                for(const tent of tents)
                    expect(Math.hypot(spot.x - tent.x, spot.z - tent.z), seed).toBeGreaterThan(1.8)
            }
            expect(places.beds).toHaveLength(3)
            expect(places.posts).toHaveLength(6)
        }
    })
})
