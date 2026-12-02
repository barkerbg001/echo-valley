// Sky lookouts: trails of floating stones up to islands, opening up as the player's jumps grow.
import { describe, it, expect } from 'vitest'
import { JUMP } from '../sources/Game/State/jumpLogic.js'
import { PROFILES, LETTERS, jumpSettings, speeds } from '../sources/Game/characterProfiles.js'
import { upgradeJump } from '../sources/Game/State/upgradesLogic.js'
import { campFor, terrainSampler, seatsFor } from '../sources/Game/State/campLogic.js'
import {
    TIERS, STEP_RADIUS, GAP, lookoutsFor, surfacesOf, groundAt, pushOut, onIsle, climb,
} from '../sources/Game/State/lookoutsLogic.js'

/** What a character can climb, with these upgrades and power-ups. */
function tiersFor(letter, levels = {}, { spring = false, feather = false } = {})
{
    const settings = upgradeJump(jumpSettings(letter, JUMP), levels)
    const jump = { ...settings, max: settings.max + (spring ? 1 : 0), gravity: settings.gravity * (feather ? 0.5 : 1) }
    const reach = climb(jump, speeds(letter).walk, PROFILES[letter].quirks.airDash)
    return TIERS.map((tier) => reach.canLand(tier.rise))
}
const EVERYTHING = [{ jump: 2, glide: 2 }, { spring: true, feather: true }]

describe('which trails each character can climb', () =>
{
    it('everyone can climb the first trail from the start, and every trail with everything', () =>
    {
        for(const letter of LETTERS)
        {
            expect(tiersFor(letter)[0], letter).toBe(true)
            expect(tiersFor(letter, ...EVERYTHING), letter).toEqual([true, true, true, true])
        }
    })

    it('the second needs a double jump: a Spring for anyone without one', () =>
    {
        for(const letter of LETTERS)
        {
            const double = PROFILES[letter].jumps >= 2
            expect(tiersFor(letter)[1], letter).toBe(double)
            expect(tiersFor(letter, {}, { spring: true })[1], letter).toBe(true)
        }
    })

    it('the third needs more than a plain double jump; springier jumps and a Spring get anyone up', () =>
    {
        for(const letter of LETTERS)
        {
            if(PROFILES[letter].jumps <= 2)
                expect(tiersFor(letter)[2], letter).toBe(false)
            expect(tiersFor(letter, { jump: 2 }, { spring: true })[2], letter).toBe(true)
        }
    })

    it('the last is out of reach without help: almost everyone needs the Feather', () =>
    {
        for(const letter of LETTERS)
            expect(tiersFor(letter)[3], letter).toBe(false)
        const withUpgradesAlone = LETTERS.filter((letter) => tiersFor(letter, { jump: 2, glide: 2 })[3])
        expect(withUpgradesAlone.length).toBeLessThanOrEqual(2)
    })

    it('each trail rises more than the one before', () =>
    {
        for(let i = 1; i < TIERS.length; i++)
            expect(TIERS[i].rise).toBeGreaterThan(TIERS[i - 1].rise)
    })
})

describe('where the lookouts are', () =>
{
    const seeds = Array.from({ length: 25 }, (_, i) => `look-${i}`).concat(['p', 'echo', 'moss-run'])

    it('four trails round every camp, from dry ground, clear of the ground and of each other', () =>
    {
        for(const seed of seeds)
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed, elevation)
            const lookouts = lookoutsFor(seed, camp, elevation)
            expect(lookouts, seed).toHaveLength(4)
            for(const lookout of lookouts)
            {
                expect(lookout.foot.y, seed).toBeGreaterThan(0.6)
                expect(lookout.lifted, seed).toBe(0)
                for(const s of [...lookout.stones, lookout.isle])
                {
                    expect(Math.hypot(s.x - camp.x, s.z - camp.z), seed).toBeGreaterThan(25)
                    expect(elevation(s.x, s.z), seed).toBeLessThan(s.top - s.thickness)
                }
                // each hop is the tier's rise, over the same gap
                const path = [{ ...lookout.foot, top: lookout.foot.y, radius: 0 }, ...lookout.stones, lookout.isle]
                for(let i = 1; i < path.length; i++)
                {
                    expect(path[i].top - path[i - 1].top, seed).toBeCloseTo(lookout.tier.rise, 5)
                    const edge = Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z) - path[i].radius - path[i - 1].radius
                    expect(edge, seed).toBeCloseTo(GAP, 5)
                }
            }
            // the further trails are the harder ones
            const far = lookouts.map((l) => Math.hypot(l.foot.x - camp.x, l.foot.z - camp.z))
            expect(far[3], seed).toBeGreaterThan(far[0])
            // the Feather waits by the last trail only, on dry land
            expect(lookouts.map((l) => !!l.feather), seed).toEqual([false, false, false, true])
            expect(elevation(lookouts[3].feather.x, lookouts[3].feather.z), seed).toBeGreaterThan(0)
        }
    })

    it('the same seed always gives the same lookouts', () =>
    {
        const elevation = terrainSampler('p')
        const camp = campFor('p', elevation)
        expect(lookoutsFor('p', camp, elevation)).toEqual(lookoutsFor('p', camp, elevation))
        expect(seatsFor(camp).length).toBeGreaterThan(0)
    })
})

describe('standing on stones', () =>
{
    const stone = { x: 0, z: 0, radius: STEP_RADIUS, top: 2, thickness: 0.45 }

    it('a stone is ground to land on, but not from underneath', () =>
    {
        expect(groundAt([stone], 0.5, 0, 2.05, 0)).toBe(2) // landing on it
        expect(groundAt([stone], 0.5, 0, 0, 0)).toBe(0) // walking under it
        expect(groundAt([stone], 2, 0, 2.05, 0)).toBe(0) // beside it: falls
        expect(groundAt([stone], 0.5, 0, 2.05, 3)).toBe(3) // the terrain is higher
    })

    it('walking into a stone pushes you out of its side; jumping into its underside stops you rising', () =>
    {
        const low = { ...stone, top: 1 }
        const side = pushOut([low], 0.8, 0, 0, 0.35)
        expect(side.x).toBeCloseTo(STEP_RADIUS + 0.35, 5)
        expect(side.bonk).toBe(false)
        expect(pushOut([low], 3, 0, 0, 0.35)).toEqual({ x: 3, z: 0, bonk: false })
        const under = pushOut([{ ...stone, top: 2.6 }], 0.2, 0, 0.6, 0.35)
        expect(under.bonk).toBe(true)
        expect(under.x).toBe(0.2)
    })

    it('knows when you are on a lookout', () =>
    {
        const elevation = terrainSampler('p')
        const [lookout] = lookoutsFor('p', campFor('p', elevation), elevation)
        expect(onIsle(lookout, lookout.isle.x + 1, lookout.isle.top, lookout.isle.z)).toBe(true)
        expect(onIsle(lookout, lookout.isle.x + 1, lookout.foot.y, lookout.isle.z)).toBe(false)
        expect(surfacesOf([lookout])).toHaveLength(lookout.stones.length + 1)
    })
})
