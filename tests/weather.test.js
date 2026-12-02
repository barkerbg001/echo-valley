// Phase 2: weather follows the seed, changes smoothly, opens clear, and leaves clear skies untouched.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { KINDS, ORDER, SPELL, BLEND, weatherAt, spellKind, lightningAt, strikesBetween } from '../sources/Game/State/weatherTimeline.js'
import { ambientMix } from '../sources/Audio/mix.js'

const root = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

describe('weather timeline', () =>
{
    it('every valley opens in clear weather, as the original did', () =>
    {
        for(const seed of ['p', 'hello', 'storm-please', '42'])
            for(const t of [0, 10, 30, SPELL - BLEND - 0.01])
                expect(weatherAt(seed, t)).toMatchObject({ kind: 'clear', overcast: 0, rain: 0, fog: 0, storm: 0 })
    })

    it('is a function of the seed and the clock alone', () =>
    {
        for(const t of [0, 95.5, 400, 3600.25])
            expect(weatherAt('p', t)).toEqual(weatherAt('p', t))
        const a = Array.from({ length: 40 }, (_, k) => spellKind('p', k)).join()
        const b = Array.from({ length: 40 }, (_, k) => spellKind('hello', k)).join()
        expect(a).not.toBe(b)
    })

    it('every kind of weather turns up, clear most often and storms least', () =>
    {
        const counts = Object.fromEntries(ORDER.map((k) => [k, 0]))
        for(let k = 1; k <= 4000; k++)
            counts[spellKind('p', k)]++
        for(const kind of ORDER)
            expect(counts[kind]).toBeGreaterThan(0)
        expect(counts.clear).toBeGreaterThan(counts.cloudy)
        expect(counts.cloudy).toBeGreaterThan(counts.storm)
        expect(counts.storm / 4000).toBeGreaterThan(0.06)
        expect(counts.storm / 4000).toBeLessThan(0.14)
    })

    it('changes smoothly: no jumps between frames', () =>
    {
        let previous = weatherAt('p', 0)
        for(let t = 1 / 30; t < SPELL * 12; t += 1 / 30)
        {
            const now = weatherAt('p', t)
            for(const key of ['overcast', 'rain', 'fog', 'storm'])
                expect(Math.abs(now[key] - previous[key])).toBeLessThan(0.02)
            previous = now
        }
    })

    it('holds each spell at full strength outside the blend', () =>
    {
        for(let k = 1; k < 30; k++)
        {
            const kind = spellKind('p', k)
            const w = weatherAt('p', k * SPELL + 5)
            expect(w.kind).toBe(kind)
            expect(w.rain).toBeCloseTo(KINDS[kind].rain)
            expect(w.overcast).toBeCloseTo(KINDS[kind].overcast)
        }
    })
})

describe('lightning and thunder', () =>
{
    it('only strikes in storms', () =>
    {
        for(let t = 0; t < 600; t += 0.05)
        {
            expect(lightningAt('p', t, 0)).toBe(0)
            expect(lightningAt('p', t, 0.4)).toBe(0)
        }
        expect(strikesBetween('p', 0, 600, 0.3)).toEqual([])
    })

    it('a storm has a few strikes a minute, each a short flash that fades', () =>
    {
        const strikes = strikesBetween('p', 0, 600, 1)
        expect(strikes.length / 10).toBeGreaterThan(2)
        expect(strikes.length / 10).toBeLessThan(10)
        const at = strikes[0]
        expect(lightningAt('p', at + 0.01, 1)).toBeGreaterThan(0.5)
        expect(lightningAt('p', at + 0.2, 1)).toBeLessThan(lightningAt('p', at + 0.05, 1))
        expect(lightningAt('p', at + 0.3, 1)).toBeLessThan(0.01 + (strikes.some((s) => s > at && s < at + 0.3) ? 1 : 0))
    })

    it('thunder is scheduled for exactly the strikes that flash', () =>
    {
        for(const at of strikesBetween('hello', 0, 300, 1))
            expect(lightningAt('hello', at + 0.001, 1)).toBeGreaterThan(0)
    })
})

describe('sound follows the weather', () =>
{
    it('rain is silent in clear weather and loud in a storm', () =>
    {
        const base = { mode: 'surface', dist: 150, biome: 'forest' }
        expect(ambientMix({ ...base, weather: 'clear' }).rain).toBe(0)
        expect(ambientMix({ ...base, weather: 'rain' }).rain).toBeGreaterThan(0.3)
        expect(ambientMix({ ...base, weather: 'storm' }).rain).toBeGreaterThan(ambientMix({ ...base, weather: 'rain' }).rain)
        expect(ambientMix({ ...base, weather: 'storm' }).wind).toBeGreaterThan(ambientMix({ ...base, weather: 'clear' }).wind)
    })
})

describe('clear weather leaves the original rendering untouched', () =>
{
    it('every weather uniform defaults to a value that changes nothing', () =>
    {
        expect(read('sources/Game/View/Materials/SkySphereMaterial.js')).toMatch(/uOvercast: \{ value: 0 \}/)
        expect(read('sources/Game/View/Materials/SkySphereMaterial.js')).toMatch(/uLightning: \{ value: 0 \}/)
        expect(read('sources/Game/View/Materials/TerrainMaterial.js')).toMatch(/uFogBoost: \{ value: 0 \}/)
        expect(read('sources/Game/View/Materials/TerrainMaterial.js')).toMatch(/uWeatherLight: \{ value: 1 \}/)
        expect(read('sources/Game/View/Materials/GrassMaterial.js')).toMatch(/uWeatherLight: \{ value: 1 \}/)
    })

    it('the shaders use those uniforms only as neutral multipliers and offsets', () =>
    {
        expect(read('sources/Game/View/Materials/shaders/partials/getFogColor.glsl')).toMatch(/0\.0025 \+ uFogBoost/)
        expect(read('sources/Game/View/Materials/shaders/terrain/vertex.glsl')).toMatch(/color \*= uWeatherLight;/)
        expect(read('sources/Game/View/Materials/shaders/grass/vertex.glsl')).toMatch(/color \*= uWeatherLight;/)
        const sky = read('sources/Game/View/Materials/shaders/skySphere/vertex.glsl')
        expect(sky).toMatch(/mix\(color, overcastColor, uOvercast \* 0\.85\)/)
        expect(sky).toMatch(/color \+= vec3\(0\.85, 0\.88, 1\.0\) \* uLightning;/)
    })
})
