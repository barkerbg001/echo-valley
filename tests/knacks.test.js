// Knacks: friends you help teach you their way of getting about.
import { describe, it, expect } from 'vitest'
import { JUMP } from '../sources/Game/State/jumpLogic.js'
import { PROFILES, LETTERS, jumpSettings, speeds } from '../sources/Game/characterProfiles.js'
import { TIERS, climb } from '../sources/Game/State/lookoutsLogic.js'
import { KNACKS, TEACHERS, KNACK_GLIDE, knacksFor, knackEffects, knackJump } from '../sources/Game/State/knacksLogic.js'

describe('learning knacks', () =>
{
    it('every teacher is a real character, with words to say what the knack does', () =>
    {
        for(const letter of TEACHERS)
        {
            expect(LETTERS).toContain(letter)
            expect(KNACKS[letter].name.length).toBeGreaterThan(2)
            expect(KNACKS[letter].about.length).toBeGreaterThan(5)
        }
    })

    it('comes from friends helped, never from yourself, and nothing else', () =>
    {
        expect(knacksFor([], 'a')).toEqual([])
        expect(knacksFor(['r', 'b'], 'a').map((k) => k.letter)).toEqual(['r'])
        expect(knacksFor(['r'], 'r')).toEqual([]) // Kage cannot teach Kage
        expect(knacksFor(TEACHERS, 'a')).toHaveLength(TEACHERS.length)
    })

    it('adds up sensibly, and nothing learned changes nothing', () =>
    {
        const none = knackEffects([])
        expect(knackJump(jumpSettings('a', JUMP), none)).toEqual(jumpSettings('a', JUMP))
        const all = knackEffects(knacksFor(TEACHERS, 'a'))
        expect(all).toMatchObject({ extraJumps: 1, airDash: 1.5, glide: true, run: 1.12, animalCalm: 0.5, magnet: 5, seaLegs: 1.4 })
    })

    it('a kite glide is for those who cannot glide; gliders keep their own', () =>
    {
        const kite = knackEffects(knacksFor(['n'], 'a'))
        expect(knackJump(jumpSettings('a', JUMP), kite).glide).toBe(KNACK_GLIDE)
        const hover = jumpSettings('h', JUMP) // the hover robot already glides
        expect(knackJump(hover, kite).glide).toBe(hover.glide)
    })
})

describe('knacks open new ground', () =>
{
    it('the ninja\'s leap gets a plain double jumper up the sky steps', () =>
    {
        const leap = knackEffects(knacksFor(['r'], 'b'))
        for(const letter of LETTERS.filter((l) => PROFILES[l].jumps === 2 && l !== 'r'))
        {
            const plain = climb(jumpSettings(letter, JUMP), speeds(letter).walk)
            const taught = climb(knackJump(jumpSettings(letter, JUMP), leap), speeds(letter).walk)
            const sky = TIERS[2].rise
            if(!plain.canLand(sky))
                expect(taught.canLand(sky), letter).toBe(true)
        }
    })
})
