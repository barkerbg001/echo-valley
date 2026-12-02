// Phase 4: the player is a Kenney Blocky Character with the animations the game uses.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '..')
const dir = path.join(root, 'public/characters')
const LETTERS = 'abcdefghijklmnopqr'.split('')

/** The JSON chunk of a binary glTF file. */
function gltfJson(file)
{
    const bytes = fs.readFileSync(file)
    expect(bytes.toString('ascii', 0, 4)).toBe('glTF')
    const length = bytes.readUInt32LE(12)
    return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'))
}

describe('player characters', () =>
{
    for(const letter of LETTERS)
        it(`character ${letter.toUpperCase()} has its model, texture and the idle, walk and sprint animations`, () =>
        {
            const json = gltfJson(path.join(dir, `character-${letter}.glb`))
            const animations = json.animations.map((a) => a.name)
            for(const name of ['idle', 'walk', 'sprint'])
                expect(animations).toContain(name)
            for(const image of json.images)
                expect(fs.existsSync(path.join(dir, image.uri))).toBe(true)
        })

    it('the game offers exactly the characters that are present', () =>
    {
        const source = fs.readFileSync(path.join(root, 'sources/Game/View/Player.js'), 'utf8')
        expect(source).toMatch(/CHARACTERS = 'abcdefghijklmnopqr'/)
        const files = fs.readdirSync(dir).filter((f) => f.endsWith('.glb'))
        expect(files.length).toBe(LETTERS.length)
    })

    it('ships with Kenney\'s CC0 licence', () =>
    {
        const licence = fs.readFileSync(path.join(dir, 'License.txt'), 'utf8')
        expect(licence).toMatch(/Blocky Characters/)
        expect(licence).toMatch(/Creative Commons Zero, CC0/)
    })

    it('the car is gone from the game', () =>
    {
        expect(fs.existsSync(path.join(root, 'public/player'))).toBe(false)
        const view = fs.readFileSync(path.join(root, 'sources/Game/View/Player.js'), 'utf8')
        expect(view).not.toMatch(/vehicle-racer/)
    })

    it('moves at walking and running pace', () =>
    {
        const profiles = fs.readFileSync(path.join(root, 'sources/Game/characterProfiles.js'), 'utf8')
        expect(profiles).toMatch(/BASE = \{ walk: 4\.5, run: 9/)
    })
})
