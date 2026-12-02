// The player cannot walk through people or animals, but can jump over the small ones.
import { describe, it, expect } from 'vitest'
import { PLAYER_RADIUS, BODIES, resolve, overlaps } from '../sources/Game/State/collisionLogic.js'
import { createWanderer, stepWanderer } from '../sources/Game/State/wanderersLogic.js'

const person = (x, z) => ({ x, z, radius: BODIES.person.radius, height: BODIES.person.height })
const rabbit = (x, z) => ({ x, z, radius: BODIES.rabbit.radius, height: BODIES.rabbit.height })
const deer = (x, z) => ({ x, z, radius: BODIES.deer.radius, height: BODIES.deer.height })
const gap = (a, o) => Math.hypot(a.x - o.x, a.z - o.z) - PLAYER_RADIUS - o.radius

describe('bodies', () =>
{
    it('walking into a person stops at their edge', () =>
    {
        const wanderer = person(0, 0)
        const out = resolve(0, 0.3, PLAYER_RADIUS, [wanderer])
        expect(gap(out, wanderer)).toBeCloseTo(0, 5)
        expect(out.hit).toBe(wanderer)
    })

    it('far enough away, nothing happens', () =>
    {
        const out = resolve(5, 5, PLAYER_RADIUS, [person(0, 0)])
        expect(out).toEqual({ x: 5, z: 5, hit: null })
    })

    it('walking straight at someone never gets through them', () =>
    {
        const wanderer = person(0, 0)
        let x = 0
        let z = -3
        for(let step = 0; step < 200; step++)
        {
            z += 0.05 // walking north, straight into them
            ;({ x, z } = resolve(x, z, PLAYER_RADIUS, [wanderer]))
            expect(gap({ x, z }, wanderer)).toBeGreaterThan(-1e-6)
        }
        expect(z).toBeLessThan(0) // still on the near side
    })

    it('walking at someone slightly off-centre slides around them', () =>
    {
        const wanderer = person(0, 0)
        let x = 0.2
        let z = -3
        for(let step = 0; step < 200; step++)
        {
            z += 0.05
            ;({ x, z } = resolve(x, z, PLAYER_RADIUS, [wanderer]))
        }
        expect(z).toBeGreaterThan(2) // got past them
    })

    it('squeezed between two people, it ends up touching neither too closely', () =>
    {
        const a = person(-0.5, 0)
        const b = person(0.5, 0)
        const out = resolve(0, 0.1, PLAYER_RADIUS, [a, b])
        expect(gap(out, a)).toBeGreaterThan(-0.05)
        expect(gap(out, b)).toBeGreaterThan(-0.05)
    })

    it('a jump clears a rabbit but not a deer', () =>
    {
        expect(resolve(0, 0, PLAYER_RADIUS, [rabbit(0, 0.2)], 0.5).hit).toBe(null)
        expect(resolve(0, 0, PLAYER_RADIUS, [rabbit(0, 0.2)], 0).hit).not.toBe(null)
        expect(resolve(0, 0, PLAYER_RADIUS, [deer(0, 0.2)], 1.2).hit).not.toBe(null)
        expect(resolve(0, 0, PLAYER_RADIUS, [deer(0, 0.2)], 1.6).hit).toBe(null)
    })

    it('overlap checks', () =>
    {
        expect(overlaps(0, 0, 0.35, 0.6, 0, 0.35)).toBe(true)
        expect(overlaps(0, 0, 0.35, 0.8, 0, 0.35)).toBe(false)
    })
})

describe('wanderers do not walk through the player', () =>
{
    it('a wanderer walking at the player stops in front of them', () =>
    {
        const someone = createWanderer({ id: 'w', character: 'b', homeX: 0, homeZ: 0, height: 1.8, rngSeed: 5 })
        const player = { x: 0, z: 2, greetRange: 0 } // greetRange 0: no wave, just walking
        someone.mode = 'walk'
        someone.targetX = 0
        someone.targetZ = 10
        someone.heading = 0
        for(let t = 0; t < 10; t += 1 / 30)
        {
            stepWanderer(someone, 1 / 30, player, () => 5)
            someone.mode = 'walk' // keep them trying to walk on
            expect(Math.hypot(someone.x - player.x, someone.z - player.z)).toBeGreaterThan(BODIES.person.radius + PLAYER_RADIUS)
        }
        expect(someone.z).toBeLessThan(player.z)
    })
})
