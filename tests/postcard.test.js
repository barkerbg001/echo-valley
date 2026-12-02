// Postcards: a link that opens on the view the sender framed, and never trusts what it cannot.
import { describe, it, expect } from 'vitest'
import { ORBIT } from '../sources/Game/State/cameraLogic.js'
import { NOTE_LENGTH, cleanNote, postcardLink, readPostcard, postcardText, timeOfDay } from '../sources/Game/State/postcardLogic.js'

const view = { x: -132.456, y: 41.23, z: 88.07, theta: 7.5, phi: 1.1, distance: 9.27, day: 0.7712, weather: 'rain' }
const page = 'https://example.com/echo-valley/?seed=old&debug=1#debug'

describe('a postcard link', () =>
{
    it('carries the seed, the view, the time, the weather and the note, and nothing else', () =>
    {
        const link = postcardLink(page, ' moss run ', view, '  Sunrise   from the\nhigh steps! ')
        const url = new URL(link)
        expect(url.hash).toBe('')
        expect([...url.searchParams.keys()]).toEqual(['seed', 'pc', 'note'])
        expect(url.searchParams.get('seed')).toBe('moss run')
        const card = readPostcard(url.search)
        expect(card.x).toBeCloseTo(-132.5, 5)
        expect(card.y).toBeCloseTo(41.2, 5)
        expect(card.z).toBeCloseTo(88.1, 5)
        expect(card.theta).toBeCloseTo(7.5 - Math.PI * 2, 2)
        expect(card.phi).toBeCloseTo(1.1, 5)
        expect(card.distance).toBeCloseTo(9.3, 5)
        expect(card.day).toBeCloseTo(0.771, 5)
        expect(card.weather).toBe('rain')
        expect(card.note).toBe('Sunrise from the high steps!')
    })

    it('leaves out an empty note and an unknown weather', () =>
    {
        const url = new URL(postcardLink(page, 'p', { ...view, weather: 'snow' }, '   '))
        expect(url.searchParams.has('note')).toBe(false)
        expect(readPostcard(url.search).weather).toBe(null)
    })

    it('keeps notes to one short line', () =>
    {
        expect(cleanNote('a'.repeat(200))).toHaveLength(NOTE_LENGTH)
        expect(cleanNote('two\u0000lines\u2028here')).toBe('two lines here')
        expect(cleanNote(42)).toBe('')
        // emoji are not cut in half
        expect([...cleanNote('\u{1F338}'.repeat(80))]).toHaveLength(NOTE_LENGTH)
    })
})

describe('reading a postcard', () =>
{
    it('there is none without one', () =>
    {
        expect(readPostcard('?seed=p')).toBe(null)
        expect(readPostcard('')).toBe(null)
    })

    it('ignores anything broken or absurd', () =>
    {
        for(const pc of ['1_2_3', '1_2_3_4_5_6_7_rain_extra', 'a_2_3_4_5_6_0.5_', '1_2_3_4_5_6_Infinity_', '9999999_2_3_4_5_6_0.5_', '1_2_3_4_5_6_1e3_', `${'1'.repeat(130)}`])
            expect(readPostcard(`?pc=${pc}`), pc).toBe(null)
    })

    it('keeps the camera within what it allows and the time within a day', () =>
    {
        const card = readPostcard('?pc=0_0_0_-1_9_99_3_clear')
        expect(card.theta).toBeCloseTo(Math.PI * 2 - 1, 5)
        expect(card.phi).toBe(ORBIT.phiMax)
        expect(card.distance).toBe(ORBIT.distanceMax)
        expect(card.day).toBeLessThan(1)
        expect(readPostcard('?pc=0_0_0_0_0_0_0_').phi).toBe(ORBIT.phiMin)
    })
})

describe('the words', () =>
{
    it('the text to share mentions the valley and the note', () =>
    {
        expect(postcardText('p', 'Look!')).toBe('A postcard from the valley “p”: “Look!” Open it to stand where I stood.')
        expect(postcardText('p', '')).toBe('A postcard from the valley “p”. Open it to stand where I stood.')
    })

    it('names the time of day as the sun shows it', () =>
    {
        expect(timeOfDay(0)).toBe('at midday')
        expect(timeOfDay(0.25)).toBe('at sunset')
        expect(timeOfDay(0.5)).toBe('at night')
        expect(timeOfDay(0.75)).toBe('at sunrise')
        expect(timeOfDay(0.87)).toBe('in the morning')
        expect(timeOfDay(1.12)).toBe('in the afternoon')
    })
})
