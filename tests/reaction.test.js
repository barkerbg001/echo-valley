// Friends reacting to a thrown mushroom: a bonk, a curious look, or nothing; the nearest friend
// reacts; every friend has their own lines.
import { describe, it, expect } from 'vitest'
import { REACT, LINES, reaction, reactionLine, reactionPose, whoReacts } from '../sources/Game/State/reactionLogic.js'
import { LETTERS } from '../sources/Game/characterProfiles.js'

describe('reactions', () =>
{
    it('a mushroom on someone is a bonk, close by is curious, further off is nothing', () =>
    {
        expect(reaction(0)).toBe('bonk')
        expect(reaction(REACT.hit)).toBe('bonk')
        expect(reaction(REACT.hit + 0.1)).toBe('near')
        expect(reaction(REACT.near)).toBe('near')
        expect(reaction(REACT.near + 0.1)).toBe(null)
        expect(reaction(NaN)).toBe(null)
    })

    it('every friend has a bonk, a curious and an again line of their own', () =>
    {
        for(const letter of LETTERS)
        {
            expect(LINES[letter]).toHaveLength(3)
            const [bonk, near, again] = LINES[letter]
            expect(reactionLine(letter, 'bonk')).toBe(bonk)
            expect(reactionLine(letter, 'near')).toBe(near)
            expect(reactionLine(letter, 'bonk', true)).toBe(again)
            expect(new Set([bonk, near, again]).size).toBe(3)
        }
        expect(reactionLine('zz', 'bonk')).toBeTruthy()
    })

    it('shakes their head at a bonk and nods at a curious look', () =>
    {
        expect(reactionPose('bonk')).toBe('emote-no')
        expect(reactionPose('near')).toBe('emote-yes')
    })

    it('only the nearest friend in reach reacts', () =>
    {
        const people = [{ character: 'a', x: 4, z: 0 }, { character: 'b', x: 1, z: 0 }, { character: 'c', x: 30, z: 0 }]
        expect(whoReacts(people, 0, 0)).toEqual({ person: people[1], kind: 'bonk' })
        expect(whoReacts(people, 7, 0)).toEqual({ person: people[0], kind: 'near' })
        expect(whoReacts(people, 15, 0)).toBe(null)
        expect(whoReacts([], 0, 0)).toBe(null)
    })
})
