// Save files: packing only the game's own keys, and reading a file back safely.
import { describe, it, expect } from 'vitest'
import { packSaves, unpackSaves, valleysIn, FORMAT } from '../sources/saveFileLogic.js'

const entries = [
    ['echo-valley:favours:p', '{"atCamp":["b"]}'],
    ['echo-valley:place:p', '{"x":1,"z":2}'],
    ['echo-valley:echoes:moss', '["e:0:0:0"]'],
    ['echo-valley:settings', '{"volume":0.5}'],
    ['someone-else:thing', 'keep out'],
]

describe('save files', () =>
{
    it('packs only the game’s own keys, and reads them back the same', () =>
    {
        const text = packSaves(entries, new Date('2026-12-01T10:00:00Z'))
        const file = JSON.parse(text)
        expect(file.format).toBe(FORMAT)
        expect(Object.keys(file.saves)).not.toContain('someone-else:thing')
        const back = unpackSaves(text)
        expect(back.entries).toEqual(entries.slice(0, 4))
        expect(back.saved).toBe('2026-12-01T10:00:00.000Z')
        expect(valleysIn(back.entries)).toBe(2)
    })

    it('turns away anything that is not a save file, in plain words', () =>
    {
        expect(unpackSaves('not json').error).toMatch(/not an Echo Valley save file/)
        expect(unpackSaves('{"format":"other","saves":{}}').error).toMatch(/not an Echo Valley save file/)
        expect(unpackSaves(JSON.stringify({ format: FORMAT, version: 99, saves: { 'echo-valley:a': '1' } })).error).toMatch(/newer version/)
        expect(unpackSaves(JSON.stringify({ format: FORMAT, version: 1, saves: { 'other:a': '1' } })).error).toMatch(/no valleys/)
    })

    it('ignores foreign keys and non-text values inside a save file', () =>
    {
        const text = JSON.stringify({ format: FORMAT, version: 1, saves: { 'echo-valley:place:p': '{}', 'evil:key': 'x', 'echo-valley:bad': 42 } })
        expect(unpackSaves(text).entries).toEqual([['echo-valley:place:p', '{}']])
    })
})
