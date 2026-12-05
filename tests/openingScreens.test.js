// The opening screens: a new valley's name and seed, Again, searching Your valleys, picking the next
// row after a delete, and the words and fraction on the loading bar.
import { describe, it, expect } from 'vitest'
import { prettyName, cleanSeed, newValley, againFrom, matching, pickAfter, loadingStep, SEARCH_FROM } from '../sources/worldsLogic.js'

const valleys = [
    { seed: 'amber-brook', name: 'Amber Brook', type: 'valley', typeName: 'Valley' },
    { seed: 'fern-glen~isles', name: 'Grandad’s islands', type: 'isles', typeName: 'Isles' },
    { seed: 'moss-peak~highlands', name: 'moss-peak', type: 'highlands', typeName: 'Highlands' },
]

describe('a new valley', () =>
{
    it('dresses a seed up as a name', () =>
    {
        expect(prettyName('amber-brook')).toBe('Amber Brook')
        expect(prettyName('fern-glen~isles')).toBe('Fern Glen')
        expect(prettyName('x')).toBe('X')
    })

    it('tidies a typed seed, keeping the land out of it', () =>
    {
        expect(cleanSeed('  my   seed ')).toBe('my seed')
        expect(cleanSeed('pine~isles')).toBe('pineisles')
        expect(cleanSeed(null)).toBe('')
        expect(cleanSeed('s'.repeat(90))).toHaveLength(40)
    })

    it('makes the seed from the typed one, or else the random one, with the land on it', () =>
    {
        expect(newValley({ name: 'Home', seed: '', type: 'valley', fallback: 'amber-dale' })).toEqual({ seed: 'amber-dale', name: 'Home', clash: null })
        expect(newValley({ name: '', seed: 'pine', type: 'isles', fallback: 'x' }).seed).toBe('pine~isles')
        // a name that only repeats the seed is not kept
        expect(newValley({ name: ' pine ', seed: 'pine', type: 'valley', fallback: 'x' }).name).toBe('')
    })

    it('notices when the seed is a valley you already have', () =>
    {
        expect(newValley({ name: '', seed: 'fern-glen', type: 'isles', fallback: 'x', existing: valleys }).clash).toBe(valleys[1])
        // the same seed on other land is a different valley
        expect(newValley({ name: '', seed: 'fern-glen', type: 'meadows', fallback: 'x', existing: valleys }).clash).toBeNull()
    })

    it('fills the page in again from a valley', () =>
    {
        expect(againFrom(valleys[1])).toEqual({ name: 'Grandad’s islands', seed: 'fern-glen', type: 'isles' })
        const again = againFrom(valleys[1])
        expect(newValley({ ...again, fallback: 'x', existing: valleys }).seed).toBe('fern-glen~isles')
    })
})

describe('your valleys', () =>
{
    it('searches by name, seed or land', () =>
    {
        expect(matching(valleys, '')).toBe(valleys)
        expect(matching(valleys, 'ISLES').map((v) => v.seed)).toEqual(['fern-glen~isles'])
        expect(matching(valleys, 'grandad isl')).toHaveLength(1)
        expect(matching(valleys, 'peak')).toEqual([valleys[2]])
        expect(matching(valleys, 'nothing')).toEqual([])
        expect(SEARCH_FROM).toBeGreaterThan(1)
    })

    it('picks the next row down after a delete, or the one above at the end', () =>
    {
        expect(pickAfter(valleys, 'amber-brook')).toBe('fern-glen~isles')
        expect(pickAfter(valleys, 'moss-peak~highlands')).toBe('fern-glen~isles')
        expect(pickAfter([valleys[0]], 'amber-brook')).toBeNull()
    })
})

describe('the loading bar', () =>
{
    it('says what it is doing and only fills up', () =>
    {
        expect(loadingStep()).toEqual({ fraction: 0.04, words: 'Waking the valley…' })
        const early = loadingStep({ ready: 1, total: 10 })
        const late = loadingStep({ ready: 9, total: 10 })
        expect(early.words).toBe('Shaping the land…')
        expect(late.words).toBe('Laying the ground…')
        expect(late.fraction).toBeGreaterThan(early.fraction)
        expect(loadingStep({ ready: 10, total: 10 }).fraction).toBeLessThan(1)
        expect(loadingStep({ ready: 99, total: 10 }).fraction).toBeLessThanOrEqual(0.92)
        expect(loadingStep({ ready: 0, total: 10, here: true })).toEqual({ fraction: 1, words: 'Nearly there…' })
    })
})
