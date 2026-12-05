// Your valleys: finding every saved valley, summing each up, renaming and forgetting one.
import { describe, it, expect } from 'vitest'
import { NAMES_KEY, PLAYED_KEY, valleySeeds, valleyList, keysOf, cleanName, whenPlayed, updated } from '../sources/worldsLogic.js'

const store = {
    'echo-valley:favours:meadow': JSON.stringify({ atCamp: ['a', 'b', 'c'] }),
    'echo-valley:place:meadow': '{}',
    'echo-valley:builds:meadow': '[]',
    'echo-valley:place:hollow-oak': '{}',
    'echo-valley:echoes:hollow-oak': '{}',
    'echo-valley:settings': '{}', // not a valley
    'echo-valley:corner-journal': '[]', // not a valley either
    [NAMES_KEY]: JSON.stringify({ meadow: '  Sunny   meadow  ' }),
    [PLAYED_KEY]: JSON.stringify({ meadow: 1000, 'hollow-oak': 5000 }),
}
const keys = Object.keys(store)
const get = (key) => store[key] ?? null

describe('your valleys', () =>
{
    it('finds every saved valley, and nothing that is not one', () =>
    {
        expect(valleySeeds(keys).sort()).toEqual(['hollow-oak', 'meadow'])
        expect(valleySeeds(['echo-valley:settings', 'other:place:x'])).toEqual([])
    })

    it('sums each up, the last played first', () =>
    {
        const list = valleyList(keys, get)
        expect(list.map((v) => v.seed)).toEqual(['hollow-oak', 'meadow'])
        expect(list[1]).toMatchObject({ name: 'Sunny meadow', named: true, home: 3, total: 17, played: 1000 })
        expect(list[0]).toMatchObject({ name: 'hollow-oak', named: false, home: 0 })
    })

    it('copes with odd saved data', () =>
    {
        const odd = { 'echo-valley:favours:x': 'not json', [NAMES_KEY]: '[1,2]', [PLAYED_KEY]: 'nope' }
        expect(valleyList(Object.keys(odd), (k) => odd[k] ?? null)).toEqual([{ seed: 'x', name: 'x', named: false, type: 'valley', typeName: 'Valley', home: 0, total: 17, played: 0 }])
    })

    it('forgets only that valley’s own saves', () =>
    {
        expect(keysOf(keys, 'meadow').sort()).toEqual(['echo-valley:builds:meadow', 'echo-valley:favours:meadow', 'echo-valley:place:meadow'])
        expect(keysOf(keys, 'mead')).toEqual([])
    })

    it('tidies names, and says when in words', () =>
    {
        expect(cleanName('  a\n  b ')).toBe('a b')
        expect(cleanName('x'.repeat(80))).toHaveLength(40)
        expect(cleanName(null)).toBe('')
        const now = 100 * 86400000
        expect(whenPlayed(0, now)).toBe('')
        expect(whenPlayed(now - 30000, now)).toBe('just now')
        expect(whenPlayed(now - 10 * 60000, now)).toBe('10 minutes ago')
        expect(whenPlayed(now - 3600000, now)).toBe('1 hour ago')
        expect(whenPlayed(now - 30 * 3600000, now)).toBe('yesterday')
        expect(whenPlayed(now - 5 * 86400000, now)).toBe('5 days ago')
    })

    it('updates and forgets entries in the names and played maps', () =>
    {
        const named = updated(null, 'meadow', 'Home')
        expect(JSON.parse(named)).toEqual({ meadow: 'Home' })
        expect(JSON.parse(updated(named, 'meadow'))).toEqual({})
    })
})
