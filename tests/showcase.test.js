// The model showcase: every entry's model is there with animations to show, and the buttons read well.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({ GLTFLoader: class {} }))
vi.mock('three/examples/jsm/controls/OrbitControls.js', () => ({ OrbitControls: class {} }))
vi.mock('three/examples/jsm/utils/SkeletonUtils.js', () => ({ clone: () => null }))
const { ENTRIES, animationWord, shown } = await import('../sources/showcase.js')

const clips = (file) =>
{
    const bytes = readFileSync(`public/${file}`)
    expect(bytes.subarray(0, 4).toString()).toBe('glTF')
    const length = bytes.readUInt32LE(12)
    return JSON.parse(bytes.subarray(20, 20 + length).toString()).animations?.map((clip) => clip.name) ?? []
}

describe('model showcase', () =>
{
    it('has the animals, the creatures and the people', () =>
    {
        const groups = new Set(ENTRIES.map((e) => e.group))
        expect([...groups]).toEqual(['Animals', 'Creatures', 'People'])
        for(const id of ['doe', 'stag', 'rabbit', 'fox', 'goat', 'drake', 'hen', 'blob-water', 'blob-ember', 'bigfoot'])
            expect(ENTRIES.some((e) => e.id === id), id).toBe(true)
        expect(new Set(ENTRIES.map((e) => e.id)).size).toBe(ENTRIES.length)
    })

    it('every model file is there, with at least one animation to show', () =>
    {
        for(const entry of ENTRIES.filter((e) => e.file))
            expect(clips(entry.file).filter(shown).length, entry.file).toBeGreaterThan(0)
    })

    it('names animations in plain words, and leaves out the fighting and falling', () =>
    {
        expect(animationWord('Armature|walk')).toBe('Walk')
        expect(animationWord('sprint')).toBe('Run')
        expect(animationWord('emote-yes')).toBe('Emote yes')
        expect(animationWord('chestBeat')).toBe('Chest beat')
        expect(shown('walk')).toBe(true)
        expect(shown('wheelchair-move-left')).toBe(true)
        expect(shown('holding-right-shoot')).toBe(false)
        expect(shown('attack-kick-left')).toBe(false)
        expect(shown('die')).toBe(false)
        expect(shown('Death')).toBe(false)
        expect(shown('static')).toBe(false)
        expect(shown('diet')).toBe(true)
    })
})
