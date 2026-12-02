// Jumping and double jumping.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { JUMP, createJump, pressJump, stepJump, flipAngle } from '../sources/Game/State/jumpLogic.js'
import { DOUBLE_TAP, createRun, pressForward, releaseForward } from '../sources/Game/State/runLogic.js'

const DT = 1 / 60

/** Simulate from height 0 over flat ground at 0; `presses` are times (s) the jump key goes down. */
function simulate(presses, seconds = 3)
{
    const jump = createJump()
    let y = 0
    let peak = 0
    let landedAt = null
    const flips = []
    const queue = [...presses]
    for(let t = 0; t < seconds; t += DT)
    {
        while(queue.length && queue[0] <= t)
        {
            queue.shift()
            pressJump(jump)
        }
        const wasAirborne = jump.airborne
        y = stepJump(jump, y, 0, DT)
        peak = Math.max(peak, y)
        flips.push(flipAngle(jump))
        if(wasAirborne && !jump.airborne && landedAt === null)
            landedAt = t
    }
    return { jump, y, peak, landedAt, flips }
}

describe('jump', () =>
{
    it('a single jump rises about 1.3 m and lands back on the ground', () =>
    {
        const { peak, y, jump, landedAt } = simulate([0])
        expect(peak).toBeGreaterThan(1.1)
        expect(peak).toBeLessThan(1.5)
        expect(y).toBe(0)
        expect(jump.airborne).toBe(false)
        expect(landedAt).toBeGreaterThan(0.7)
        expect(landedAt).toBeLessThan(1)
    })

    it('a second press in mid-air jumps again, higher than a single jump', () =>
    {
        const single = simulate([0]).peak
        const double = simulate([0, 0.3])
        expect(double.peak).toBeGreaterThan(single + 0.8)
        expect(double.y).toBe(0)
    })

    it('there is no third jump', () =>
    {
        expect(simulate([0, 0.3, 0.5]).peak).toBeCloseTo(simulate([0, 0.3]).peak, 5)
        const jump = createJump()
        expect(pressJump(jump)).toBe(true)
        expect(pressJump(jump)).toBe(true)
        expect(pressJump(jump)).toBe(false)
        expect(jump.jumps).toBe(JUMP.max)
    })

    it('landing gives both jumps back', () =>
    {
        const { jump } = simulate([0, 0.3])
        expect(jump.jumps).toBe(0)
        expect(pressJump(jump)).toBe(true)
        expect(pressJump(jump)).toBe(true)
    })

    it('the double jump turns one full forward flip; a single jump does not flip', () =>
    {
        expect(Math.max(...simulate([0]).flips)).toBe(0)
        const { flips } = simulate([0, 0.3])
        expect(Math.max(...flips)).toBeCloseTo(Math.PI * 2, 1)
        expect(flips.at(-1)).toBe(0) // upright again after landing
    })

    it('lands on raised ground and treats unloaded ground as sea level', () =>
    {
        const jump = createJump()
        pressJump(jump)
        let y = 10
        for(let t = 0; t < 3; t += DT)
            y = stepJump(jump, y, 10, DT)
        expect(y).toBe(10)

        const unloaded = createJump()
        pressJump(unloaded)
        let h = 0
        for(let t = 0; t < 3; t += DT)
            h = stepJump(unloaded, h, false, DT)
        expect(h).toBe(0)
    })
})

describe('controls', () =>
{
    const root = path.resolve(__dirname, '..')
    const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

    it('forward and Shift both lead to running; R no longer runs (it throws a mushroom now)', () =>
    {
        const controls = read('sources/Game/State/Controls.js')
        expect(controls).toMatch(/codes: \[ 'KeyR' \],\s*name: 'throw'/)
        expect(controls).not.toMatch(/'KeyR'[^\]]*\],\s*name: 'boost'/)
        const player = read('sources/Game/State/Player.js')
        expect(player).toMatch(/this\.run\.running \|\| !!this\.controls\.keys\.down\.boost/)
        expect(player).toMatch(/on\('forwardDown'/)
        expect(player).toMatch(/on\('forwardUp'/)
    })

    it('a held key is one press, so holding Space cannot use up the double jump', () =>
    {
        expect(read('sources/Game/State/Controls.js')).toMatch(/if\(event\.repeat\)\s*return/)
    })
})

describe('double-tap forward to run', () =>
{
    it('one tap walks; a second tap soon after runs', () =>
    {
        const run = createRun()
        expect(pressForward(run, 10)).toBe(false)
        expect(run.running).toBe(false)
        releaseForward(run)
        expect(pressForward(run, 10 + DOUBLE_TAP * 0.6)).toBe(true)
        expect(run.running).toBe(true)
    })

    it('two taps too far apart do not run', () =>
    {
        const run = createRun()
        pressForward(run, 10)
        releaseForward(run)
        expect(pressForward(run, 10 + DOUBLE_TAP + 0.05)).toBe(false)
        expect(run.running).toBe(false)
    })

    it('letting go of forward stops the run; the next single tap walks', () =>
    {
        const run = createRun()
        pressForward(run, 1)
        pressForward(run, 1.1)
        expect(run.running).toBe(true)
        releaseForward(run)
        expect(run.running).toBe(false)
        expect(pressForward(run, 1.2)).toBe(false) // the double tap was used up, this is a fresh first tap
        expect(run.running).toBe(false)
    })
})
