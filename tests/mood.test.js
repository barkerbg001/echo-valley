// Valley moods lift as friends come home and clear at the festival; moon echoes come out at night.
import { describe, it, expect } from 'vitest'
import { MOODS, MOOD_KINDS, STAGES, moodFor, moodStage, withMood, birdsong, liftWords, moonEchoesInCell, moonEchoesAround, moonOut } from '../sources/Game/State/moodLogic.js'

describe('valley moods', () =>
{
    it('every valley has one, the same every visit, and all three turn up', () =>
    {
        const seen = new Set()
        for(let i = 0; i < 60; i++)
        {
            const kind = moodFor(`mood-${i}`)
            expect(MOOD_KINDS).toContain(kind)
            expect(moodFor(`mood-${i}`)).toBe(kind)
            seen.add(kind)
        }
        expect(seen.size).toBe(3)
        for(const mood of Object.values(MOODS))
            expect(mood.lifts).toHaveLength(STAGES - 1)
    })

    it('lifts a stage with each quarter of the friends home, and clears only at the festival', () =>
    {
        expect(moodStage(0, 17, false)).toEqual({ stage: 0, strength: 1 })
        expect(moodStage(5, 17, false).stage).toBe(0)
        expect(moodStage(6, 17, false).stage).toBe(1)
        expect(moodStage(12, 17, false).stage).toBe(2)
        expect(moodStage(17, 17, false)).toEqual({ stage: 3, strength: 0.25 })
        expect(moodStage(17, 17, true)).toEqual({ stage: 4, strength: 0 })
        // never lifts backwards as more come home
        let last = 0
        for(let home = 0; home <= 17; home++)
        {
            const { stage } = moodStage(home, 17, false)
            expect(stage).toBeGreaterThanOrEqual(last)
            last = stage
        }
    })

    it('a mist thickens the fog and grey skies the cloud, never thinning the weather', () =>
    {
        const clear = { overcast: 0, rain: 0, fog: 0, storm: 0 }
        expect(withMood(clear, 'mist', 1).fog).toBeCloseTo(MOODS.mist.fog, 5)
        expect(withMood(clear, 'mist', 0.5).fog).toBeCloseTo(MOODS.mist.fog / 2, 5)
        expect(withMood(clear, 'grey', 1).overcast).toBeCloseTo(MOODS.grey.overcast, 5)
        expect(withMood(clear, 'grey', 0)).toEqual(clear)
        const storm = { overcast: 1, rain: 1, fog: 0.9, storm: 1 }
        expect(withMood(storm, 'mist', 1)).toEqual(storm)
        expect(withMood(clear, 'hush', 1)).toEqual(clear)
    })

    it('a hush quietens the birds until it lifts', () =>
    {
        expect(birdsong('hush', 1)).toBe(0)
        expect(birdsong('hush', 0.25)).toBeCloseTo(0.75, 5)
        expect(birdsong('mist', 1)).toBe(1)
    })

    it('says something as each stage lifts', () =>
    {
        expect(liftWords('mist', 0)).toBe('')
        expect(liftWords('mist', 1)).toBe('The mist is thinning')
        expect(liftWords('hush', STAGES)).toBe('Birdsong fills the valley again')
    })
})

describe('moon echoes', () =>
{
    it('come in little rings, the same every visit, apart from the other echoes', () =>
    {
        const around = moonEchoesAround('p', 0, 0, 600)
        expect(around.length).toBeGreaterThan(20)
        expect(around.every((echo) => echo.moon && echo.id.startsWith('m:'))).toBe(true)
        expect(moonEchoesAround('p', 0, 0, 600)).toEqual(around)
        const ring = moonEchoesInCell('p', 2, 3)
        if(ring.length)
            expect(ring).toHaveLength(3)
    })

    it('show after dark, or by day with the lantern', () =>
    {
        expect(moonOut(0.5, 0)).toBe(false)
        expect(moonOut(-0.3, 0)).toBe(true)
        expect(moonOut(0.5, 1)).toBe(true)
    })
})
