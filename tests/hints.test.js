// First steps: one control hint at a time, in a set order, until every one has been tried.
import { describe, it, expect } from 'vitest'
import { nextHint, HINT_ORDER } from '../sources/hintsLogic.js'

describe('control hints', () =>
{
    it('teach walking first, then looking, jumping and zooming', () =>
    {
        expect(HINT_ORDER).toEqual(['walk', 'look', 'jump', 'zoom'])
        expect(nextHint(new Set())).toBe('walk')
        expect(nextHint(new Set(['walk']))).toBe('look')
        expect(nextHint(new Set(['walk', 'look']))).toBe('jump')
    })

    it('skip a control already tried early, and finish once all are', () =>
    {
        // jumping before being told to: no jump hint later
        expect(nextHint(new Set(['jump', 'walk']))).toBe('look')
        expect(nextHint(new Set(['walk', 'look', 'jump']))).toBe('zoom')
        expect(nextHint(new Set(HINT_ORDER))).toBe(null)
    })
})
