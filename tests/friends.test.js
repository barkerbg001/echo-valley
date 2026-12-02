// The friends tracker: compass words, gentle distances, the order of the list, and the first nudge.
import { describe, it, expect } from 'vitest'
import { compassWord, roughDistance, friendLines, firstNudge } from '../sources/Game/State/friendsLogic.js'

describe('words for where', () =>
{
    it('names the eight compass points (north is -z)', () =>
    {
        expect(compassWord(0, -10)).toBe('north')
        expect(compassWord(10, -10)).toBe('north-east')
        expect(compassWord(10, 0)).toBe('east')
        expect(compassWord(0, 10)).toBe('south')
        expect(compassWord(-10, 0)).toBe('west')
        expect(compassWord(-10, -10)).toBe('north-west')
    })

    it('says distances gently', () =>
    {
        expect(roughDistance(10)).toBe('close by')
        expect(roughDistance(243)).toBe('about 240 m')
        expect(roughDistance(1460)).toBe('about 1.5 km')
    })
})

describe('the list', () =>
{
    const homes = { a: { homeX: 0, homeZ: -300 }, b: { homeX: 100, homeZ: 0 }, c: { homeX: 0, homeZ: 50 }, d: { homeX: 900, homeZ: 0 } }
    const lines = friendLines({
        letters: ['a', 'b', 'c', 'd'],
        atCamp: ['c'],
        active: { d: {} },
        plans: { d: { title: 'Patrol' } },
        homes,
        player: { x: 0, z: 0 },
        progressWords: () => '1 of 3',
    })

    it('puts favours under way first, then who is waiting (nearest first), then who is home', () =>
    {
        expect(lines.map((l) => l.letter)).toEqual(['d', 'b', 'a', 'c'])
        expect(lines[0].words).toBe('Patrol: 1 of 3')
        expect(lines[1].words).toBe('Has a favour to ask · lives about 100 m east')
        expect(lines[2].words).toBe('Has a favour to ask · lives about 300 m north')
        expect(lines[3].words).toBe('Home at camp')
    })

    it('nudges a new player towards the nearest friend still waiting', () =>
    {
        expect(firstNudge(lines, (l) => ({ b: 'Kofi' })[l])).toEqual({ title: 'Kofi has a favour to ask', detail: 'Look for the gold ! about 100 m east' })
        expect(firstNudge(lines.filter((l) => l.status !== 'waiting'), () => '')).toBe(null)
    })
})
