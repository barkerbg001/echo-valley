// Friends and animals walking round trees: sliding along the trunk instead of stopping dead.
import { describe, it, expect } from 'vitest'
import { slideAround, resolve } from '../sources/Game/State/collisionLogic.js'

const tree = { x: 0, z: 0, radius: 0.6, height: 9 }

describe('sliding round trees', () =>
{
    it('leaves a clear step alone', () =>
    {
        expect(slideAround(-5, 3, -4.5, 3, 0.35, [tree])).toEqual({ x: -4.5, z: 3, hit: null })
    })

    it('never ends up inside the trunk', () =>
    {
        const r = slideAround(-1.2, 0, -0.8, 0, 0.35, [tree])
        expect(Math.hypot(r.x, r.z)).toBeGreaterThanOrEqual(0.95 - 1e-9)
        expect(r.hit).toBe(tree)
    })

    it('gets past a trunk in the way, where plain pushing out would stall', () =>
    {
        // walking straight at the middle of the trunk, a step at a time
        let pushed = { x: -3, z: 0 }
        let slid = { x: -3, z: 0 }
        for(let i = 0; i < 120; i++)
        {
            pushed = resolve(pushed.x + 0.05, pushed.z, 0.35, [tree])
            slid = slideAround(slid.x, slid.z, slid.x + 0.05, slid.z, 0.35, [tree])
        }
        expect(pushed.x).toBeLessThan(0) // stuck on the near side
        expect(slid.x).toBeGreaterThan(1) // round and out the other side
    })

    it('slides the way that keeps closest to where it was heading', () =>
    {
        const above = slideAround(-0.96, 0.3, -0.9, 0.3, 0.35, [tree])
        expect(above.z).toBeGreaterThan(0.3)
        const below = slideAround(-0.96, -0.3, -0.9, -0.3, 0.35, [tree])
        expect(below.z).toBeLessThan(-0.3)
    })
})
