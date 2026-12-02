// The robots hover: their walking and running lose the leg swing and bounce, and they float.
import { describe, it, expect } from 'vitest'
import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three'
import { hovers, hoverClip, HOVER, PROFILES } from '../sources/Game/characterProfiles.js'

describe('hovering robots', () =>
{
    it('is the two robots, and nobody else', () =>
    {
        expect(PROFILES.g.name).toMatch(/Unit/)
        expect(PROFILES.h.role).toMatch(/Hover/)
        expect(hovers('g')).toBe(true)
        expect(hovers('h')).toBe(true)
        expect(Object.keys(PROFILES).filter(hovers)).toEqual(['g', 'h'])
        expect(HOVER.lift).toBeGreaterThan(0.2)
    })

    it('keeps the arms and head of a walk but drops the legs and bounce', () =>
    {
        const q = [0, 0, 0, 1]
        const walk = new AnimationClip('walk', 1, [
            new QuaternionKeyframeTrack('leg-left.quaternion', [0], q),
            new QuaternionKeyframeTrack('leg-right.quaternion', [0], q),
            new QuaternionKeyframeTrack('arm-left.quaternion', [0], q),
            new QuaternionKeyframeTrack('head.quaternion', [0], q),
            new VectorKeyframeTrack('root.position', [0], [0, 0, 0]),
        ])
        const glide = hoverClip(walk)
        expect(glide.name).toBe('walk')
        expect(glide.tracks.map((t) => t.name)).toEqual(['arm-left.quaternion', 'head.quaternion'])
        expect(walk.tracks).toHaveLength(5) // the original is untouched
    })
})
