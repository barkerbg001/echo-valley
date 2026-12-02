// The camera's feel: smooth turns, a glide after a flick, soft limits and a soft follow.
import { describe, it, expect } from 'vitest'
import { ORBIT, damp, createOrbit, stepOrbit, follow } from '../sources/Game/State/cameraLogic.js'

const run = (orbit, seconds, input = {}, fps = 60) =>
{
    for(let t = 0; t < seconds; t += 1 / fps)
        stepOrbit(orbit, input, 1 / fps)
    return orbit
}

describe('turning the camera', () =>
{
    it('smoothing settles the same way at any frame rate', () =>
    {
        let a = 0
        for(let i = 0; i < 30; i++) a = damp(a, 1, 10, 1 / 30)
        let b = 0
        for(let i = 0; i < 144; i++) b = damp(b, 1, 10, 1 / 144)
        expect(a).toBeCloseTo(b, 6)
    })

    it('a drag turns it smoothly: not all at once, but all the way soon after', () =>
    {
        const orbit = createOrbit(0)
        stepOrbit(orbit, { drag: { x: -100, y: 0, held: true } }, 1 / 60)
        const turn = 100 * ORBIT.sensitivity
        expect(orbit.theta).toBeGreaterThan(0)
        expect(orbit.theta).toBeLessThan(turn * 0.5)
        run(orbit, 0.6, { drag: { x: 0, y: 0, held: true } })
        expect(orbit.theta).toBeCloseTo(turn, 2)
    })

    it('a flick glides on a little after letting go, then stops', () =>
    {
        const orbit = createOrbit(0)
        run(orbit, 0.2, { drag: { x: -10, y: 0, held: true } }) // dragging steadily
        const atRelease = orbit.targetTheta
        run(orbit, 0.5) // let go
        const glided = orbit.targetTheta - atRelease
        expect(glided).toBeGreaterThan(0.05)
        run(orbit, 3)
        const settled = orbit.targetTheta
        run(orbit, 1)
        expect(orbit.targetTheta - settled).toBeLessThan(1e-3)
    })

    it('holding still after a drag does not glide', () =>
    {
        const orbit = createOrbit(0)
        run(orbit, 0.2, { drag: { x: -10, y: 0, held: true } })
        run(orbit, 0.5, { drag: { x: 0, y: 0, held: true } }) // stopped, still holding
        const at = orbit.targetTheta
        run(orbit, 1)
        expect(orbit.targetTheta - at).toBeLessThan(0.01)
    })

    it('the tilt eases into its limits and never passes them', () =>
    {
        const orbit = createOrbit(0)
        run(orbit, 1, { drag: { x: 0, y: 5000, held: true } })
        expect(orbit.phi).toBeGreaterThanOrEqual(ORBIT.phiMin - 1e-9)
        run(orbit, 1, { drag: { x: 0, y: -5000, held: true } })
        expect(orbit.phi).toBeLessThanOrEqual(ORBIT.phiMax + 1e-9)
    })

    it('invert flips up and down, and sensitivity scales the turn', () =>
    {
        const a = run(createOrbit(0, 1.2), 1, { drag: { x: 0, y: 2, held: true } })
        const b = run(createOrbit(0, 1.2), 1, { drag: { x: 0, y: 2, held: true }, invert: true })
        expect(Math.sign(a.phi - 1.2)).toBe(-Math.sign(b.phi - 1.2))
        const slow = run(createOrbit(0), 0.1, { drag: { x: -10, y: 0, held: true }, sensitivity: 0.5 })
        const fast = run(createOrbit(0), 0.1, { drag: { x: -10, y: 0, held: true }, sensitivity: 1 })
        expect(fast.targetTheta).toBeCloseTo(slow.targetTheta * 2, 5)
    })

    it('zoom stays between its limits', () =>
    {
        const orbit = run(createOrbit(0), 2, { zoom: 0.5 })
        expect(orbit.distance).toBeCloseTo(ORBIT.distanceMin, 2)
        run(orbit, 2, { zoom: 3 })
        expect(orbit.distance).toBeCloseTo(ORBIT.distanceMax, 2)
    })
})

describe('following the player', () =>
{
    it('trails a jump softly, but never by much', () =>
    {
        const focus = [0, 0, 0]
        follow(focus, [0, 1, 0], 1 / 60)
        expect(focus[1]).toBeGreaterThan(0)
        expect(focus[1]).toBeLessThan(0.2)
        follow(focus, [0, 50, 0], 1 / 60)
        expect(focus[1]).toBeGreaterThanOrEqual(50 - ORBIT.maxLag)
    })

    it('keeps up along the ground, and jumps straight to a far-off place', () =>
    {
        const focus = [0, 0, 0]
        for(let i = 0; i < 60; i++)
            follow(focus, [9 * (i + 1) / 60, 0, 0], 1 / 60) // running at 9 m/s for a second
        expect(9 - focus[0]).toBeLessThan(0.8)
        follow(focus, [500, 3, 500], 1 / 60)
        expect(focus).toEqual([500, 3, 500])
    })
})
