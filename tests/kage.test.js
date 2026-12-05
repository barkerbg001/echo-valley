// Kage and Sensei Moo's rivalry: notes after belts, the challenges, and the boasts.
import { describe, it, expect } from 'vitest'

import { CHALLENGES, RIVALRY, rivalOf, noteFor, createRivalry, noteWaiting, current, allWon, startChallenge, stepChallenge, raceTime, boast, winWords } from '../sources/Game/State/kageLogic.js'
import { PLAN } from '../sources/Game/State/dojoLogic.js'

const world = (player, extra = {}) => ({ player: { x: 0, z: 0, y: 0, running: false, level: 'ground', ...player }, rival: null, points: { falls: { x: 0, z: 0 }, gate: { x: 140, z: 0 } }, stars: [], now: 0, ...extra })

describe('the notes', () =>
{
    it('one for each belt after white, read one at a time', () =>
    {
        expect(CHALLENGES).toHaveLength(PLAN.belts.length - 1)
        const rivalry = createRivalry()
        expect(noteWaiting(rivalry, 0)).toBe(-1) // white belt: nothing yet
        expect(noteWaiting(rivalry, 1)).toBe(0)
        expect(noteWaiting(rivalry, 3)).toBe(0) // still the first, even with three belts
        rivalry.read = 1
        expect(current(rivalry)).toBe(CHALLENGES[0])
        expect(noteWaiting(rivalry, 3)).toBe(-1) // not until the first is won
        rivalry.won = 1
        expect(current(rivalry)).toBe(null)
        expect(noteWaiting(rivalry, 3)).toBe(1)
        expect(noteWaiting(rivalry, 1)).toBe(-1) // the next waits for the next belt
    })

    it('stops when everything is won', () =>
    {
        const rivalry = { read: CHALLENGES.length, won: CHALLENGES.length }
        expect(allWon(rivalry)).toBe(true)
        expect(noteWaiting(rivalry, 99)).toBe(-1)
    })

    it('come from Kage, or from Sensei Moo when you are Kage', () =>
    {
        expect(rivalOf('a')).toBe('kage')
        expect(rivalOf('r')).toBe('moo')
        for(let i = 0; i < CHALLENGES.length; i++)
            for(const rival of ['kage', 'moo'])
            {
                const note = noteFor(i, rival)
                expect(note.text.length).toBeGreaterThan(10)
                expect(note.hint.length).toBeGreaterThan(10)
                expect(note.sign).toMatch(rival === 'moo' ? /Moo/ : /K/)
                expect(winWords(i, rival).length).toBeGreaterThan(5)
            }
    })
})

describe('sneaking up', () =>
{
    const sneak = CHALLENGES[0]

    it('is won by walking up close', () =>
    {
        const progress = startChallenge(sneak)
        const rival = { x: 0, z: 10 }
        expect(stepChallenge(progress, sneak, world({ z: 5 }, { rival }))).toBe(null)
        expect(stepChallenge(progress, sneak, world({ z: 8 }, { rival }))).toBe('won')
    })

    it('running close by gets you heard, until you back off and try again', () =>
    {
        const progress = startChallenge(sneak)
        const rival = { x: 0, z: 0 }
        expect(stepChallenge(progress, sneak, world({ z: 10, running: true }, { rival }))).toBe('heard')
        expect(stepChallenge(progress, sneak, world({ z: 1 }, { rival }))).toBe(null) // heard: no win
        expect(stepChallenge(progress, sneak, world({ z: sneak.hear * 1.5 }, { rival }))).toBe('ready')
        expect(stepChallenge(progress, sneak, world({ z: 1 }, { rival }))).toBe('won')
    })

    it('running far off is fine, and no rival about means nothing happens', () =>
    {
        const progress = startChallenge(sneak)
        expect(stepChallenge(progress, sneak, world({ z: 30, running: true }, { rival: { x: 0, z: 0 } }))).toBe(null)
        expect(stepChallenge(progress, sneak, world({ z: 0 }))).toBe(null)
    })
})

describe('the race', () =>
{
    const race = CHALLENGES[1]

    it('starts at the waterfall and is won at the gate in time', () =>
    {
        const progress = startChallenge(race)
        expect(stepChallenge(progress, race, world({ x: 50 }))).toBe(null) // not started
        expect(stepChallenge(progress, race, world({ x: 1 }, { now: 10 }))).toBe('start')
        expect(progress.deadline).toBe(10 + raceTime({ x: 0, z: 0 }, { x: 140, z: 0 }, race))
        expect(stepChallenge(progress, race, world({ x: 138 }, { now: 20 }))).toBe('won')
    })

    it('is lost when the clock runs out, and starts again at the waterfall', () =>
    {
        const progress = startChallenge(race)
        stepChallenge(progress, race, world({ x: 0 }, { now: 0 }))
        expect(stepChallenge(progress, race, world({ x: 70 }, { now: 999 }))).toBe('late')
        expect(progress.running).toBe(false)
        expect(stepChallenge(progress, race, world({ x: 0 }, { now: 1000 }))).toBe('start')
    })

    it('allows a fair time: faster than walking, slower than running', () =>
    {
        const time = raceTime({ x: 0, z: 0 }, { x: 300, z: 0 }, race)
        expect(time).toBeGreaterThan(300 / 9) // you run 9 m/s
        expect(time).toBeLessThan(300 / 4.5) // and walk 4.5
    })
})

describe('the hidden stars', () =>
{
    const stars = CHALLENGES[2]
    const spots = [{ x: 0, z: 0, y: 0.3 }, { x: 5, z: 0, y: 2 }, { x: 10, z: 0, y: 4 }, { x: 15, z: 0, y: 2 }, { x: 20, z: 0, y: null }]

    it('are picked up one by one, on the right floor', () =>
    {
        const progress = startChallenge(stars)
        // right above the cellar's star, on the floor upstairs: not yet
        expect(stepChallenge(progress, stars, world({ x: 0, y: 2 }, { stars: spots }))).toBe(null)
        expect(stepChallenge(progress, stars, world({ x: 0, y: 0.3 }, { stars: spots }))).toEqual({ star: 0 })
        expect(stepChallenge(progress, stars, world({ x: 0, y: 0.3 }, { stars: spots }))).toBe(null) // only once
        for(const i of [1, 2, 3])
            expect(stepChallenge(progress, stars, world({ x: spots[i].x, y: spots[i].y }, { stars: spots }))).toEqual({ star: i })
        expect(stepChallenge(progress, stars, world({ x: 20, y: 7 }, { stars: spots }))).toBe('won') // on the ground: any height
    })
})

describe('tea', () =>
{
    it('is won down in the cellar', () =>
    {
        const tea = CHALLENGES[5]
        const progress = startChallenge(tea)
        expect(stepChallenge(progress, tea, world({ level: 'house' }))).toBe(null)
        expect(stepChallenge(progress, tea, world({ level: 'cellar' }))).toBe('won')
    })
})

describe('the boasts', () =>
{
    it('go round, and turn into a draw once everything is won', () =>
    {
        const rivalry = createRivalry()
        for(const speaker of ['moo', 'kage', 'mooToKage'])
        {
            expect(boast(speaker, rivalry, 0)).not.toBe(boast(speaker, rivalry, 1))
            expect(boast(speaker, rivalry, 100)).toBeTruthy()
            expect(boast(speaker, { read: 6, won: 6 }, 3)).toMatch(/draw/i)
        }
    })

    it('the clock and reach numbers make sense', () =>
    {
        expect(RIVALRY.finish).toBeGreaterThan(1)
        for(const c of CHALLENGES.filter((c) => c.type === 'sneak'))
            expect(c.hear).toBeGreaterThan(c.reach * 3)
    })
})
