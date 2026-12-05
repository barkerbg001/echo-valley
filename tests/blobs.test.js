// Elemental blobs: each kind where its element is, placed by the seed, hopping about, curious when
// you are calm and shy when you run at them.
import { describe, it, expect } from 'vitest'
import { BLOB, KINDS, kindAt, groupsAround, createGroup, stepGroup } from '../sources/Game/State/blobLogic.js'
import { terrainSampler } from '../sources/Game/State/campLogic.js'

const flat = (h) => () => h
// a lake to the west of x = 0, rising gently to the east
const lakeside = (x) => (x < 0 ? -3 : x * 0.1 + 0.5)
const run = (group, seconds, player, elevation = flat(4)) =>
{
    const events = []
    for(let i = 0; i < seconds * 20; i++)
        events.push(...stepGroup(group, 0.05, player, elevation))
    return events
}
const spread = (group, player) => Math.max(...group.blobs.map((b) => Math.hypot(b.x - player.x, b.z - player.z)))

describe('where blobs live', () =>
{
    it('water blobs by the lakes, moss low down, breeze on the hills, ember up high', () =>
    {
        expect(kindAt(5, 0, lakeside)).toBe('water')
        expect(kindAt(0, 0, flat(6))).toBe('moss')
        expect(kindAt(0, 0, flat(20))).toBe('breeze')
        expect(kindAt(0, 0, flat(60))).toBe('ember')
        expect(kindAt(0, 0, flat(-5))).toBe(null) // under the lake
        expect(kindAt(0, 0, flat(13))).toBe(null) // between moss and breeze
        expect(kindAt(0, 0, () => undefined)).toBe(null)
    })

    it('places the same groups for the same seed, and a valley has all four kinds', () =>
    {
        const elevation = terrainSampler('alpha')
        const a = groupsAround('alpha', 0, 0, 1500, elevation)
        const b = groupsAround('alpha', 0, 0, 1500, elevation)
        expect(a).toEqual(b)
        expect(new Set(a.map((g) => g.kind))).toEqual(new Set(Object.keys(KINDS)))
        for(const g of a)
        {
            expect(kindAt(g.x, g.z, elevation)).toBe(g.kind)
            expect(g.size).toBeGreaterThanOrEqual(BLOB.size[0])
            expect(g.size).toBeLessThanOrEqual(BLOB.size[1])
        }
        expect(groupsAround('bravo', 0, 0, 1500, terrainSampler('bravo'))).not.toEqual(a)
    })
})

describe('blobs hopping about', () =>
{
    const spec = { id: '0:0', x: 0, z: 0, kind: 'moss', size: 3 }
    const away = { x: 200, z: 200, speed: 0 }

    it('come in different sizes: a big one and little ones', () =>
    {
        const group = createGroup({ ...spec, size: 4 }, 'test')
        const [big, ...rest] = group.blobs.map((b) => b.scale)
        expect(big).toBeGreaterThanOrEqual(BLOB.big[0])
        for(const scale of rest)
        {
            expect(scale).toBeLessThan(big)
            expect(scale).toBeGreaterThanOrEqual(BLOB.small[0])
        }
    })

    it('hop about their spot, landing now and then, never far from home', () =>
    {
        const group = createGroup(spec, 'test')
        const events = run(group, 20, away)
        expect(events.filter((e) => e.type === 'land').length).toBeGreaterThan(10)
        for(const b of group.blobs)
        {
            expect(Math.hypot(b.x, b.z)).toBeLessThan(BLOB.range + 4)
            expect(b.y).toBeGreaterThanOrEqual(0)
        }
    })

    it('a breeze blob comes down slower than it went up', () =>
    {
        const up = (kind) =>
        {
            const group = createGroup({ ...spec, kind, size: 1 }, 'test')
            const b = group.blobs[0]
            b.wait = 0
            let air = 0
            for(let i = 0; i < 200; i++)
            {
                stepGroup(group, 0.01, away, flat(20))
                if(b.y > 0)
                    air += 0.01
                else if(air > 0)
                    break
            }
            return air / KINDS[kind].hop
        }
        expect(up('breeze')).toBeGreaterThan(up('moss') * 1.4)
    })

    it('come over to a calm player and gather round them, facing them', () =>
    {
        const group = createGroup(spec, 'test')
        const player = { x: 6, z: 2, speed: 0 }
        const events = run(group, 15, player)
        expect(group.mood).toBe('curious')
        expect(events.some((e) => e.type === 'curious')).toBe(true)
        expect(spread(group, player)).toBeLessThan(BLOB.close + 1.5)
    })

    it('bounce away from a player running at them, and settle once they have gone', () =>
    {
        const group = createGroup(spec, 'test')
        const player = { x: 3, z: 0, speed: 9 }
        const events = run(group, 3, player)
        expect(events.some((e) => e.type === 'shy')).toBe(true)
        expect(Math.min(...group.blobs.map((b) => Math.hypot(b.x - player.x, b.z - player.z)))).toBeGreaterThan(4)
        run(group, 2, away)
        expect(group.mood).toBe('idle')
    })

    it('stop following a player who walks far from their home', () =>
    {
        const group = createGroup(spec, 'test')
        run(group, 10, { x: 5, z: 0, speed: 0 })
        expect(group.mood).toBe('curious')
        run(group, 2, { x: BLOB.follow + 30, z: 0, speed: 2 })
        expect(group.mood).toBe('idle')
    })

    it('only water blobs go out onto deep water', () =>
    {
        for(const kind of ['moss', 'water'])
        {
            const group = createGroup({ id: '1:1', x: 2, z: 0, kind, size: 3 }, 'test')
            run(group, 30, { x: -7, z: 0, speed: 0 }, lakeside) // a calm player out on the lake
            const wet = group.blobs.some((b) => lakeside(b.x) < BLOB.deep)
            expect(wet, kind).toBe(kind === 'water')
        }
    })
})
