// Friends using built pieces: where they stand or sit, who goes where, and their words.
import { describe, it, expect } from 'vitest'
import { SEATS, seatAt, pickVisit, arriveLine, between, VISIT } from '../sources/Game/State/visitLogic.js'
import { PIECE_KINDS } from '../sources/Game/State/buildLogic.js'

const seq = (...values) => { let i = 0; return () => values[i++ % values.length] }

describe('visits', () =>
{
    it('every kind of piece has somewhere to be, and a word on arriving', () =>
    {
        for(const piece of PIECE_KINDS)
        {
            expect(SEATS[piece]?.length).toBeGreaterThan(0)
            expect(arriveLine(piece)).toBeTruthy()
        }
        expect(SEATS.bench).toHaveLength(2) // a bench seats two
    })

    it('puts the seats where the piece is turned', () =>
    {
        const straight = seatAt({ piece: 'lamp', x: 10, z: 10, turn: 0 }, 0)
        expect(straight.x).toBeCloseTo(10, 5)
        expect(straight.z).toBeCloseTo(11, 5) // in front (+z)
        expect(straight.face).toBeCloseTo(Math.PI, 5) // facing the lamp
        const turned = seatAt({ piece: 'lamp', x: 10, z: 10, turn: Math.PI / 2 }, 0)
        expect(turned.x).toBeCloseTo(11, 5) // a quarter turn swings the front round to +x
        expect(turned.z).toBeCloseTo(10, 5)
        const bench = seatAt({ piece: 'bench', x: 0, z: 0, turn: 0 }, 1)
        expect(bench.pose).toBe('sit')
        expect(Math.abs(bench.lift)).toBeLessThan(0.1) // the sit pose already sits at bench height
        expect(seatAt({ piece: 'bench', x: 0, z: 0, turn: 0 }, 5)).toBe(null)
    })

    it('picks a free seat for a free friend, never one already taken', () =>
    {
        const pieces = [{ id: 'b', piece: 'bench', x: 0, z: 0, turn: 0 }]
        const visit = pickVisit(pieces, ['a', 'k'], new Set(['b#0']), false, seq(0.1, 0.6))
        expect(visit.piece.id).toBe('b')
        expect(visit.seat).toBe(1)
        expect(visit.letter).toBe('k')
        expect(pickVisit(pieces, ['a'], new Set(['b#0', 'b#1']), false)).toBe(null)
        expect(pickVisit(pieces, [], new Set(), false)).toBe(null)
        expect(pickVisit([], ['a'], new Set(), false)).toBe(null)
    })

    it('draws friends to the lamps after dark', () =>
    {
        const pieces = [{ id: 'l', piece: 'lamp', x: 0, z: 0, turn: 0 }, { id: 'f', piece: 'fence', x: 5, z: 0, turn: 0 }]
        let lampsAtNight = 0
        let lampsByDay = 0
        for(let i = 0; i < 200; i++)
        {
            const r = (i + 0.5) / 200
            if(pickVisit(pieces, ['a'], new Set(), true, () => r).piece.id === 'l') lampsAtNight++
            if(pickVisit(pieces, ['a'], new Set(), false, () => r).piece.id === 'l') lampsByDay++
        }
        expect(lampsAtNight).toBeGreaterThan(lampsByDay * 2)
    })

    it('waits a while between visits, and stays a while', () =>
    {
        expect(between(VISIT.every, () => 0)).toBe(VISIT.every[0])
        expect(between(VISIT.stay, () => 0.999)).toBeLessThan(VISIT.stay[1])
    })
})
