// Toasts: a message becomes a card with a title and a line, and stays long enough to read.
import { describe, it, expect } from 'vitest'
import { TOASTS, splitMessage, duration } from '../sources/toastLogic.js'

describe('a message as a card', () =>
{
    it('splits where the sentence breaks', () =>
    {
        expect(splitMessage('Favour for Grut: find the cave')).toEqual({ title: 'Favour for Grut', detail: 'Find the cave' })
        expect(splitMessage('You found Grut’s cave! A cosy den')).toEqual({ title: 'You found Grut’s cave!', detail: 'A cosy den' })
        expect(splitMessage('This is your camp. Follow the smoke')).toEqual({ title: 'This is your camp', detail: 'Follow the smoke' })
        expect(splitMessage('Sky echo! 12 collected')).toEqual({ title: 'Sky echo!', detail: '12 collected' })
    })

    it('keeps a short message whole, and a late break in the title', () =>
    {
        expect(splitMessage('Back at camp')).toEqual({ title: 'Back at camp', detail: '' })
        const long = 'The camera follows your mouse while it is over the valley: just move it'
        expect(splitMessage(long)).toEqual({ title: long, detail: '' })
    })

    it('takes a title and detail as they are', () =>
    {
        expect(splitMessage({ title: ' New corner ', detail: 'Stone circle' })).toEqual({ title: 'New corner', detail: 'Stone circle' })
        expect(splitMessage(undefined)).toEqual({ title: '', detail: '' })
    })

    it('stays longer for more words, within limits', () =>
    {
        expect(duration({ title: 'Hi', detail: '' })).toBeGreaterThanOrEqual(TOASTS.least)
        expect(duration({ title: 'a'.repeat(40), detail: 'b'.repeat(40) })).toBeGreaterThan(duration({ title: 'Hi', detail: '' }))
        expect(duration({ title: 'a'.repeat(900), detail: '' })).toBe(TOASTS.longest)
    })
})
