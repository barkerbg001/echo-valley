// Remembered voices: the lore pool, which voices each valley holds, and where they wait.
import { describe, it, expect } from 'vitest'
import { campFor, terrainSampler } from '../sources/Game/State/campLogic.js'
import { residentsFor } from '../sources/Game/State/favoursLogic.js'
import { lookoutsFor } from '../sources/Game/State/lookoutsLogic.js'
import { caveFor, cellAt } from '../sources/Game/State/caveLogic.js'
import { CHAPTERS, ALL, TOTAL, PER_VALLEY, WILD, voice, voicesFor, voicePlaces, journal, stillWaiting } from '../sources/Game/State/voicesLogic.js'

const seeds = ['p', 'echo', 'moss-run', ...Array.from({ length: 12 }, (_, i) => `voices-${i}`)]

describe('the voices', () =>
{
    it('there are 40, in five chapters of eight, each short enough to read at a glance', () =>
    {
        expect(CHAPTERS).toHaveLength(5)
        expect(TOTAL).toBe(40)
        expect(new Set(ALL).size).toBe(40)
        for(const chapter of CHAPTERS)
        {
            expect(chapter.lines).toHaveLength(8)
            for(const line of chapter.lines)
                expect(line.length, line).toBeLessThan(115)
        }
        expect(voice('stone:2')).toMatchObject({ title: 'The echo stone', index: 2, of: 8 })
        expect(voice('stone:8')).toBe(null)
        expect(voice('nope:0')).toBe(null)
    })

    it('each valley holds 8 different voices, one from every chapter, the same every visit', () =>
    {
        const seen = new Set()
        for(const seed of seeds)
        {
            const ids = voicesFor(seed)
            expect(ids).toHaveLength(PER_VALLEY)
            expect(new Set(ids).size).toBe(PER_VALLEY)
            for(const chapter of CHAPTERS)
                expect(ids.some((id) => id.startsWith(`${chapter.id}:`)), `${seed} ${chapter.id}`).toBe(true)
            expect(voicesFor(seed)).toEqual(ids)
            ids.forEach((id) => seen.add(id))
        }
        // valleys differ, so hearing them all means visiting several
        expect(voicesFor('p')).not.toEqual(voicesFor('echo'))
        expect(seen.size).toBeGreaterThan(30)
    })
})

describe('where they wait', () =>
{
    it('one in the den, one on every lookout, the rest on dry gentle ground away from camp', () =>
    {
        for(const seed of seeds)
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed, elevation)
            const lookouts = lookoutsFor(seed, camp, elevation)
            const avoid = lookouts.flatMap((l) => [{ ...l.foot, gap: 6 }, ...l.stones.map((s) => ({ ...s, gap: 3 })), { ...l.isle, gap: 6 }])
            const cave = caveFor(seed, camp, elevation, residentsFor(seed, camp, elevation), avoid)
            const places = voicePlaces(seed, camp, elevation, { cave, lookouts })
            expect(places, seed).toHaveLength(PER_VALLEY)
            expect(places.map((p) => p.id)).toEqual(voicesFor(seed))
            expect(new Set(places.map((p) => p.slot)).size).toBe(PER_VALLEY)

            const den = places.filter((p) => p.where === 'cave')
            expect(den).toHaveLength(1)
            expect(cellAt(cave, den[0].x, den[0].z, den[0].y - 1.5)?.kind).toBe('den') // in Grut's den, deep in the mountain

            const high = places.filter((p) => p.where === 'lookout')
            expect(high).toHaveLength(lookouts.length)
            for(const [i, p] of high.entries())
            {
                const isle = lookouts[i].isle
                expect(Math.hypot(p.x - isle.x, p.z - isle.z)).toBeLessThan(isle.radius - 0.8)
                expect(p.y).toBeGreaterThan(isle.top)
            }

            const wild = places.filter((p) => p.where === 'wild')
            for(const p of wild)
            {
                const d = Math.hypot(p.x - camp.x, p.z - camp.z)
                expect(d, seed).toBeGreaterThanOrEqual(WILD.near - 0.01)
                expect(d, seed).toBeLessThanOrEqual(WILD.far + 0.01)
                expect(elevation(p.x, p.z), seed).toBeGreaterThan(0.8)
                for(const q of wild)
                    if(q !== p)
                        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(WILD.apart)
            }
            expect(voicePlaces(seed, camp, elevation, { cave, lookouts })).toEqual(places)
        }
    })
})

describe('the journal', () =>
{
    it('counts what has been heard, chapter by chapter, and ignores anything unknown', () =>
    {
        const empty = journal([])
        expect(empty).toMatchObject({ count: 0, total: 40 })
        const some = journal(['fire:0', 'fire:3', 'stone:7', 'made:up'])
        expect(some.count).toBe(3)
        expect(some.chapters[0]).toMatchObject({ title: 'The first fire', count: 2, whole: false })
        expect(some.chapters[0].lines[3].heard).toBe(true)
        expect(journal(ALL).chapters.every((c) => c.whole)).toBe(true)
    })

    it('says where the voices still waiting are', () =>
    {
        const places = [
            { slot: 'v:0', where: 'cave' }, { slot: 'v:1', where: 'lookout' }, { slot: 'v:2', where: 'lookout' },
            { slot: 'v:3', where: 'wild' }, { slot: 'v:4', where: 'wild' },
        ]
        expect(stillWaiting(places, new Set())).toEqual({ count: 5, words: 'in Grut’s cave, on 2 sky lookouts and 2 out in the valley' })
        expect(stillWaiting(places, new Set(['v:0', 'v:1', 'v:3']))).toEqual({ count: 2, words: 'on a sky lookout and out in the valley' })
        expect(stillWaiting(places, new Set(places.map((p) => p.slot)))).toEqual({ count: 0, words: '' })
    })
})
