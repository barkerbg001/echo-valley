// Settings from the pause menu: read back safely, and turned into what the sound engine needs.
import { describe, it, expect } from 'vitest'
import { DEFAULTS, readSettings, audioSettings, describe as words } from '../sources/settingsLogic.js'
import { ORBIT, createOrbit, stepOrbit } from '../sources/Game/State/cameraLogic.js'

describe('reading settings', () =>
{
    it('starts from the defaults, and keeps what was saved', () =>
    {
        expect(readSettings(null)).toEqual(DEFAULTS)
        const saved = readSettings(JSON.stringify({ volume: 0.3, music: 0, invert: true, calm: true, sensitivity: 1.5 }))
        expect(saved).toMatchObject({ volume: 0.3, music: 0, invert: true, calm: true, sensitivity: 1.5, sound: 1 })
    })

    it('ignores nonsense and keeps numbers in range', () =>
    {
        for(const raw of ['not json', '42', '[]', '"x"'])
            expect(readSettings(raw)).toEqual(DEFAULTS)
        const odd = readSettings(JSON.stringify({ volume: 7, sensitivity: -1, music: 'loud', invert: 'yes', calm: 1 }))
        expect(odd.volume).toBe(1)
        expect(odd.sensitivity).toBe(0.4)
        expect(odd.music).toBe(DEFAULTS.music)
        expect(odd.invert).toBe(false)
        expect(odd.calm).toBe(false)
    })

    it('remembers being muted from before there was a menu', () =>
    {
        expect(readSettings(null, '1').muted).toBe(true)
        expect(readSettings(JSON.stringify({ muted: false }), '1').muted).toBe(false) // the menu's choice wins
    })
})

describe('sound', () =>
{
    it('muting silences everything; a slider at zero turns its part off', () =>
    {
        expect(audioSettings({ ...DEFAULTS, muted: true })).toMatchObject({ sound: false, music: false, volume: 0 })
        expect(audioSettings({ ...DEFAULTS, music: 0 })).toMatchObject({ music: false, sound: true, volume: 0.7 })
        expect(audioSettings({ ...DEFAULTS, sound: 0.5 }).soundVolume).toBe(0.5)
    })

    it('labels read naturally', () =>
    {
        expect(words('volume', 0)).toBe('off')
        expect(words('music', 0.45)).toBe('45%')
        expect(words('sensitivity', 0.5)).toBe('gentle')
        expect(words('sensitivity', 1)).toBe('normal')
        expect(words('sensitivity', 1.8)).toBe('quick')
    })
})

describe('the calm camera', () =>
{
    it('does not glide after a flick', () =>
    {
        const orbit = createOrbit(0)
        for(let i = 0; i < 12; i++)
            stepOrbit(orbit, { drag: { x: -10, y: 0, held: true }, calm: true }, 1 / 60)
        const atRelease = orbit.targetTheta
        for(let i = 0; i < 60; i++)
            stepOrbit(orbit, { calm: true }, 1 / 60)
        expect(orbit.targetTheta).toBe(atRelease)
        expect(orbit.theta).toBeCloseTo(atRelease, 3)
        expect(ORBIT.followUp).toBeLessThan(ORBIT.followAcross) // the usual follow is the softer one
    })
})

describe('looking around', () =>
{
    it('follows the mouse by default, and drag to look can be chosen instead', () =>
    {
        expect(DEFAULTS.mouseLook).toBe(true)
        expect(readSettings(JSON.stringify({ mouseLook: false })).mouseLook).toBe(false)
        expect(readSettings(JSON.stringify({ mouseLook: 'no' })).mouseLook).toBe(true)
        // the HUD shows only what matters unless asked to keep every count up
        expect(DEFAULTS.hudAll).toBe(false)
        expect(readSettings(JSON.stringify({ hudAll: true })).hudAll).toBe(true)
        expect(readSettings(JSON.stringify({ hudAll: 1 })).hudAll).toBe(false)
        // control hints show by default and can be turned off in Options
        expect(DEFAULTS.controlHints).toBe(true)
        expect(readSettings(JSON.stringify({ controlHints: false })).controlHints).toBe(false)
        expect(readSettings(JSON.stringify({ controlHints: 'off' })).controlHints).toBe(true)
        // larger text is off unless chosen
        expect(DEFAULTS.bigText).toBe(false)
        expect(readSettings(JSON.stringify({ bigText: true })).bigText).toBe(true)
    })
})
