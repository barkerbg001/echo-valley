// The festival finale: the friends dance in a ring and sit back down, and each lets a lantern go.
import { describe, it, expect } from 'vitest'
import { SEAT_RADIUS } from '../sources/Game/State/campLogic.js'
import { POLE_RADIUS } from '../sources/Game/State/festivalLogic.js'
import { FINALE, danceAmount, dancePlace, skyLantern, scrapbook } from '../sources/Game/State/finaleLogic.js'

const camp = { x: 100, z: -40 }
const seat = { x: camp.x + SEAT_RADIUS, z: camp.z, heading: -Math.PI / 2 }

describe('the dance', () =>
{
    it('the friends sit, get up, dance, and sit down again', () =>
    {
        expect(danceAmount(0)).toBe(0)
        expect(danceAmount(FINALE.danceFrom + FINALE.step)).toBeCloseTo(1, 5)
        expect(danceAmount((FINALE.danceFrom + FINALE.danceTo) / 2)).toBeCloseTo(1, 5)
        expect(danceAmount(FINALE.danceTo)).toBeCloseTo(0, 5)
        expect(danceAmount(FINALE.danceTo + 30)).toBe(0)
        expect(dancePlace(camp, seat, 0, 8, 1)).toMatchObject({ x: seat.x, z: seat.z, pose: 'sit', dancing: false })
    })

    it('the ring runs between the logs and the lantern poles, everyone spaced round it', () =>
    {
        expect(FINALE.ring).toBeGreaterThan(SEAT_RADIUS + 0.4)
        expect(FINALE.ring).toBeLessThan(POLE_RADIUS - 0.4)
        const t = 10
        const places = Array.from({ length: 8 }, (_, i) => dancePlace(camp, seat, i, 8, t))
        for(const place of places)
        {
            expect(Math.hypot(place.x - camp.x, place.z - camp.z)).toBeCloseTo(FINALE.ring, 5)
            expect(place.dancing).toBe(true)
            expect(['walk', 'emote-yes']).toContain(place.pose)
        }
        for(let i = 0; i < 8; i++)
            expect(Math.hypot(places[i].x - places[(i + 1) % 8].x, places[i].z - places[(i + 1) % 8].z)).toBeGreaterThan(2)
    })
})

describe('the lanterns', () =>
{
    it('rise steadily, drift with the breeze, and fade out high above', () =>
    {
        const from = { x: 0, y: 10, z: 0 }
        let last = skyLantern(from, 3, 0)
        expect(last.glow).toBe(1)
        for(let t = 1; t <= 60; t++)
        {
            const now = skyLantern(from, 3, t)
            expect(now.y).toBeGreaterThan(last.y - 0.4)
            last = now
        }
        expect(last.y).toBeGreaterThan(from.y + 25)
        expect(Math.hypot(last.x - from.x, last.z - from.z)).toBeGreaterThan(15)
        expect(last.glow).toBe(0)
    })
})

describe('the scrapbook', () =>
{
    it('lists what happened, leaving out what never did', () =>
    {
        const book = scrapbook({ friends: 17, echoes: 240, corners: 0, voices: 3, lookouts: 2, lookoutsTotal: 4, spotted: 4, spottedTotal: 4 })
        expect(book.map(([, words]) => words)).toEqual([
            'friends at camp, each with a lantern in the sky',
            'echoes collected',
            'remembered voices heard here',
            'sky lookouts climbed',
            'kinds of animal spotted',
        ])
        expect(scrapbook({ friends: 17, echoes: 1, corners: 1, voices: 0, lookouts: 0, lookoutsTotal: 4, spotted: 1, spottedTotal: 4 })[2]).toEqual([1, 'corner made at camp'])
    })
})
