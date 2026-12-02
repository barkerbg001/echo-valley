// The night festival: once everyone is at camp, the next night at camp ends the valley's story.
import { describe, it, expect } from 'vitest'
import { campFor } from '../sources/Game/State/campLogic.js'
import {
    FESTIVAL_MIN, FESTIVAL_MAX, POLES, LANTERNS_PER_STRING, POLE_RADIUS,
    newFestival, stepFestival, festivalProgress, lanternsFor, sagAt, nextSeed,
} from '../sources/Game/State/festivalLogic.js'
import { synthClip, SYNTH_CLIPS } from '../sources/Audio/synth.js'
import { LOOPS } from '../sources/Audio/mix.js'

const SEEDS = ['p', 'hello', 'valley', '42', 'storm', 'abc', 'zz', 'echo', 'moss', 'lake']

describe('when the festival happens', () =>
{
    it('waits until everyone is home, then for night with the player at camp', () =>
    {
        const festival = newFestival()
        expect(stepFestival(festival, { now: 0, allHome: false, night: true, near: true })).toEqual([])
        expect(festival.status).toBe('waiting')

        expect(stepFestival(festival, { now: 1, allHome: true, night: false, near: true })).toEqual(['ready'])
        // night, but away from camp: it waits for you
        expect(stepFestival(festival, { now: 2, allHome: true, night: true, near: false })).toEqual([])
        expect(festival.status).toBe('ready')

        expect(stepFestival(festival, { now: 3, allHome: true, night: true, near: true })).toEqual(['start'])
        expect(festival.status).toBe('on')
        expect(festival.startedAt).toBe(3)
    })

    it('everyone home at night at camp: ready and started at once', () =>
    {
        const festival = newFestival()
        expect(stepFestival(festival, { now: 5, allHome: true, night: true, near: true })).toEqual(['ready', 'start'])
    })

    it('runs until dawn, but at least a while and never past the longest', () =>
    {
        const festival = newFestival()
        stepFestival(festival, { now: 0, allHome: true, night: true, near: true })
        // dawn comes too soon: it carries on
        expect(stepFestival(festival, { now: FESTIVAL_MIN - 1, allHome: true, night: false, near: true })).toEqual([])
        // walking away does not stop it
        expect(stepFestival(festival, { now: FESTIVAL_MIN - 0.5, allHome: true, night: true, near: false })).toEqual([])
        expect(stepFestival(festival, { now: FESTIVAL_MIN, allHome: true, night: false, near: true })).toEqual(['end'])
        expect(festival.status).toBe('done')

        const long = newFestival()
        stepFestival(long, { now: 0, allHome: true, night: true, near: true })
        expect(stepFestival(long, { now: FESTIVAL_MAX - 1, allHome: true, night: true, near: true })).toEqual([])
        expect(stepFestival(long, { now: FESTIVAL_MAX, allHome: true, night: true, near: true })).toEqual(['end'])
    })

    it('happens once: a finished festival stays finished', () =>
    {
        const festival = newFestival(true)
        expect(festival.status).toBe('done')
        expect(stepFestival(festival, { now: 0, allHome: true, night: true, near: true })).toEqual([])
        expect(festivalProgress(festival, 0)).toBe(1)
    })

    it('progress runs from 0 to 1', () =>
    {
        const festival = newFestival()
        expect(festivalProgress(festival, 10)).toBe(0)
        stepFestival(festival, { now: 10, allHome: true, night: true, near: true })
        expect(festivalProgress(festival, 10 + FESTIVAL_MAX / 2)).toBeCloseTo(0.5)
        expect(festivalProgress(festival, 10 + FESTIVAL_MAX * 2)).toBe(1)
    })
})

describe('the lanterns', () =>
{
    it('a ring of poles round the fire, clear of the tree, the stone, the seats and the way in', () =>
    {
        for(const seed of SEEDS)
        {
            const camp = campFor(seed)
            const { poles, lanterns } = lanternsFor(camp)
            expect(poles).toHaveLength(POLES)
            expect(lanterns).toHaveLength(POLES * LANTERNS_PER_STRING)
            for(const pole of poles)
            {
                expect(Math.hypot(pole.x - camp.x, pole.z - camp.z)).toBeCloseTo(POLE_RADIUS, 5)
                expect(Math.hypot(pole.x - camp.tree.x, pole.z - camp.tree.z), seed).toBeGreaterThan(1.2)
                expect(Math.hypot(pole.x - camp.stone.x, pole.z - camp.stone.z), seed).toBeGreaterThan(1.2)
                for(const seat of camp.seats)
                    expect(Math.hypot(pole.x - seat.x, pole.z - seat.z)).toBeGreaterThan(1)
                // the line from the start to the fire passes between poles
                for(let t = 0; t <= 1; t += 0.05)
                {
                    const x = camp.spawn.x + (camp.x - camp.spawn.x) * t
                    const z = camp.spawn.z + (camp.z - camp.spawn.z) * t
                    expect(Math.hypot(pole.x - x, pole.z - z), seed).toBeGreaterThan(1.2)
                }
            }
        }
    })

    it('hang below the strings, lowest in the middle', () =>
    {
        expect(sagAt(0)).toBe(0)
        expect(sagAt(1)).toBe(0)
        expect(sagAt(0.5)).toBeGreaterThan(sagAt(0.25))
        const { lanterns } = lanternsFor(campFor('p'))
        for(const lantern of lanterns)
            expect(lantern.drop).toBeGreaterThan(0)
    })
})

describe('the next valley', () =>
{
    it('is a new seed, the same every time for a valley, and different from it', () =>
    {
        const seen = new Set()
        for(const seed of SEEDS)
        {
            const next = nextSeed(seed)
            expect(next).toBe(nextSeed(seed))
            expect(next).not.toBe(seed)
            expect(next).toMatch(/^[a-z]+-[a-z]+$/)
            expect(next.length).toBeLessThanOrEqual(40)
            seen.add(next)
        }
        expect(seen.size).toBeGreaterThan(SEEDS.length / 2)
        // a chain of valleys never comes straight back
        const after = nextSeed('p')
        expect(nextSeed(after)).not.toBe(after)
    })
})

describe('the festival music', () =>
{
    it('is a stereo loop that the sound mix knows about', () =>
    {
        expect(LOOPS).toContain('festival')
        expect(SYNTH_CLIPS).toContain('festival')
        const clip = synthClip('festival')
        expect(clip.loop).toBe(true)
        expect(clip.channels).toHaveLength(2)
        const seconds = clip.channels[0].length / clip.sampleRate
        expect(seconds).toBeGreaterThan(8)
        let peak = 0
        let finite = true
        for(const channel of clip.channels)
            for(const v of channel)
            {
                finite &&= Number.isFinite(v)
                peak = Math.max(peak, Math.abs(v))
            }
        expect(finite).toBe(true)
        expect(peak).toBeGreaterThan(0.3)
        expect(peak).toBeLessThanOrEqual(1)
    })
})
