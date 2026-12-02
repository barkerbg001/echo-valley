// Repainting the valley: favours bring colour back round homes and along the way to camp.
import { describe, it, expect } from 'vitest'
import { RESTORE, liveliness, baseFade, patchesFor, restoreAt, fadeAt } from '../sources/Game/State/restoreLogic.js'

const camp = { x: 0, z: 0 }
const homes = { a: { homeX: 100, homeZ: 0 }, b: { homeX: 0, homeZ: -120 }, c: { homeX: -90, homeZ: 60 } }

describe('the faded valley', () =>
{
    it('starts faded everywhere but camp', () =>
    {
        expect(fadeAt(0, 0, camp, [], 0)).toBe(0)
        expect(fadeAt(200, 200, camp, [], 0)).toBeCloseTo(RESTORE.fade, 5)
    })

    it('brightens everywhere as friends are helped, and is in full colour with everyone home', () =>
    {
        const faded = [0, 0.25, 0.5, 0.75, 1].map((lively) => baseFade(lively))
        for(let i = 1; i < faded.length; i++)
            expect(faded[i]).toBeLessThan(faded[i - 1])
        expect(baseFade(1)).toBe(0)
        expect(liveliness(17, 17)).toBe(1)
        expect(liveliness(0, 17)).toBe(0)
        expect(liveliness(20, 17)).toBe(1) // never more than full
    })
})

describe('colour returning', () =>
{
    const done = [{ letter: 'a', at: -Infinity }]
    const patches = patchesFor(done, homes, camp, 0)

    it('round the helped friend\'s home, and along the way from there to camp', () =>
    {
        expect(restoreAt(100, 0, camp, patches)).toBe(1)
        expect(restoreAt(110, 10, camp, patches)).toBe(1)
        expect(restoreAt(50, 0, camp, patches)).toBe(1) // halfway along the trail
        expect(restoreAt(50, 2, camp, patches)).toBe(1)
        expect(restoreAt(50, 30, camp, patches)).toBe(0) // well off the trail
        expect(restoreAt(0, -120, camp, patches)).toBe(0) // someone not yet helped
    })

    it('a fresh patch spreads out over a few seconds, the trail reaching for camp as it grows', () =>
    {
        const at = 10
        const start = patchesFor([{ letter: 'a', at }], homes, camp, at)
        expect(start[0].grow).toBe(0)
        expect(restoreAt(100, 0, camp, start)).toBe(0)
        const half = patchesFor([{ letter: 'a', at }], homes, camp, at + RESTORE.grow / 2)
        expect(restoreAt(100, 0, camp, half)).toBe(1)
        expect(restoreAt(60, 0, camp, half)).toBe(1) // the trail has started out
        expect(restoreAt(20, 0, camp, half)).toBeLessThan(1) // but not yet arrived
        const full = patchesFor([{ letter: 'a', at }], homes, camp, at + RESTORE.grow * 2)
        expect(full[0].grow).toBe(1)
        expect(restoreAt(25, 0, camp, full)).toBe(1)
    })

    it('ignores anyone without a home, and never holds more patches than the shaders do', () =>
    {
        expect(patchesFor([{ letter: 'zz', at: 0 }], homes, camp, 99)).toEqual([])
        const many = Array.from({ length: 30 }, (_, i) => ({ letter: 'a', at: i }))
        expect(patchesFor(many, homes, camp, 99)).toHaveLength(RESTORE.slots)
    })
})
