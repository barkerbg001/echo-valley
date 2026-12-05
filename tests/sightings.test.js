// Sightings: what the player has met, for the showcase's silhouettes.
import { describe, it, expect, vi } from 'vitest'

import { readMet, metNear, foundCount, SPECIES_ENTRIES, MET_KEY } from '../sources/Game/State/sightingsLogic.js'
import { SPECIES } from '../sources/Game/State/wildlifeLogic.js'

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({ GLTFLoader: class {} }))
vi.mock('three/examples/jsm/controls/OrbitControls.js', () => ({ OrbitControls: class {} }))
vi.mock('three/examples/jsm/utils/SkeletonUtils.js', () => ({ clone: () => null }))
const { ENTRIES } = await import('../sources/showcase.js')

const store = (values) => (key) => values[key] ?? null

describe('sightings', () =>
{
    it('a new player has met only the one they play', () =>
    {
        expect([...readMet(store({}))]).toEqual(['person-a'])
        expect([...readMet(store({ 'echo-valley:character': 'f' }))]).toEqual(['person-f'])
    })

    it('counts what older saves already show', () =>
    {
        const values = {
            [MET_KEY]: JSON.stringify(['drake', 'blob-moss']),
            'echo-valley:spotted': JSON.stringify(['deer', 'bird', 'nonsense']),
            'echo-valley:bigfoot:alpha': JSON.stringify({ met: true, gift: 'given' }),
            'echo-valley:bigfoot:beta': JSON.stringify({ met: false }),
            'echo-valley:favours:alpha': JSON.stringify({ atCamp: ['b', 'c'] }),
            'echo-valley:favours:beta': 'not json',
        }
        const met = readMet(store(values), Object.keys(values))
        expect([...met].sort()).toEqual(['bigfoot', 'blob-moss', 'doe', 'drake', 'person-a', 'person-b', 'person-c', 'stag'].sort())
    })

    it('meets what is close, not what is far', () =>
    {
        const met = metNear({
            herds: [{ x: 10, z: 0, species: 'goat' }, { x: 300, z: 0, species: 'fox' }],
            flocks: [{ ducks: [{ x: 0, z: 20, drake: false }, { x: 0, z: 200, drake: true }] }],
            groups: [{ kind: 'ember', blobs: [{ x: 5, z: 5 }] }, { kind: 'water', blobs: [{ x: 100, z: 0 }] }],
            people: new Map([['res:d', { x: 3, z: 3, character: 'd' }], ['t', { x: 40, z: 0, character: 'e' }]]).values(),
            bigfoot: { x: 500, z: 500 },
        }, 0, 0)
        expect([...met].sort()).toEqual(['blob-ember', 'goat', 'goat-brown', 'hen', 'person-d'])
    })

    it('meeting the karate cow meets her calves too', () =>
    {
        expect([...metNear({ cow: { x: 10, z: 10 } }, 0, 0)].sort()).toEqual(['karate-calf', 'karate-cow'])
        expect(metNear({ cow: { x: 100, z: 0 } }, 0, 0).size).toBe(0)
    })

    it('every id it can give is in the showcase', () =>
    {
        const ids = new Set(ENTRIES.map((e) => e.id))
        for(const list of Object.values(SPECIES_ENTRIES))
            for(const id of list)
                expect(ids.has(id), id).toBe(true)
        for(const species of Object.keys(SPECIES_ENTRIES))
            expect(SPECIES[species], species).toBeTruthy()
        for(const id of ['drake', 'hen', 'bigfoot', 'blob-water', 'blob-moss', 'blob-breeze', 'blob-ember'])
            expect(ids.has(id), id).toBe(true)
        // every entry has a hint for while it is a silhouette
        for(const entry of ENTRIES)
            expect(entry.hint, entry.id).toBeTruthy()
    })

    it('counts what is found', () =>
    {
        expect(foundCount(['a', 'b', 'c'], new Set(['b', 'x']))).toEqual({ found: 1, total: 3 })
    })
})
