// Throwing mushrooms: what can be thrown, which way it goes, how far, the one bounce and landing.
import { describe, it, expect } from 'vitest'
import { THROW, canThrow, launch, stepFlight, flatReach } from '../sources/Game/State/throwLogic.js'

const fly = (flight, groundAt = () => 0) =>
{
    const seen = []
    for(let i = 0; i < 1000; i++)
    {
        const result = stepFlight(flight, 1 / 60, groundAt)
        seen.push(result)
        if(result === 'landed')
            break
    }
    return seen
}

describe('throwing', () =>
{
    it('lets go a moment after the swing starts, as the arm comes forward', () =>
    {
        expect(THROW.windup).toBeGreaterThan(0.1)
        expect(THROW.windup).toBeLessThan(0.3) // still feels instant
        expect(THROW.swing).toBe('attack-melee-right')
    })

    it('throws mushrooms, not stones or logs', () =>
    {
        expect(canThrow('mushroom')).toBe(true)
        expect(canThrow('stone')).toBe(false)
        expect(canThrow('log')).toBe(false)
        expect(canThrow(undefined)).toBe(false)
    })

    it('goes the way the player faces, from over their head', () =>
    {
        // rotation 0 faces -z (forward is -sin, -cos)
        const ahead = launch(10, 5, 20, 0)
        expect(ahead.vz).toBeLessThan(0)
        expect(Math.abs(ahead.vx)).toBeLessThan(1e-9)
        expect(ahead.y).toBeCloseTo(5 + THROW.from, 5)
        const side = launch(0, 0, 0, Math.PI / 2)
        expect(side.vx).toBeLessThan(0)
        fly(ahead, () => 5)
        expect(ahead.z).toBeLessThan(20 - 5)
    })

    it('lands a fair way off on flat ground, further when running', () =>
    {
        const reach = flatReach()
        expect(reach).toBeGreaterThan(7)
        expect(reach).toBeLessThan(14)
        const standing = launch(0, 0, 0, 0)
        const running = launch(0, 0, 0, 0, 6)
        fly(standing)
        fly(running)
        expect(Math.abs(running.z)).toBeGreaterThan(Math.abs(standing.z))
    })

    it('bounces once, then settles on the ground', () =>
    {
        const flight = launch(0, 0, 0, 0)
        const seen = fly(flight)
        expect(seen.filter((r) => r === 'bounced')).toHaveLength(1)
        expect(seen.at(-1)).toBe('landed')
        expect(flight.y).toBe(0)
    })

    it('lands on a slope at the slope, not through it', () =>
    {
        const hill = (x, z) => -z * 0.5 // rising ahead of the player
        const flight = launch(0, 0, 0, 0)
        fly(flight, hill)
        expect(flight.y).toBeCloseTo(hill(flight.x, flight.z), 5)
        expect(Math.abs(flight.z)).toBeLessThan(flatReach())
    })

    it('settles even over ground that is not there yet', () =>
    {
        const flight = launch(0, 0, 0, 0)
        const seen = fly(flight, () => undefined)
        expect(seen.at(-1)).toBe('landed')
        expect(flight.age).toBeGreaterThan(THROW.maxTime)
    })
})
