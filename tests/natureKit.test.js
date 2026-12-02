// The KayKit nature models: every model named is in public/nature, and each item always gets the same one.
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { MODELS, pickModel } from '../sources/Game/View/natureKit.js'

describe('nature models', () =>
{
    it('every model named is there, with its data and the shared texture', () =>
    {
        expect(existsSync('public/nature/forest_texture.png')).toBe(true)
        expect(existsSync('public/nature/License.txt')).toBe(true)
        for(const spec of Object.values(MODELS))
        {
            expect(spec.height).toBeGreaterThan(0)
            for(const name of spec.names)
            {
                expect(existsSync(`public/nature/${name}_Color1.gltf`), name).toBe(true)
                expect(existsSync(`public/nature/${name}_Color1.bin`), name).toBe(true)
            }
        }
    })

    it('an item always gets the same model, and the models are all used', () =>
    {
        const seen = new Set()
        for(let i = 0; i < 400; i++)
        {
            const item = { x: i * 13.7 - 900, z: i * -7.3 + 120 }
            const model = pickModel('oak', item)
            expect(MODELS.oak.names).toContain(model)
            expect(pickModel('oak', { ...item })).toBe(model)
            seen.add(model)
        }
        expect(seen.size).toBe(MODELS.oak.names.length)
        expect(pickModel('flower', { x: 0, z: 0 })).toBe(null)
    })
})
