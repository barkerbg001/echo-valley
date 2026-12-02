// Saving and continuing: favour progress and the player's place survive a reload, checked on the way in.
import { describe, it, expect } from 'vitest'
import { LETTERS, residentsFor, planFavour, startProgress, stepProgress } from '../sources/Game/State/favoursLogic.js'
import { campFor, terrainSampler } from '../sources/Game/State/campLogic.js'
import {
    key, packProgress, unpackProgress, packPlace, unpackPlace, hasProgress, startingSeed,
} from '../sources/Game/State/saveLogic.js'

const SEED = 'p'
const elevation = terrainSampler(SEED)
const camp = campFor(SEED, elevation)
const residents = residentsFor(SEED, camp, elevation)
const plans = Object.fromEntries(LETTERS.map((letter) => [letter, planFavour(SEED, residents[letter], camp, elevation)]))
const byType = (type) => Object.values(plans).find((plan) => plan.task.type === type)
// through JSON, as localStorage does it
const reload = (progress, plan, now = 0) => unpackProgress(JSON.parse(JSON.stringify(packProgress(progress))), plan, now)

describe('favour progress across a reload', () =>
{
    it('counts carry over: echoes, power-ups', () =>
    {
        for(const type of ['echo', 'power'])
        {
            const plan = byType(type)
            if(!plan)
                continue
            const progress = startProgress(plan, 0)
            progress.count = Math.max(0, progress.need - 1)
            expect(reload(progress, plan).count).toBe(progress.count)
        }
    })

    it('who was greeted or bumped carries over, so they do not count twice', () =>
    {
        const plan = byType('greet')
        const progress = startProgress(plan, 0)
        stepProgress(progress, plan, { type: 'greet', who: plan.letter === 'a' ? 'b' : 'a' })
        const back = reload(progress, plan)
        expect(back.count).toBe(1)
        stepProgress(back, plan, { type: 'greet', who: plan.letter === 'a' ? 'b' : 'a' })
        expect(back.count).toBe(1)

        const bump = byType('bump')
        const bumping = startProgress(bump, 0)
        stepProgress(bumping, bump, { type: 'bump', who: 'deer:3', species: 'deer' })
        stepProgress(bumping, bump, { type: 'bump', who: { not: 'an id' }, species: 'deer' })
        const bumpBack = reload(bumping, bump)
        expect(bumpBack.bumped).toContain('deer:3')
        expect(bumpBack.bumped.every((who) => typeof who === 'string')).toBe(true)
        expect(bumpBack.count).toBe(bumpBack.bumped.length)
    })

    it('patrol spots visited stay visited', () =>
    {
        const plan = byType('patrol')
        const progress = startProgress(plan, 0)
        stepProgress(progress, plan, { type: 'tick', now: 1, dt: 0.1, x: plan.targets[0].x, z: plan.targets[0].z })
        const back = reload(progress, plan)
        expect(back.visited[0]).toBe(true)
        expect(back.count).toBe(1)
        expect(back.done).toBe(false)
    })

    it('time in the water adds up; time in the air does not', () =>
    {
        const wade = byType('wade')
        if(wade)
        {
            const progress = startProgress(wade, 0)
            progress.seconds = 2
            expect(reload(progress, wade).seconds).toBe(2)
        }
        const air = byType('airtime')
        const flying = startProgress(air, 0)
        flying.seconds = 0.8
        flying.best = 0.8
        const back = reload(flying, air)
        expect(back.seconds).toBe(0)
        expect(back.best).toBe(0.8)
    })

    it('a race starts over with a full clock; a failed favour stays failed', () =>
    {
        const race = byType('race')
        const progress = startProgress(race, 0)
        const back = reload(progress, race, 500)
        expect(back.deadline).toBe(500 + race.task.time)
        expect(back.failed).toBe(false)

        progress.failed = true
        expect(reload(progress, race, 500).failed).toBe(true)
    })

    it('loading never finishes a favour, and nonsense starts it fresh', () =>
    {
        for(const plan of Object.values(plans))
        {
            const back = unpackProgress({ count: 999, seconds: 999, visited: plan.targets.map(() => true), greeted: 'x', bumped: [1, 2, 3, 4, 5, 6, 7] }, plan, 0)
            expect(back.done, plan.letter).toBe(false)
            if(['echo', 'greet', 'bump', 'power', 'patrol'].includes(plan.task.type))
                expect(back.count, plan.letter).toBeLessThan(plan.task.type === 'patrol' ? plan.targets.length : Math.max(1, back.need))
            // one more step that is not the last thing to do does not finish it either
            stepProgress(back, plan, { type: 'tick', now: 0, dt: 0.1, x: 1e5, z: 1e5, airborne: false, inWater: false, calmNear: {} })
            expect(back.done, plan.letter).toBe(false)
        }
        for(const junk of [null, 'x', 42, [], { count: -3, seconds: NaN }])
            expect(unpackProgress(junk, byType('echo'), 0)).toEqual(startProgress(byType('echo'), 0))
    })
})

describe('where the player stands', () =>
{
    const player = (x, z, rotation = 1.2, theta = 1.5) => ({ position: { current: [x, 3, z] }, rotation, camera: { thirdPerson: { theta } } })

    it('comes back where it was, at the height of the ground there', () =>
    {
        const place = unpackPlace(JSON.parse(JSON.stringify(packPlace(player(camp.x + 30, camp.z - 12)))), elevation)
        expect(place.x).toBeCloseTo(camp.x + 30, 1)
        expect(place.z).toBeCloseTo(camp.z - 12, 1)
        expect(place.y).toBeCloseTo(elevation(place.x, place.z), 5)
        expect(place.rotation).toBeCloseTo(1.2, 2)
        expect(place.theta).toBeCloseTo(1.5, 2)
    })

    it('is ignored when it is nonsense or in deep water, so the game starts at camp', () =>
    {
        expect(unpackPlace(null, elevation)).toBe(null)
        expect(unpackPlace({ x: 'a', z: 0, rotation: 0 }, elevation)).toBe(null)
        expect(unpackPlace({ x: 1e9, z: 0, rotation: 0 }, elevation)).toBe(null)
        expect(unpackPlace({ x: 0, z: 0, rotation: 0 }, () => -3)).toBe(null)
        expect(unpackPlace({ x: 0, z: 0, rotation: 0 }, () => -0.1)).not.toBe(null) // paddling is fine
    })
})

describe('continuing', () =>
{
    const store = (entries) => (k) => entries[k] ?? null

    it('knows when a valley has something to continue', () =>
    {
        expect(hasProgress(store({}), 'p')).toBe(false)
        expect(hasProgress(store({ [key('echoes', 'p')]: '[]' }), 'p')).toBe(false)
        expect(hasProgress(store({ [key('echoes', 'p')]: '["a"]' }), 'p')).toBe(true)
        expect(hasProgress(store({ [key('echoes', 'q')]: '["a"]' }), 'p')).toBe(false)
        expect(hasProgress(store({ [key('favours', 'p')]: '{"atCamp":["b"],"active":{}}' }), 'p')).toBe(true)
        expect(hasProgress(store({ [key('favours', 'p')]: '{"atCamp":[],"active":{"c":{}}}' }), 'p')).toBe(true)
        expect(hasProgress(store({ [key('upgrades', 'p')]: '{"levels":{},"spent":8}' }), 'p')).toBe(true)
        expect(hasProgress(store({ [key('festival', 'p')]: 'done' }), 'p')).toBe(true)
        expect(hasProgress(store({ [key('place', 'p')]: '{"x":1,"z":2,"rotation":0}' }), 'p')).toBe(true)
        expect(hasProgress(store({ [key('favours', 'p')]: 'not json' }), 'p')).toBe(false)
    })

    it('opens the valley in the address, else the last one played, else the default', () =>
    {
        expect(startingSeed('hello', 'moss', 'p')).toBe('hello')
        expect(startingSeed(null, 'moss', 'p')).toBe('moss')
        expect(startingSeed('  ', '  ', 'p')).toBe('p')
        expect(startingSeed(null, null, 'p')).toBe('p')
        expect(startingSeed('x'.repeat(60), null, 'p')).toHaveLength(40)
    })
})
