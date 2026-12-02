// Echoes to collect and power-ups to grab.
import { describe, it, expect } from 'vitest'
import {
    ECHO_CELL, ECHO_LOW, ECHO_HIGH, POWER_UPS, POWER_KINDS,
    echoesInCell, echoesAround, powerUpInCell, powerUpsAround, powerEffects, canReach,
} from '../sources/Game/State/collectiblesLogic.js'
import { JUMP, createJump, pressJump, stepJump } from '../sources/Game/State/jumpLogic.js'
import { jumpSettings } from '../sources/Game/characterProfiles.js'

/** The highest the player's feet get with these jump presses (seconds), over flat ground. */
function peak(settings, presses)
{
    const jump = createJump()
    let y = 0
    let top = 0
    const queue = [...presses]
    for(let t = 0; t < 6; t += 1 / 120)
    {
        while(queue.length && queue[0] <= t)
        {
            queue.shift()
            pressJump(jump, settings)
        }
        y = stepJump(jump, y, 0, 1 / 120, settings)
        top = Math.max(top, y)
    }
    return top
}
const reachesSky = (settings, presses) => canReach(0, peak(settings, presses), 0, 0, ECHO_HIGH, 0)

describe('where echoes are', () =>
{
    it('the seed decides every echo: same seed, same echoes', () =>
    {
        expect(echoesAround('p', 0, 0, 200)).toEqual(echoesAround('p', 0, 0, 200))
        expect(JSON.stringify(echoesAround('p', 0, 0, 200))).not.toBe(JSON.stringify(echoesAround('hello', 0, 0, 200)))
    })

    it('there are plenty of echoes around the start, some of them in the sky', () =>
    {
        const near = echoesAround('p', 10, 1, 200)
        expect(near.length).toBeGreaterThan(30)
        expect(near.some((e) => e.high)).toBe(true)
        expect(near.filter((e) => e.high).length).toBeLessThan(near.length / 3)
    })

    it('every echo has its own id, and stays near its cell', () =>
    {
        const all = []
        for(let cx = -20; cx < 20; cx++)
            for(let cz = -20; cz < 20; cz++)
                for(const echo of echoesInCell('p', cx, cz))
                {
                    all.push(echo.id)
                    expect(echo.x / ECHO_CELL).toBeGreaterThan(cx - 0.4)
                    expect(echo.x / ECHO_CELL).toBeLessThan(cx + 1.4)
                    expect([ECHO_LOW, ECHO_HIGH]).toContain(echo.lift)
                }
        expect(new Set(all).size).toBe(all.length)
    })
})

describe('reaching echoes', () =>
{
    it('a ground echo is picked up just by walking through it', () =>
    {
        expect(canReach(0, 0, 0, 0.5, ECHO_LOW, 0)).toBe(true)
        expect(canReach(0, 0, 0, 2, ECHO_LOW, 0)).toBe(false)
    })

    it('a sky echo is out of reach of a single jump, but a double jump gets it', () =>
    {
        const kofi = jumpSettings('b', JUMP)
        expect(reachesSky(kofi, [0])).toBe(false)
        expect(reachesSky(kofi, [0, 0.3])).toBe(true)
    })

    it('every character who can double jump can reach a sky echo', () =>
    {
        for(const letter of 'abcdefhijklmnopqr')
            expect(reachesSky(jumpSettings(letter, JUMP), [0, 0.3, 0.6]), letter).toBe(true)
    })

    it('the robot with no double jump needs a power-up for sky echoes', () =>
    {
        const robot = jumpSettings('g', JUMP)
        expect(reachesSky(robot, [0, 0.3])).toBe(false)
        const spring = powerEffects({ spring: 99 }, 0)
        expect(reachesSky({ ...robot, max: robot.max + spring.extraJumps }, [0, 0.3])).toBe(true)
        const feather = powerEffects({ feather: 99 }, 0)
        expect(reachesSky({ ...robot, gravity: robot.gravity * feather.gravity }, [0])).toBe(true)
    })
})

describe('power-ups', () =>
{
    it('the seed places them, rarer than echoes, and every kind turns up', () =>
    {
        expect(powerUpsAround('p', 0, 0, 400)).toEqual(powerUpsAround('p', 0, 0, 400))
        expect(powerUpsAround('p', 0, 0, 400).length).toBeLessThan(echoesAround('p', 0, 0, 400).length / 5)
        const kinds = new Set()
        for(let cx = -15; cx < 15; cx++)
            for(let cz = -15; cz < 15; cz++)
            {
                const power = powerUpInCell('p', cx, cz)
                if(power)
                    kinds.add(power.kind)
            }
        expect([...kinds].sort()).toEqual([...POWER_KINDS].sort())
    })

    it('nothing active: no effect at all', () =>
    {
        expect(powerEffects({}, 10)).toEqual({ speed: 1, gravity: 1, extraJumps: 0, animalCalm: 1, magnet: 0 })
    })

    it('each power-up does what it says, and only until it wears off', () =>
    {
        expect(powerEffects({ boots: 30 }, 10).speed).toBeGreaterThan(1.5)
        expect(powerEffects({ boots: 30 }, 31).speed).toBe(1)
        expect(powerEffects({ feather: 30 }, 10).gravity).toBeLessThan(1)
        expect(powerEffects({ spring: 30 }, 10).extraJumps).toBe(1)
        expect(powerEffects({ leaf: 30 }, 10).animalCalm).toBeLessThan(0.5)
        expect(powerEffects({ magnet: 30 }, 10).magnet).toBeGreaterThan(5)
    })

    it('two at once combine', () =>
    {
        const both = powerEffects({ boots: 30, spring: 30 }, 10)
        expect(both.speed).toBeGreaterThan(1.5)
        expect(both.extraJumps).toBe(1)
    })

    it('every power-up has a label, a hint and a colour', () =>
    {
        for(const power of Object.values(POWER_UPS))
        {
            expect(power.label.length).toBeGreaterThan(2)
            expect(power.hint.length).toBeGreaterThan(5)
            expect(power.colour).toMatch(/^#[0-9a-f]{6}$/i)
        }
    })
})
