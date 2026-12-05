// The sounds made in the browser for swimming, throwing and building: each exists, is short, has
// something in it and never clips.
import { describe, it, expect } from 'vitest'
import { synthClip } from '../sources/Audio/synth.js'
import { SHOTS } from '../sources/Audio/mix.js'

describe('synthesised one-shots', () =>
{
    for(const name of ['splash', 'whoosh', 'knock', 'bubble', 'plop', 'quack', 'peep', 'moo'])
        it(`${name} is a short, clean one-shot`, () =>
        {
            expect(SHOTS).toContain(name)
            const clip = synthClip(name)
            expect(clip.loop).toBe(false)
            const samples = clip.channels[0]
            const seconds = samples.length / clip.sampleRate
            expect(seconds).toBeGreaterThan(0.2)
            expect(seconds).toBeLessThan(1.5)
            let peak = 0
            for(const v of samples)
            {
                expect(Number.isFinite(v)).toBe(true)
                peak = Math.max(peak, Math.abs(v))
            }
            expect(peak).toBeGreaterThan(0.3)
            expect(peak).toBeLessThanOrEqual(1)
        })
})
