// Valley types: the type rides in the seed, and each type shapes the land its own way.
import { describe, it, expect } from 'vitest'
import { VALLEY_TYPES, typeOf, nameOf, seedFor, terrainOf, BASE_TERRAIN } from '../sources/Game/State/valleyTypes.js'
import { terrainSampler, campFor, goodSite } from '../sources/Game/State/campLogic.js'

const share = (seed, test) =>
{
    const e = terrainSampler(seed)
    let n = 0
    let hits = 0
    for(let x = -1500; x <= 1500; x += 50)
        for(let z = -1500; z <= 1500; z += 50, n++)
            if(test(e(x, z)))
                hits++
    return hits / n
}

describe('valley types', () =>
{
    it('reads the type from the seed, and a plain seed is a plain valley', () =>
    {
        expect(typeOf('pinecone')).toBe('valley')
        expect(typeOf('pinecone~isles')).toBe('isles')
        expect(typeOf('pinecone~ISLES')).toBe('isles')
        expect(typeOf('pine~cone')).toBe('valley') // not a type: part of the name
        expect(nameOf('pinecone~isles')).toBe('pinecone')
        expect(nameOf('pine~cone')).toBe('pine~cone')
        expect(seedFor('pinecone', 'highlands')).toBe('pinecone~highlands')
        expect(seedFor('pinecone~isles', 'meadows')).toBe('pinecone~meadows')
        expect(seedFor('pinecone', 'valley')).toBe('pinecone')
        expect(seedFor('pinecone', 'nonsense')).toBe('pinecone')
    })

    it('a plain valley keeps the land it always had', () =>
    {
        expect(terrainOf('p')).toEqual(BASE_TERRAIN)
        expect(terrainSampler('p')(123, -456)).toBeCloseTo(terrainSampler('p')(123, -456))
    })

    it('isles are mostly sea, highlands have more peaks, meadows stay low', () =>
    {
        const water = (h) => h < 0
        const peak = (h) => h > 38
        expect(share('alpha~isles', water)).toBeGreaterThan(share('alpha', water) + 0.2)
        expect(share('alpha~highlands', peak)).toBeGreaterThan(share('alpha', peak) * 2)
        expect(share('alpha~meadows', (h) => h > 60)).toBe(0)
    })

    it('every type finds a dry, flat spot for camp', () =>
    {
        for(const type of Object.keys(VALLEY_TYPES))
            for(const name of ['alpha', 'pinecone', 'p'])
            {
                const seed = seedFor(name, type)
                const elevation = terrainSampler(seed)
                const camp = campFor(seed, elevation)
                expect(goodSite(elevation, camp.x, camp.z), seed).toBe(true)
            }
    })
})
