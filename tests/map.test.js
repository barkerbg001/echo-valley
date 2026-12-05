// The valley map: what you have seen, kept between visits, and painted as land or blank paper.
import { describe, it, expect } from 'vitest'
import { MAP, reveal, isSeen, area, packSeen, unpackSeen, frame, landColour, paint } from '../sources/Game/State/mapLogic.js'

describe('the valley map', () =>
{
    it('marks the land within sight as seen, and only once', () =>
    {
        const seen = new Set()
        const added = reveal(seen, 0, 0)
        expect(added).toBeGreaterThan(30)
        expect(isSeen(seen, 0, 0)).toBe(true)
        expect(isSeen(seen, MAP.sight - MAP.cell, 0)).toBe(true)
        expect(isSeen(seen, MAP.sight * 2, 0)).toBe(false)
        expect(reveal(seen, 0, 0)).toBe(0)
        expect(reveal(seen, 10, 0)).toBeLessThan(added / 2) // a step further shows only a little more
        expect(area(seen)).toBe(seen.size * MAP.cell * MAP.cell)
    })

    it('grows as you walk', () =>
    {
        const seen = new Set()
        reveal(seen, 0, 0, MAP.start)
        const before = seen.size
        for(let x = 0; x < 600; x += 10)
            reveal(seen, x, 0)
        expect(seen.size).toBeGreaterThan(before)
        expect(isSeen(seen, 590, 0)).toBe(true)
        expect(isSeen(seen, 590, 300)).toBe(false)
    })

    it('saves and loads what you have seen, skipping anything odd', () =>
    {
        const seen = new Set()
        reveal(seen, -130, 245)
        const back = unpackSeen(JSON.parse(JSON.stringify(packSeen(seen))))
        expect(back).toEqual(seen)
        expect(unpackSeen(null).size).toBe(0)
        expect(unpackSeen('nope').size).toBe(0)
        expect(unpackSeen([1, 2, 'x', 4, 1.5, 3, 7]).size).toBe(1)
    })

    it('frames everything seen with a margin, never too small', () =>
    {
        const seen = new Set()
        reveal(seen, 0, 0, 30)
        expect(frame(seen).size).toBe(MAP.least)
        reveal(seen, 900, -400)
        const view = frame(seen)
        expect(view.size).toBeGreaterThan(900)
        expect(view.x).toBeLessThan(-30)
        expect(view.x + view.size).toBeGreaterThan(930)
        expect(view.z).toBeLessThan(-430)
        expect(frame(new Set()).size).toBe(MAP.least)
    })

    it('colours water blue, meadow green, and the peaks white', () =>
    {
        const [r, g, b] = landColour(-3)
        expect(b).toBeGreaterThan(r)
        const [mr, mg, mb] = landColour(5)
        expect(mg).toBeGreaterThan(mr)
        expect(mg).toBeGreaterThan(mb)
        expect(Math.min(...landColour(80))).toBeGreaterThan(220)
        expect(landColour(NaN)).toEqual(landColour(-50))
    })

    it('paints land where seen and paper where not', () =>
    {
        const seen = new Set()
        reveal(seen, 0, 0, 60)
        const view = { x: -200, z: -200, size: 400 }
        const width = 40
        const pixels = new Uint8ClampedArray(width * width * 4)
        paint(pixels, width, view, seen, () => 5)
        const at = (px, py) => [...pixels.slice((py * width + px) * 4, (py * width + px) * 4 + 3)]
        expect(at(20, 20)).toEqual(landColour(5)) // the middle: flat meadow, seen
        expect(at(1, 1)).toEqual([233, 221, 190]) // a corner: paper
    })
})
