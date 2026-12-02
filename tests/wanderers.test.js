// Other characters wandering the valley: placed by the seed, keep near home and out of lakes,
// and turn to wave when the player comes close.
import { describe, it, expect } from 'vitest'
import { CELL, HOME_RANGE, GREET_DISTANCE, GREET_TIME, GREET_COOLDOWN, CHARACTERS, wanderersInCell, wanderersAround, createWanderer, stepWanderer } from '../sources/Game/State/wanderersLogic.js'
import { MIN_ELEVATION } from '../sources/Game/State/wildlifeLogic.js'

const land = () => 5
const far = { x: 1e6, z: 1e6 }
const run = (person, seconds, player = far, elevation = land, dt = 1 / 30) =>
{
    for(let t = 0; t < seconds; t += dt)
        stepWanderer(person, dt, player, elevation)
    return person
}
const someone = () => createWanderer({ id: 't', character: 'c', homeX: 0, homeZ: 0, height: 1.8, rngSeed: 11 })

describe('who is out walking', () =>
{
    it('the seed decides everyone: same seed, same people', () =>
    {
        expect(wanderersAround('p', 0, 0)).toEqual(wanderersAround('p', 0, 0))
        expect(JSON.stringify(wanderersAround('p', 0, 0))).not.toBe(JSON.stringify(wanderersAround('hello', 0, 0)))
    })

    it('there are people around the start, in groups of one to three, using every character', () =>
    {
        expect(wanderersAround('p', 10, 1).length).toBeGreaterThan(0)
        const characters = new Set()
        for(let cx = -30; cx < 30; cx++)
            for(let cz = -30; cz < 30; cz++)
            {
                const group = wanderersInCell('p', cx, cz)
                expect(group.length).toBeLessThanOrEqual(3)
                for(const person of group)
                {
                    characters.add(person.character)
                    expect(person.height).toBeGreaterThanOrEqual(1.65)
                    expect(person.height).toBeLessThanOrEqual(1.95)
                    expect(Math.abs(person.homeX / CELL - (cx + 0.5))).toBeLessThan(0.55)
                }
            }
        expect(characters.size).toBe(CHARACTERS.length)
    })
})

describe('how they behave', () =>
{
    it('strolls between spots but stays near home', () =>
    {
        const person = someone()
        let walked = false
        for(let t = 0; t < 600; t++)
        {
            run(person, 1)
            walked ||= person.moving
            expect(Math.hypot(person.x, person.z)).toBeLessThan(HOME_RANGE + 1)
        }
        expect(walked).toBe(true)
    })

    it('turns to face the player and waves, then carries on', () =>
    {
        const person = someone()
        const player = { x: 0, z: GREET_DISTANCE - 2 } // just north of them
        stepWanderer(person, 1 / 30, player, land)
        expect(person.mode).toBe('greet')
        run(person, 1, player)
        expect(person.moving).toBe(false)
        expect(Math.cos(person.heading)).toBeGreaterThan(0.95) // facing north, toward the player
        run(person, GREET_TIME, far)
        expect(person.mode).not.toBe('greet')
    })

    it('waves once, not over and over, while the player stands beside them', () =>
    {
        const person = someone()
        const player = { x: 2, z: 0 }
        let waves = 0
        let was = false
        for(let t = 0; t < GREET_COOLDOWN - 1; t += 1 / 30)
        {
            stepWanderer(person, 1 / 30, player, land)
            if(person.mode === 'greet' && !was)
                waves++
            was = person.mode === 'greet'
        }
        expect(waves).toBe(1)
    })

    it('never walks into a lake', () =>
    {
        const lakeToTheEast = (x) => (x > 10 ? -3 : 5)
        const person = someone()
        for(let t = 0; t < 600; t++)
        {
            run(person, 1, far, lakeToTheEast)
            expect(lakeToTheEast(person.x)).toBeGreaterThan(MIN_ELEVATION)
        }
    })
})

describe('heading to camp after a favour', () =>
{
    it('walks straight to its spot, even over water, then stays there facing the fire', async () =>
    {
        const { createWanderer, stepWanderer, sendTo } = await import('../sources/Game/State/wanderersLogic.js')
        const person = createWanderer({ id: 'res:i', character: 'i', homeX: 0, homeZ: 0, height: 1.8, rngSeed: 7 })
        sendTo(person, { x: 30, z: 0, face: Math.PI })
        const lake = () => -3
        for(let t = 0; t < 40; t += 0.1)
            stepWanderer(person, 0.1, { x: 500, z: 500 }, lake)
        expect(person.x).toBeCloseTo(30, 5)
        expect(person.settled).toBe(true)
        for(let t = 0; t < 120; t += 0.1)
            stepWanderer(person, 0.1, { x: 500, z: 500 }, () => 2)
        expect(person.x).toBeCloseTo(30, 5) // never wanders off again
        expect(Math.cos(person.heading - Math.PI)).toBeCloseTo(1, 3)
    })
})
