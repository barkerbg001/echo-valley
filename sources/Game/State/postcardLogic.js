/*
 * Postcards: a seed link that opens on a moment, not just a valley. A postcard carries where the
 * sender stood, how the camera was turned, the time of day, the weather and a short note, so the
 * friend who opens it sees the very view that was framed (sunrise from a sky lookout, say).
 * Everything is in the address: no server, no accounts.
 *
 * Plain logic with no Game imports, so it is tested in Node.
 */
import { ORBIT } from './cameraLogic.js'
import { ORDER } from './weatherTimeline.js'

export const NOTE_LENGTH = 60
const FAR = 1e6 // metres: anything further out than this is nonsense
const clean = (seed) => (typeof seed === 'string' ? seed.trim().slice(0, 40) : '')

/** A note fit to go on a postcard: one line, no control characters, not too long. */
export function cleanNote(note)
{
    if(typeof note !== 'string')
        return ''
    return [...note.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, NOTE_LENGTH).join('').trim()
}

const round = (n, places) => Number(n.toFixed(places))
const wrap = (angle) => ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)

/**
 * The link for a postcard from `seed`, made from the page at `href`. `view` is
 * { x, y, z, theta, phi, distance, day (0 to 1), weather (a kind) }.
 */
export function postcardLink(href, seed, view, note = '')
{
    const url = new URL(href)
    url.search = ''
    url.hash = ''
    url.searchParams.set('seed', clean(seed))
    const parts = [
        round(view.x, 1), round(view.y, 1), round(view.z, 1),
        round(wrap(view.theta), 3), round(view.phi, 3), round(view.distance, 1),
        round(((view.day % 1) + 1) % 1, 3),
        ORDER.includes(view.weather) ? view.weather : '',
    ]
    url.searchParams.set('pc', parts.join('_'))
    const words = cleanNote(note)
    if(words)
        url.searchParams.set('note', words)
    return url.href
}

/**
 * The postcard in an address (`search`), or null when there is none or it cannot be trusted.
 * Camera angles and distance are kept within what the camera allows.
 */
export function readPostcard(search)
{
    const params = new URLSearchParams(search)
    const raw = params.get('pc')
    if(!raw || raw.length > 120)
        return null
    const parts = raw.split('_')
    if(parts.length !== 8)
        return null
    const numbers = parts.slice(0, 7).map((part) => (/^-?\d+(\.\d+)?$/.test(part) ? Number(part) : NaN))
    if(!numbers.every(Number.isFinite))
        return null
    const [x, y, z, theta, phi, distance, day] = numbers
    if(Math.abs(x) > FAR || Math.abs(z) > FAR || Math.abs(y) > 10000)
        return null
    const weather = ORDER.includes(parts[7]) ? parts[7] : null
    return {
        x, y, z,
        theta: wrap(theta),
        phi: Math.min(ORBIT.phiMax, Math.max(ORBIT.phiMin, phi)),
        distance: Math.min(ORBIT.distanceMax, Math.max(ORBIT.distanceMin, distance)),
        day: Math.min(0.999, Math.max(0, day)),
        weather,
        note: cleanNote(params.get('note') ?? ''),
    }
}

/** What goes with a postcard link when it is shared. */
export function postcardText(seed, note)
{
    const words = cleanNote(note)
    const name = `“${clean(seed)}”`
    return words
        ? `A postcard from the valley ${name}: “${words}” Open it to stand where I stood.`
        : `A postcard from the valley ${name}. Open it to stand where I stood.`
}

/** The words on the front of the card: the time of day the view was taken (`day` as in DayCycle). */
export function timeOfDay(day)
{
    // the sun is highest at 0, sets at a quarter of the way round, and rises at three quarters
    const d = ((day % 1) + 1) % 1
    if(d < 0.06 || d >= 0.94)
        return 'at midday'
    if(d < 0.19)
        return 'in the afternoon'
    if(d < 0.31)
        return 'at sunset'
    if(d < 0.69)
        return 'at night'
    if(d < 0.81)
        return 'at sunrise'
    return 'in the morning'
}
