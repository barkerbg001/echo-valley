// Gamepads: dead zones, walking, looking, new presses and menu steps.
import { describe, it, expect } from 'vitest'
import { deadzone, readPad, lookTurn, menuStep, BUTTONS, LOOK_SPEED } from '../sources/gamepadLogic.js'

const pad = ({ axes = [0, 0, 0, 0], held = [] } = {}) => ({
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })),
})

describe('sticks', () =>
{
    it('ignore a resting stick and still reach full tilt', () =>
    {
        expect(deadzone(0.2)).toBe(0)
        expect(deadzone(-0.25)).toBe(0)
        expect(deadzone(1)).toBe(1)
        expect(deadzone(-1)).toBe(-1)
        expect(deadzone(0.65)).toBeCloseTo(0.5, 5)
    })

    it('left stick walks; d-pad walks too; RB, RT or a stick click runs', () =>
    {
        expect(readPad(pad({ axes: [0, -0.9, 0, 0] })).move).toMatchObject({ forward: true, backward: false, left: false, right: false, run: false })
        expect(readPad(pad({ axes: [0.8, 0.1, 0, 0] })).move).toMatchObject({ right: true, forward: false })
        expect(readPad(pad({ held: [BUTTONS.down] })).move.backward).toBe(true)
        expect(readPad(pad({ held: [BUTTONS.rb] })).move.run).toBe(true)
        expect(readPad(pad({ held: [BUTTONS.rt] })).move.run).toBe(true)
        expect(readPad(pad({ axes: [0.1, -0.1, 0.05, 0] })).move).toMatchObject({ forward: false, backward: false, left: false, right: false })
    })

    it('right stick turns the camera, honouring look speed and invert', () =>
    {
        const { look } = readPad(pad({ axes: [0, 0, 1, 0] }))
        expect(lookTurn(look, 1).theta).toBeCloseTo(-LOOK_SPEED, 5)
        expect(lookTurn(look, 1, { sensitivity: 2 }).theta).toBeCloseTo(-LOOK_SPEED * 2, 5)
        const up = readPad(pad({ axes: [0, 0, 0, -1] })).look
        expect(lookTurn(up, 1).phi).toBeGreaterThan(0)
        expect(lookTurn(up, 1, { invert: true }).phi).toBeLessThan(0)
    })
})

describe('buttons', () =>
{
    it('reports a press once, not for as long as it is held', () =>
    {
        const first = readPad(pad({ held: [BUTTONS.a] }))
        expect([...first.pressedNow]).toEqual(['a'])
        const held = readPad(pad({ held: [BUTTONS.a] }), first.down)
        expect(held.pressedNow.size).toBe(0)
        expect(held.down.has('a')).toBe(true)
    })

    it('moves a menu highlight with the d-pad', () =>
    {
        expect(menuStep(readPad(pad({ held: [BUTTONS.down] })))).toBe(1)
        expect(menuStep(readPad(pad({ held: [BUTTONS.up] })))).toBe(-1)
        expect(menuStep(readPad(pad()))).toBe(0)
    })

    it('copes with no pad at all', () =>
    {
        expect(readPad(null).move.forward).toBe(false)
        expect(readPad(undefined).down.size).toBe(0)
    })
})
