// Building camp pieces from the hotbar: recipes, paying, placing, taking apart.
import { describe, it, expect } from 'vitest'
import { PIECES, PIECE_KINDS, BUILD, counts, canAfford, missing, spend, roomFor, buildSpot, placeProblem, nearestPiece, builtLine, recipeText, readBuilt } from '../sources/Game/State/buildLogic.js'
import { emptyInventory, addThing, STACK } from '../sources/Game/State/inventoryLogic.js'

const stock = (items) =>
{
    const inv = emptyInventory()
    let n = 0
    for(const [kind, count] of Object.entries(items))
        for(let i = 0; i < count; i++)
            addThing(inv, { id: `${kind}-${n++}`, kind })
    return inv
}
const flat = () => 2

describe('recipes', () =>
{
    it('every piece is made of found things, in amounts the hotbar can hold', () =>
    {
        expect(PIECE_KINDS.length).toBeGreaterThanOrEqual(18)
        for(const piece of PIECE_KINDS)
        {
            const needs = Object.entries(PIECES[piece].needs)
            expect(needs.length).toBeGreaterThan(0)
            for(const [kind, n] of needs)
            {
                expect(['stone', 'log', 'flower', 'mushroom', 'shell']).toContain(kind)
                expect(n).toBeLessThanOrEqual(STACK)
            }
            expect(builtLine(piece)).toBeTruthy()
        }
        expect(recipeText('planter')).toBe('1 stone, 2 flowers')
        expect(recipeText('bench')).toBe('2 logs')
        expect(recipeText('well')).toBe('4 stones, 1 log')
        expect(PIECES.arch.solid).toBe(false) // walk under it
        expect(PIECES.rug.solid).toBe(false) // walk on it
        expect(recipeText('toadstools')).toBe('3 mushrooms')
    })

    it('knows what the hotbar can pay for, and what is missing', () =>
    {
        const inv = stock({ log: 1, mushroom: 2 })
        expect(counts(inv)).toEqual({ log: 1, mushroom: 2 })
        expect(canAfford(inv, 'lamp')).toBe(true)
        expect(canAfford(inv, 'bench')).toBe(false)
        expect(missing(inv, 'bench')).toBe('1 more log')
        expect(missing(inv, 'lamp')).toBe('')
        expect(canAfford(inv, 'nonsense')).toBe(false)
    })

    it('spends exactly what a piece needs, or nothing when it can’t pay', () =>
    {
        const inv = stock({ log: 3, flower: 2, stone: 1 })
        const taken = spend(inv, 'planter')
        expect(taken.map((t) => t.kind).sort()).toEqual(['flower', 'flower', 'stone'])
        expect(counts(inv)).toEqual({ log: 3 })
        expect(spend(inv, 'planter')).toBe(null)
        expect(counts(inv)).toEqual({ log: 3 })
        spend(inv, 'bench')
        expect(counts(inv)).toEqual({ log: 1 })
    })

    it('checks there is room before giving a piece’s things back', () =>
    {
        const full = stock({ stone: 9, log: 9, flower: 9, mushroom: 9, shell: 9 })
        expect(roomFor(full, [{ id: 'x', kind: 'log' }])).toBe(false)
        const some = stock({ log: 8 })
        expect(roomFor(some, [{ id: 'a', kind: 'log' }, { id: 'b', kind: 'log' }])).toBe(true) // the second starts a new stack
        expect(counts(some)).toEqual({ log: 8 }) // checked on a copy
    })
})

describe('placing', () =>
{
    it('goes a couple of metres in front of the player', () =>
    {
        const spot = buildSpot(10, 10, 0)
        expect(spot.x).toBeCloseTo(10, 5)
        expect(spot.z).toBeCloseTo(10 - BUILD.reach, 5)
    })

    it('needs dry, gentle ground, clear of the fire and of other pieces', () =>
    {
        expect(placeProblem('bench', 0, 0, flat)).toBe('')
        expect(placeProblem('bench', 0, 0, () => -1)).toBe('Not in the water')
        expect(placeProblem('bench', 0, 0, (x) => 5 + x * 2)).toBe('Too steep here')
        expect(placeProblem('bench', 0, 0, () => undefined)).toBe('Too far away')
        expect(placeProblem('bench', 1, 0, flat, [], { x: 0, z: 0 })).toBe('Too close to the fire')
        expect(placeProblem('bench', 0, 0, flat, [{ piece: 'fence', x: 1, z: 0 }])).toBe('Something is in the way')
        expect(placeProblem('bench', 0, 0, flat, [{ piece: 'fence', x: 4, z: 0 }])).toBe('')
        expect(placeProblem('rocket', 0, 0, flat)).toBe('Nothing to build')
    })

    it('finds the piece to take apart', () =>
    {
        const built = [{ id: 'a', piece: 'bench', x: 0, z: 0 }, { id: 'b', piece: 'lamp', x: 1.2, z: 0 }]
        expect(nearestPiece(built, 1, 0).id).toBe('b')
        expect(nearestPiece(built, 30, 0)).toBe(null)
    })

    it('reads saved pieces back, dropping anything odd', () =>
    {
        const isKind = (k) => k === 'log'
        const read = readBuilt([{ id: 'a', piece: 'bench', x: 1, z: 2, turn: 0.5, made: [{ id: 'l1', kind: 'log' }, { id: 7 }] }, { id: 'b', piece: 'castle', x: 0, z: 0 }, null], isKind)
        expect(read).toEqual([{ id: 'a', piece: 'bench', x: 1, z: 2, turn: 0.5, made: [{ id: 'l1', kind: 'log' }] }])
        expect(readBuilt('junk', isKind)).toEqual([])
    })
})
