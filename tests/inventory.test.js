// The hotbar: five slots of stacks, the selected one held in the hands.
import { describe, it, expect } from 'vitest'
import { SLOTS, STACK, emptyInventory, hasRoom, addThing, held, takeHeld, select, cycle, total, readInventory } from '../sources/Game/State/inventoryLogic.js'

const thing = (n, kind = 'stone') => ({ id: `${kind}-${n}`, kind })
const isKind = (kind) => ['stone', 'log', 'flower', 'mushroom', 'shell'].includes(kind)

describe('hotbar', () =>
{
    it('has five empty slots, the first selected', () =>
    {
        const inv = emptyInventory()
        expect(inv.slots).toHaveLength(SLOTS)
        expect(SLOTS).toBe(5)
        expect(inv.selected).toBe(0)
        expect(held(inv)).toBe(null)
        expect(total(inv)).toBe(0)
    })

    it('stacks a kind together, up to nine, then starts another stack', () =>
    {
        const inv = emptyInventory()
        for(let i = 0; i < STACK; i++)
            expect(addThing(inv, thing(i))).toBe(0)
        expect(addThing(inv, thing(99))).toBe(1)
        expect(inv.slots[0].ids).toHaveLength(9)
        expect(inv.slots[1].ids).toEqual(['stone-99'])
    })

    it('puts a new kind in the selected slot when it is empty, else the first empty one', () =>
    {
        const inv = emptyInventory()
        select(inv, 3)
        expect(addThing(inv, thing(1, 'mushroom'))).toBe(3)
        expect(addThing(inv, thing(1, 'shell'))).toBe(0)
        expect(addThing(inv, thing(2, 'mushroom'))).toBe(3)
        expect(inv.selected).toBe(3) // picking up never moves the selection
    })

    it('holds the top of the selected stack, and setting it down takes one', () =>
    {
        const inv = emptyInventory()
        addThing(inv, thing(1, 'log'))
        addThing(inv, thing(2, 'log'))
        expect(held(inv)).toEqual({ id: 'log-2', kind: 'log' })
        expect(takeHeld(inv)).toEqual({ id: 'log-2', kind: 'log' })
        expect(takeHeld(inv)).toEqual({ id: 'log-1', kind: 'log' })
        expect(inv.slots[0]).toBe(null)
        expect(takeHeld(inv)).toBe(null)
    })

    it('says when it is full', () =>
    {
        const inv = emptyInventory()
        const kinds = ['stone', 'log', 'flower', 'mushroom', 'shell']
        for(const kind of kinds)
            for(let i = 0; i < STACK; i++)
                addThing(inv, thing(i, kind))
        expect(hasRoom(inv, 'stone')).toBe(false)
        expect(addThing(inv, thing(50))).toBe(-1)
        takeHeld(inv)
        expect(hasRoom(inv, 'stone')).toBe(true)
        expect(hasRoom(inv, 'log')).toBe(false)
    })

    it('cycles round with the wheel and jumps with the number keys', () =>
    {
        const inv = emptyInventory()
        expect(cycle(inv, 1)).toBe(1)
        expect(cycle(inv, -3)).toBe(0)
        expect(cycle(inv, -1)).toBe(4)
        expect(cycle(inv, 1)).toBe(0)
        expect(select(inv, 2)).toBe(2)
    })

    it('reads a save back, dropping anything odd, and takes in an old save’s carried thing', () =>
    {
        const inv = readInventory({ selected: 2, slots: [{ kind: 'stone', ids: ['a', 'b'] }, { kind: 'lava', ids: ['c'] }, { kind: 'log', ids: ['a', 7, 'd'] }, null, null, { kind: 'shell', ids: ['z'] }] }, isKind)
        expect(inv.slots[0].ids).toEqual(['a', 'b'])
        expect(inv.slots[1]).toBe(null)
        expect(inv.slots[2].ids).toEqual(['d']) // 'a' is already in slot 1; 7 is not an id
        expect(inv.slots).toHaveLength(SLOTS)
        expect(inv.selected).toBe(2)
        const old = readInventory(null, isKind, { id: 'm1', kind: 'mushroom' })
        expect(held(old)).toEqual({ id: 'm1', kind: 'mushroom' })
        expect(readInventory('junk', isKind).slots.every((slot) => slot === null)).toBe(true)
    })
})
