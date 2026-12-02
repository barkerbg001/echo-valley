// The echo stone: what upgrades cost and what they do.
import { describe, it, expect } from 'vitest'
import {
    UPGRADES, KINDS, PRICES, emptyLevels, bought, nextPrice, canBuy, upgradeJump, powerDuration,
} from '../sources/Game/State/upgradesLogic.js'
import { JUMP, createJump, pressJump, stepJump } from '../sources/Game/State/jumpLogic.js'
import { jumpSettings } from '../sources/Game/characterProfiles.js'
import { echoesAround } from '../sources/Game/State/collectiblesLogic.js'
import { campFor } from '../sources/Game/State/campLogic.js'

/** How high, and how long in the air, for these presses (seconds), holding jump throughout. */
function flight(settings, presses, holding = true)
{
    const jump = createJump()
    let y = 0
    let top = 0
    let air = 0
    const queue = [...presses]
    for(let t = 0; t < 10; t += 1 / 120)
    {
        while(queue.length && queue[0] <= t)
        {
            queue.shift()
            pressJump(jump, settings)
        }
        y = stepJump(jump, y, 0, 1 / 120, settings, holding)
        top = Math.max(top, y)
        if(jump.airborne)
            air += 1 / 120
    }
    return { top, air }
}

describe('prices', () =>
{
    it('there is a price for every level of every upgrade, and each costs more than the last', () =>
    {
        const levels = KINDS.reduce((n, kind) => n + UPGRADES[kind].levels, 0)
        expect(PRICES).toHaveLength(levels)
        for(let i = 1; i < PRICES.length; i++)
            expect(PRICES[i]).toBeGreaterThan(PRICES[i - 1])
    })

    it('buying everything takes most, but not all, of the echoes within reach of camp', () =>
    {
        const total = PRICES.reduce((a, b) => a + b, 0)
        const camp = campFor('p')
        const near = echoesAround('p', camp.x, camp.z, 600).length
        expect(total).toBeLessThan(near * 0.75)
        expect(total).toBeGreaterThan(near * 0.4)
        expect(PRICES[0]).toBeLessThan(echoesAround('p', camp.x, camp.z, 150).length / 2) // the first is quick
    })

    it('the next price depends on how many upgrades are bought, not which', () =>
    {
        expect(nextPrice(emptyLevels())).toBe(PRICES[0])
        expect(nextPrice({ ...emptyLevels(), glide: 1 })).toBe(PRICES[1])
        expect(nextPrice({ ...emptyLevels(), lantern: 1 })).toBe(PRICES[1])
        expect(nextPrice({ glide: 2, jump: 2, power: 2, lantern: 1 })).toBe(null)
        expect(bought({ glide: 2, jump: 1, power: 0, lantern: 1 })).toBe(4)
    })

    it('you need enough echoes, and cannot buy past the last level', () =>
    {
        expect(canBuy(emptyLevels(), 'glide', PRICES[0] - 1)).toMatchObject({ ok: false, reason: 'short' })
        expect(canBuy(emptyLevels(), 'glide', PRICES[0])).toMatchObject({ ok: true, price: PRICES[0] })
        expect(canBuy({ ...emptyLevels(), lantern: 1 }, 'lantern', 999)).toMatchObject({ ok: false, reason: 'max' })
        expect(canBuy({ ...emptyLevels(), glide: 2 }, 'glide', 999)).toMatchObject({ ok: false, reason: 'max' })
    })
})

describe('what upgrades do', () =>
{
    it('no upgrades: jumps are exactly as before', () =>
    {
        for(const letter of 'abgh')
            expect(upgradeJump(jumpSettings(letter, JUMP), emptyLevels())).toEqual(jumpSettings(letter, JUMP))
    })

    it('the glide upgrade lets anyone glide, and further at level 2', () =>
    {
        const kofi = jumpSettings('b', JUMP)
        const none = flight(kofi, [0, 0.4]).air
        const one = flight(upgradeJump(kofi, { glide: 1 }), [0, 0.4]).air
        const two = flight(upgradeJump(kofi, { glide: 2 }), [0, 0.4]).air
        expect(one).toBeGreaterThan(none * 1.3)
        expect(two).toBeGreaterThan(one * 1.2)
        // only while holding jump
        expect(flight(upgradeJump(kofi, { glide: 1 }), [0, 0.4], false).air).toBeCloseTo(none, 1)
    })

    it('the hover robot, who already glides, glides much further', () =>
    {
        const h3 = jumpSettings('h', JUMP)
        expect(flight(upgradeJump(h3, { glide: 1 }), [0, 0.4]).air).toBeGreaterThan(flight(h3, [0, 0.4]).air * 1.2)
    })

    it('springier jumps go higher, the double jump most of all', () =>
    {
        const kofi = jumpSettings('b', JUMP)
        const single = (levels) => flight(upgradeJump(kofi, levels), [0], false).top
        const double = (levels) => flight(upgradeJump(kofi, levels), [0, 0.4], false).top
        expect(single({ jump: 1 })).toBeGreaterThan(single({}) * 1.08)
        expect(double({ jump: 1 }) - single({ jump: 1 })).toBeGreaterThan((double({}) - single({})) * 1.2)
        expect(double({ jump: 2 })).toBeGreaterThan(double({ jump: 1 }))
    })

    it('longer power-ups: 20, 25, then 30 seconds', () =>
    {
        expect(powerDuration(emptyLevels())).toBe(20)
        expect(powerDuration({ power: 1 })).toBe(25)
        expect(powerDuration({ power: 2 })).toBe(30)
    })

    it('every upgrade level says what it does', () =>
    {
        for(const upgrade of Object.values(UPGRADES))
        {
            expect(upgrade.about).toHaveLength(upgrade.levels)
            expect(upgrade.label.length).toBeGreaterThan(3)
        }
    })
})
