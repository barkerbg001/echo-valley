// The animated animals and ducks: every model named is there, a real binary glTF with the animations used.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { SPECIES } from '../sources/Game/View/AnimalModels.js'

const read = (file, folder = 'animals/') =>
{
    const bytes = readFileSync(`public/${folder}${file}`)
    expect(bytes.subarray(0, 4).toString()).toBe('glTF')
    const length = bytes.readUInt32LE(12)
    return JSON.parse(bytes.subarray(20, 20 + length).toString())
}

describe('animal models', () =>
{
    it('every model is binary glTF with the walk, run and still animations its species plays', () =>
    {
        for(const [species, spec] of Object.entries(SPECIES))
            for(const { file } of Object.values(spec.kinds))
            {
                const gltf = read(file, spec.folder)
                const names = gltf.animations.map((clip) => clip.name.replace(/^.*\|/, ''))
                for(const name of [spec.walk, spec.run, ...spec.still])
                    expect(names, `${species} ${file} ${name}`).toContain(name)
                for(const image of gltf.images ?? [])
                    if(image.uri)
                        expect(existsSync(`public/${spec.folder ?? 'animals/'}${image.uri}`), image.uri).toBe(true)
            }
    })

    it('the ducks made in Blender have every animation the game plays', () =>
    {
        for(const file of ['duck-drake.glb', 'duck-hen.glb'])
        {
            const names = read(file, 'creatures/').animations.map((clip) => clip.name)
            for(const name of ['idle', 'swim', 'dabble', 'fly', 'quack', 'preen', 'flap'])
                expect(names, `${file} ${name}`).toContain(name)
        }
    })

    it('every kind a species hands out has a model', () =>
    {
        for(const spec of Object.values(SPECIES))
            for(let i = 0; i < spec.pool; i++)
                expect(spec.kinds[spec.kindOf(i)]).toBeTruthy()
    })
})
