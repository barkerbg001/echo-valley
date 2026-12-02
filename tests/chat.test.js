// Campers chatting: who talks, what they say, and that every line is there to be said.
import { describe, it, expect } from 'vitest'
import { LETTERS } from '../sources/Game/characterProfiles.js'
import { VOICES, PAIRS, MOMENTS, pickChat, campGreeting } from '../sources/Game/State/chatLogic.js'

describe('voices', () =>
{
    it('everyone has things to say and ways to answer', () =>
    {
        for(const letter of LETTERS)
        {
            expect(VOICES[letter]?.says.length, letter).toBeGreaterThan(1)
            expect(VOICES[letter]?.replies.length, letter).toBeGreaterThan(1)
        }
    })

    it('pair exchanges are between two real characters, who take turns', () =>
    {
        for(const [a, b, lines] of PAIRS)
        {
            expect(LETTERS).toContain(a)
            expect(LETTERS).toContain(b)
            expect(a).not.toBe(b)
            expect(lines.length).toBeGreaterThan(1)
            for(const [who] of lines)
                expect([a, b]).toContain(who)
        }
    })
})

describe('a chat at camp', () =>
{
    it('needs two friends by the fire', () =>
    {
        expect(pickChat([], 1)).toBe(null)
        expect(pickChat(['a'], 1)).toBe(null)
    })

    it('is between two friends who are there, and the same roll gives the same talk', () =>
    {
        const atCamp = ['a', 'c', 'f', 'o']
        for(let roll = 0; roll < 200; roll++)
        {
            const chat = pickChat(atCamp, roll)
            expect(chat.who[0]).not.toBe(chat.who[1])
            for(const line of chat.lines)
                expect(atCamp).toContain(line.who)
            expect(chat.lines.every((line) => line.text.length > 0)).toBe(true)
        }
        expect(pickChat(atCamp, 7)).toEqual(pickChat(atCamp, 7))
    })

    it('uses a pair\'s own exchange when both are home', () =>
    {
        const seen = new Set()
        for(let roll = 0; roll < 100; roll++)
            seen.add(pickChat(['d', 'o'], roll).lines[0].text)
        expect([...seen].some((text) => text.startsWith('Small metal friend'))).toBe(true)
    })

    it('notices the moment, and the player by name, never leaving a blank', () =>
    {
        const texts = new Set()
        for(let roll = 0; roll < 400; roll++)
            for(const line of pickChat(['a', 'b', 'c'], roll, { night: true, rain: true, festival: true }, 'Kage').lines)
                texts.add(line.text)
        expect([...texts].some((t) => MOMENTS.night.includes(t))).toBe(true)
        expect([...texts].some((t) => t.includes('Kage'))).toBe(true)
        expect([...texts].some((t) => t.includes('{player}'))).toBe(false)
    })

    it('a friend at camp greets the player in character', () =>
    {
        const greetings = new Set(Array.from({ length: 50 }, (_, i) => campGreeting('o', i, 'Suki')))
        expect(greetings.size).toBeGreaterThan(1)
        expect([...greetings].every((g) => !g.includes('{player}'))).toBe(true)
    })
})
