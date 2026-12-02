// Every character has a profile, and each quirk really changes how they play.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PROFILES, LETTERS, BASE, profile, speeds, jumpSettings } from '../sources/Game/characterProfiles.js'
import { JUMP, createJump, pressJump, stepJump } from '../sources/Game/State/jumpLogic.js'
import { createHerd, stepHerd, SPECIES } from '../sources/Game/State/wildlifeLogic.js'
import { createWanderer, stepWanderer, GREET_DISTANCE } from '../sources/Game/State/wanderersLogic.js'

const root = path.resolve(__dirname, '..')
const animationsOf = (letter) =>
{
    const bytes = fs.readFileSync(path.join(root, `public/characters/character-${letter}.glb`))
    const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'))
    return json.animations.map((a) => a.name)
}

/** Jump with `presses` (times in seconds) over flat ground; hold the key down the whole time if `hold`. */
function flight(letter, presses, hold = false)
{
    const settings = jumpSettings(letter, JUMP)
    const jump = createJump()
    let y = 0
    let peak = 0
    let air = 0
    let landings = 0
    const queue = [...presses]
    for(let t = 0; t < 8; t += 1 / 120)
    {
        while(queue.length && queue[0] <= t)
        {
            queue.shift()
            pressJump(jump, settings)
        }
        y = stepJump(jump, y, 0, 1 / 120, settings, hold)
        if(jump.airborne)
            air += 1 / 120
        if(jump.landing)
        {
            landings++
            jump.landing = null
        }
        peak = Math.max(peak, y)
    }
    return { peak, air, landings, y }
}

describe('profiles', () =>
{
    it('there is one profile for every character file, and one file for every profile', () =>
    {
        const files = fs.readdirSync(path.join(root, 'public/characters')).filter((f) => f.endsWith('.glb')).map((f) => f.slice(10, 11))
        expect(LETTERS.sort()).toEqual(files.sort())
    })

    for(const letter of Object.keys(PROFILES))
        it(`${PROFILES[letter].name} is complete and their idle habit is an animation they have`, () =>
        {
            const p = PROFILES[letter]
            expect(p.name.length).toBeGreaterThan(1)
            expect(p.role.length).toBeGreaterThan(1)
            expect(p.bio.length).toBeGreaterThan(20)
            expect(p.traits.length).toBeGreaterThan(0)
            expect(p.jumps).toBeGreaterThanOrEqual(1)
            for(const stat of ['walk', 'run', 'jump'])
                expect(p.stats[stat]).toBeGreaterThan(0.5)
            expect(animationsOf(letter)).toContain(p.idle)
        })

    it('every name is different', () =>
    {
        const names = LETTERS.map((l) => profile(l).name)
        expect(new Set(names).size).toBe(names.length)
    })

    it('an unknown letter falls back to the first character', () =>
    {
        expect(profile('z')).toBe(PROFILES.a)
    })
})

describe('movement quirks', () =>
{
    it('the default character moves at the base speeds', () =>
    {
        expect(speeds('b')).toEqual({ walk: BASE.walk, run: BASE.run })
    })

    it('the speedrunner and the robot run faster; the grandad is slower', () =>
    {
        expect(speeds('c').run).toBeGreaterThan(BASE.run * 1.2)
        expect(speeds('g').run).toBeGreaterThan(BASE.run * 1.4)
        expect(speeds('i').walk).toBeLessThan(BASE.walk)
    })

    it('the storm chaser is faster in storms, the zombie at night, the early riser by day, the pirate in water', () =>
    {
        expect(speeds('f', { stormy: true }).run).toBeGreaterThan(speeds('f', { stormy: false }).run * 1.3)
        expect(speeds('l', { night: true }).walk).toBeGreaterThan(speeds('l', { night: false }).walk * 1.4)
        expect(speeds('k', { night: false }).walk).toBeGreaterThan(speeds('k', { night: true }).walk * 1.2)
        expect(speeds('p', { inWater: true }).walk).toBeGreaterThan(speeds('p', { inWater: false }).walk * 1.4)
    })
})

describe('jump quirks', () =>
{
    it('the ninja can triple jump, going higher than a double jump', () =>
    {
        const double = flight('r', [0, 0.3]).peak
        const triple = flight('r', [0, 0.3, 0.6]).peak
        expect(triple).toBeGreaterThan(double + 0.7)
    })

    it('the overclocked robot has no double jump', () =>
    {
        expect(flight('g', [0, 0.3]).peak).toBeCloseTo(flight('g', [0]).peak, 5)
    })

    it('the hover robot glides: holding jump makes the fall much longer', () =>
    {
        const held = flight('h', [0, 0.3], true).air
        const released = flight('h', [0, 0.3], false).air
        expect(held).toBeGreaterThan(released * 1.8)
    })

    it('a character without a glide falls the same whether jump is held or not', () =>
    {
        expect(flight('b', [0, 0.3], true).air).toBeCloseTo(flight('b', [0, 0.3], false).air, 5)
    })

    it('the crash-test dummy bounces once after a double jump, then lands for real', () =>
    {
        const bumper = flight('d', [0, 0.3])
        const plain = flight('b', [0, 0.3])
        expect(bumper.air).toBeGreaterThan(plain.air + 0.5)
        expect(bumper.landings).toBe(1)
        expect(bumper.y).toBe(0)
    })

    it('the kite flyer jumps just as high but hangs in the air longer', () =>
    {
        const suki = flight('n', [0])
        const kofi = flight('b', [0])
        expect(suki.peak).toBeCloseTo(kofi.peak, 1)
        expect(suki.air).toBeGreaterThan(kofi.air * 1.2)
    })
})

describe('quirks that reach the world', () =>
{
    const deer = () => createHerd({ id: 't', species: 'deer', size: 3, homeX: 0, homeZ: 0, rngSeed: 2 })
    const flat = () => 5

    it('calm characters can walk closer to animals before they run', () =>
    {
        const distance = SPECIES.deer.flee * 0.8 // close enough to scare a deer normally
        const normal = stepHerd(deer(), 1 / 30, { x: 0, z: -distance }, flat)
        const hermit = stepHerd(deer(), 1 / 30, { x: 0, z: -distance, calm: profile('a').quirks.animalCalm }, flat)
        expect(normal.mode).toBe('flee')
        expect(hermit.mode).not.toBe('flee')
    })

    it('a fright makes a herd run even from far away, and it settles once the fright passes', () =>
    {
        const herd = deer()
        herd.panic = 4
        stepHerd(herd, 1 / 30, { x: 0, z: -500 }, flat)
        expect(herd.mode).toBe('flee')
        for(let t = 0; t < 6; t += 1 / 30)
            stepHerd(herd, 1 / 30, { x: 0, z: -500 }, flat)
        expect(herd.mode).not.toBe('flee')
    })

    it('friendly characters get greeted from further away', () =>
    {
        const person = () => createWanderer({ id: 'w', character: 'c', homeX: 0, homeZ: 0, height: 1.8, rngSeed: 4 })
        const distance = GREET_DISTANCE * 1.5
        expect(stepWanderer(person(), 1 / 30, { x: 0, z: distance }, flat).mode).not.toBe('greet')
        expect(stepWanderer(person(), 1 / 30, { x: 0, z: distance, greetRange: profile('b').quirks.greetRange }, flat).mode).toBe('greet')
    })
})
