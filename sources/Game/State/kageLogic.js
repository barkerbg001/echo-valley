// Kage and Sensei Moo: a friendly rivalry. Every time you earn a belt at the Moo-Do Dojo a folded
// note turns up pinned to the dojo gate, from Kage (or, if you are playing Kage, from Sensei Moo),
// with a challenge: sneak up on them, race from the waterfall by Kage's hideout to the dojo gate (or
// back), find five stars hidden in and around the hideout, and at black belt, come for tea in the
// hideout's secret cellar. Each challenge won is a lesson towards your next belt. Talk to either of
// them and they boast about the other. Plain JS with no Game imports, so it runs in Node tests.

export const RIVALRY = {
    raceSpeed: 7, // metres a second a race's time allows for, plus its `spare` seconds
    start: 3, // metres from a race's start that starts the clock
    finish: 4, // and from its finish that ends it
    star: 1.1, // metres (across) from a star to pick it up
    starRise: 1.1, // and up or down
}

/** One challenge for each belt after white, in order. */
export const CHALLENGES = [
    { type: 'sneak', title: 'Sneak up', hear: 14, reach: 2.6 },
    { type: 'race', title: 'Waterfall race', from: 'falls', to: 'gate', spare: 14 },
    { type: 'stars', title: 'Five hidden stars', count: 5 },
    { type: 'sneak', title: 'Sneak up again', hear: 18, reach: 2.0 },
    { type: 'race', title: 'Race back', from: 'gate', to: 'falls', spare: 8 },
    { type: 'tea', title: 'Tea in the cellar' },
]

/** Who your rival is: Kage, or Sensei Moo when you are playing Kage. */
export const rivalOf = (playing) => (playing === 'r' ? 'moo' : 'kage')

const NOTES = {
    kage: [
        'Yellow belt? Cute. Bet you cannot sneak up on me. Walk. Do not run. I will hear you run.',
        'Orange belt. The cow says you are quick. Race from my waterfall to her gate. The clock starts at the water.',
        'Green belt. I hid five stars around my woodshed. Some are in rooms a woodshed does not have.',
        'Blue belt. Sneak up on me again. My ears are better now.',
        'Brown belt. From her gate to my waterfall this time. Faster.',
        'Black belt? Then come for tea. You know where my cellar is. Or do you?',
    ],
    moo: [
        'Moo! Little ninja, they say nobody sneaks up on you. Can you sneak up on ME? Walk softly. I have big ears.',
        'Race from your waterfall to my gate. Moo-ve those feet! The clock starts at the water.',
        'While you were out I hid five stars in your woodshed. A ninja should find them easily. Moo-hoo!',
        'Sneak up on me again. My ears have been training too.',
        'From my gate to your waterfall, and faster this time. HI-YAH!',
        'Black belt, ninja! Tea in your secret cellar. I will bring the cake.',
    ],
}

const SIGN = { kage: '— K', moo: '— Sensei Moo' }

/** The note for challenge `index` from `rival`: { text, sign, title, hint }. */
export function noteFor(index, rival)
{
    const challenge = CHALLENGES[index]
    const them = rival === 'moo' ? 'Sensei Moo' : 'Kage'
    const hints = {
        sneak: `Get within ${challenge.reach} metres of ${them} without running within ${challenge.hear} metres.`,
        race: challenge.from === 'falls'
            ? 'Go to the waterfall by Kage’s hideout. The clock starts there; run to the dojo gate.'
            : 'Go to the dojo gate. The clock starts there; run to the waterfall by Kage’s hideout.',
        stars: 'Five stars, in and around Kage’s hideout. Its secrets will help.',
        tea: 'Find your way down to the hideout’s tea cellar.',
    }
    return { text: NOTES[rival][index], sign: SIGN[rival], title: challenge.title, hint: hints[challenge.type] }
}

/** A fresh rivalry: notes read and challenges won. */
export const createRivalry = () => ({ read: 0, won: 0 })

/** The note waiting at the dojo gate for someone wearing belt `beltIndex` (0 white), or -1. */
export function noteWaiting(rivalry, beltIndex)
{
    if(rivalry.read !== rivalry.won || rivalry.read >= CHALLENGES.length)
        return -1
    return rivalry.read < beltIndex ? rivalry.read : -1
}

/** The challenge you are on (a note read, not yet won), or null. */
export function current(rivalry)
{
    return rivalry.read > rivalry.won ? CHALLENGES[rivalry.won] : null
}

/** Whether every challenge is won. */
export const allWon = (rivalry) => rivalry.won >= CHALLENGES.length

/** The progress of a challenge just begun. */
export function startChallenge(challenge)
{
    if(challenge.type === 'stars')
        return { type: 'stars', got: new Array(challenge.count).fill(false) }
    if(challenge.type === 'race')
        return { type: 'race', running: false, deadline: 0 }
    if(challenge.type === 'sneak')
        return { type: 'sneak', heard: false }
    return { type: 'tea' }
}

/** Seconds a race between two points allows. */
export function raceTime(from, to, challenge)
{
    return Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / RIVALRY.raceSpeed + challenge.spare)
}

/**
 * One step of a challenge. `world` is { player: { x, z, y, running, level }, rival: { x, z } or
 * null, points: { falls, gate }, stars: [{ x, z, y }], now }. Changes `progress` and returns what
 * happened, or null: 'won', 'heard', 'ready' (in a sneak, far enough off to try again), 'start' (a
 * race's clock), 'late', or { star: index }.
 */
export function stepChallenge(progress, challenge, world)
{
    const { player } = world
    const far = (p) => Math.hypot(p.x - player.x, p.z - player.z)
    if(challenge.type === 'sneak')
    {
        if(!world.rival)
            return null
        const d = far(world.rival)
        if(progress.heard)
        {
            if(d > challenge.hear * 1.4)
            {
                progress.heard = false
                return 'ready'
            }
            return null
        }
        if(d < challenge.reach)
            return 'won'
        if(d < challenge.hear && player.running)
        {
            progress.heard = true
            return 'heard'
        }
        return null
    }
    if(challenge.type === 'race')
    {
        const from = world.points[challenge.from]
        const to = world.points[challenge.to]
        if(!progress.running)
        {
            if(far(from) < RIVALRY.start)
            {
                progress.running = true
                progress.deadline = world.now + raceTime(from, to, challenge)
                return 'start'
            }
            return null
        }
        if(far(to) < RIVALRY.finish)
            return 'won'
        if(world.now > progress.deadline)
        {
            progress.running = false
            return 'late'
        }
        return null
    }
    if(challenge.type === 'stars')
    {
        for(const [i, star] of world.stars.entries())
            if(!progress.got[i] && far(star) < RIVALRY.star && Math.abs((star.y ?? player.y) - player.y) < RIVALRY.starRise)
            {
                progress.got[i] = true
                return progress.got.every(Boolean) ? 'won' : { star: i }
            }
        return null
    }
    if(challenge.type === 'tea')
        return player.level === 'cellar' ? 'won' : null
    return null
}

/** What one says to the other's credit (or not), by how far the rivalry has come. */
const BOASTS = {
    // Sensei Moo, about Kage
    moo: [
        'That ninja pins notes to MY gate. Polite, I suppose. Sneaky, definitely.',
        'Kage says shouting wastes breath. I say it wins arguments. HI-YAH!',
        'A ninja hides in the bamboo. A karate cow hides nowhere. Much braver.',
        'He calls his house a woodshed. Nobody needs that many trapdoors for firewood.',
        'Tell Kage my calves can count to ten in Japanese. With both hooves.',
    ],
    // Kage, about Sensei Moo
    kage: [
        'She shouts. I whisper. Guess which of us the rabbits trust.',
        'Her dojo has a sign with its name on. Mine says “nothing to see”. Which did you find first?',
        'The cow chops the air. I prefer not to be where the chop lands.',
        'Tell her I bowed. She will not believe you. I bow very quietly.',
        'Her calves are loud. Promising. But loud.',
    ],
    // Sensei Moo, to Kage (when you are playing Kage)
    mooToKage: [
        'Kage! Come to learn real karate at last? Bow at the door. Yes, you have to use the door.',
        'You walk so quietly my calves think you are a ghost. Moo!',
        'Your woodshed has more secrets than firewood, ninja.',
    ],
}

const DRAW = {
    moo: 'Kage and I have agreed it is a draw. He sent me a scroll. I sent him a cake. Moo.',
    kage: 'It is a draw. Do not tell her I said that. She sent a cake. It was very good.',
    mooToKage: 'A draw, ninja! Your scroll is on my wall. Have some more cake.',
}

/** A boast from `speaker` ('moo', 'kage' or 'mooToKage'), the `n`th time; the draw once all is won. */
export function boast(speaker, rivalry, n = 0)
{
    if(allWon(rivalry))
        return DRAW[speaker]
    const lines = BOASTS[speaker]
    return lines[((n % lines.length) + lines.length) % lines.length]
}

/** What the rival says when you win a challenge. */
export function winWords(index, rival)
{
    const kage = [
        'Hm. You walked like a cat. A loud cat, but a cat.',
        'Fast. The cow will be smug about this. Let her.',
        'All five. Even the one in the cellar. I will need new hiding places.',
        'I did not hear you at all. I am pretending I did.',
        'Faster than me? No. Faster than I expected? Yes.',
        'Sit. The tea is hot, and Sensei Moo sent cake. It is a draw, I suppose. Do not tell her.',
    ]
    const moo = [
        'MOO! You made me jump! Very good, very sneaky.',
        'Quick as a calf at dinner time! Osu!',
        'All five! I hid one under the tea table. Moo-hoo!',
        'I heard nothing. Nothing! Most impressive.',
        'HI-YAH! A fine run, ninja.',
        'Tea and cake in a secret cellar. A draw, little ninja. Osu!',
    ]
    return (rival === 'moo' ? moo : kage)[index]
}
