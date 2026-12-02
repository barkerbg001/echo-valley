// The festival's finale: the night is the sum of everyone who came home. A little after it begins,
// the friends get up from their logs and dance in a ring round the bonfire; then each of them lets
// a paper sky lantern go, one lantern for each friend ("Each lantern is a friend", as an old voice
// says), and the lanterns drift up over the valley until they are out of sight.
//
// Times are seconds since the festival began. Plain JS with no Game imports, so it runs in Node.
import { SEAT_RADIUS } from './campLogic.js'
import { POLE_RADIUS } from './festivalLogic.js'

export const FINALE = {
    danceFrom: 4, // the friends get up...
    danceTo: 18, // ...and sit down again
    step: 1.6, // seconds to walk between the log and the ring
    release: 18, // the lanterns go up as the dance ends
    ring: (SEAT_RADIUS + POLE_RADIUS) / 2, // between the logs and the lantern poles
    turn: 0.42, // radians a second round the ring
    rise: 0.5, // metres a second each lantern climbs: slowly, so they linger over camp
    drift: 0.55, // metres a second the breeze carries it
    fade: [38, 52], // seconds after the release: a lantern fades out between these
}

const smooth = (a, b, t) =>
{
    const x = Math.max(0, Math.min(1, (t - a) / (b - a)))
    return x * x * (3 - 2 * x)
}

/** How far into the dance it is: 0 (sitting), rising to 1 (in the ring), and back to 0. */
export function danceAmount(since)
{
    return smooth(FINALE.danceFrom, FINALE.danceFrom + FINALE.step, since) * (1 - smoothstep01(FINALE.danceTo - FINALE.step, FINALE.danceTo, since))
}
const smoothstep01 = smooth

/**
 * Where friend `index` of `count` is during the dance, from their `seat` ({ x, z, heading }):
 * { x, z, heading, pose }. Out of the dance, it is the seat itself, sitting.
 */
export function dancePlace(camp, seat, index, count, since)
{
    const amount = danceAmount(since)
    if(amount <= 0)
        return { ...seat, pose: 'sit', dancing: false }
    const angle = (index / Math.max(1, count)) * Math.PI * 2 + Math.max(0, since - FINALE.danceFrom) * FINALE.turn
    const ring = { x: camp.x + Math.sin(angle) * FINALE.ring, z: camp.z + Math.cos(angle) * FINALE.ring }
    const x = seat.x + (ring.x - seat.x) * amount
    const z = seat.z + (ring.z - seat.z) * amount
    // round the ring they face the way they are going; getting up and sitting down, the way they walk
    const heading = amount >= 1 ? angle + Math.PI / 2 : Math.atan2(ring.x - seat.x, ring.z - seat.z) + (since > FINALE.danceTo - FINALE.step ? Math.PI : 0)
    // now and then a dancer jumps for joy
    const hop = amount >= 1 && (since * 0.9 + index * 0.77) % 3 < 0.9
    return { x, z, heading, pose: hop ? 'emote-yes' : 'walk', dancing: true }
}

/** Where friend `index`'s sky lantern is, `after` seconds after the release from `from` ({ x, y, z }). */
export function skyLantern(from, index, after)
{
    const wind = 0.6 + (index % 5) * 0.08 // the breeze carries them all roughly the same way
    const wobble = Math.sin(after * 0.8 + index * 1.7) * 0.35
    return {
        x: from.x + Math.sin(wind) * after * FINALE.drift + Math.sin(index * 2.4) * Math.min(after, 6) * 0.3 + wobble,
        y: from.y + 1.6 + after * FINALE.rise + Math.sin(after * 1.1 + index) * 0.15,
        z: from.z + Math.cos(wind) * after * FINALE.drift + Math.cos(index * 2.4) * Math.min(after, 6) * 0.3,
        glow: 1 - smooth(FINALE.fade[0], FINALE.fade[1], after),
    }
}

/** The finale card's scrapbook of the valley: [value, words] pairs, leaving out what never happened. */
export function scrapbook({ friends, echoes, corners, voices, lookouts, lookoutsTotal, spotted, spottedTotal })
{
    const out = [[friends, 'friends at camp, each with a lantern in the sky']]
    out.push([echoes, 'echoes collected'])
    if(corners > 0)
        out.push([corners, corners === 1 ? 'corner made at camp' : 'corners made at camp'])
    if(voices > 0)
        out.push([voices, voices === 1 ? 'remembered voice heard here' : 'remembered voices heard here'])
    if(lookouts > 0)
        out.push([`${lookouts} / ${lookoutsTotal}`, 'sky lookouts climbed'])
    out.push([`${spotted} / ${spottedTotal}`, 'kinds of animal spotted'])
    return out
}
