// Who each of the 18 Blocky Characters is: a name, a role, a short bio, how they move, and the
// quirk that makes them play differently. Plain data plus small helpers, with no Game imports, so
// it runs in Node tests. The letters match public/characters/character-<letter>.glb.

/**
 * Stats are multipliers on the defaults (walk 4.5 m/s, run 9 m/s, a 1.3 m jump). `jumps` is how
 * many jumps before landing. `quirks` switches on special behaviour; `idle` is the animation the
 * character fidgets with after standing still for a while.
 */
export const PROFILES = {
    a: {
        name: 'Old Tam',
        role: 'Hermit',
        bio: 'Has lived in the hills so long the deer think he is part of the scenery.',
        stats: { walk: 0.9, run: 0.85, jump: 0.9 },
        jumps: 2,
        quirks: { animalCalm: 0.3 },
        traits: ['Animals barely notice him: they let him walk right up'],
        idle: 'emote-yes',
    },
    b: {
        name: 'Kofi',
        role: 'Friendly neighbour',
        bio: 'Knows everyone in the valley by name, and everyone knows his laugh.',
        stats: { walk: 1, run: 1, jump: 1 },
        jumps: 2,
        quirks: { greetRange: 2.2, wavesBack: true },
        traits: ['People greet him from twice as far away', 'Always waves back'],
        idle: 'emote-yes',
    },
    c: {
        name: 'Dex',
        role: 'Speedrunner',
        bio: 'Treats the valley like a level and is always going for a personal best.',
        stats: { walk: 1, run: 1.25, jump: 1 },
        jumps: 2,
        quirks: { doubleTapWindow: 0.5 },
        traits: ['Runs 25% faster', 'Double-tap to run is easier to hit'],
        idle: 'interact-right',
    },
    d: {
        name: 'Bumper',
        role: 'Crash-test dummy',
        bio: 'Built to fall over. Has never once been hurt, and is a little smug about it.',
        stats: { walk: 0.95, run: 1, jump: 1.1 },
        jumps: 2,
        quirks: { bounce: 0.6 },
        traits: ['Bounces back up after a double jump lands'],
        idle: 'emote-no',
    },
    e: {
        name: 'Maya',
        role: 'Long jumper',
        bio: 'Trained on the valley floor, where nobody minds you landing in the grass.',
        stats: { walk: 1, run: 1.05, jump: 1 },
        jumps: 2,
        quirks: { airDash: 1.9 },
        traits: ['The double jump lunges forward almost twice as fast'],
        idle: 'emote-yes',
    },
    f: {
        name: 'Zuri',
        role: 'Storm chaser',
        bio: 'Checks the sky before breakfast and heads straight for the darkest cloud.',
        stats: { walk: 1, run: 1, jump: 1 },
        jumps: 2,
        quirks: { stormSpeed: 1.4 },
        traits: ['40% faster in rain and storms'],
        idle: 'pick-up',
    },
    g: {
        name: 'Unit R-7',
        role: 'Overclocked robot',
        bio: 'Every setting turned up to eleven, except the ones for jumping.',
        stats: { walk: 1.05, run: 1.5, jump: 0.85 },
        jumps: 1,
        quirks: {},
        traits: ['Runs half again as fast', 'No double jump'],
        idle: 'emote-no',
    },
    h: {
        name: 'Unit H-3',
        role: 'Hover robot',
        bio: 'Its jump jets were meant for warehouses. It prefers hills.',
        stats: { walk: 0.95, run: 1, jump: 1 },
        jumps: 2,
        quirks: { glide: 0.15 },
        traits: ['Hold jump while falling to hover down slowly'],
        idle: 'interact-left',
    },
    i: {
        name: 'Grandpa Ned',
        role: 'Retired birdwatcher',
        bio: 'Slow on his feet, but he has seen every animal in the valley at least twice.',
        stats: { walk: 0.8, run: 0.75, jump: 0.8 },
        jumps: 2,
        quirks: { spotRange: 2 },
        traits: ['Spots wildlife from twice as far', 'Sits down for a rest when you stop'],
        idle: 'sit',
    },
    j: {
        name: 'Officer Reyes',
        role: 'Park ranger on patrol',
        bio: 'Keeps the peace in the valley, mostly by being calm about everything.',
        stats: { walk: 1, run: 1.05, jump: 1 },
        jumps: 2,
        quirks: { animalCalm: 0.7, greetRange: 1.5 },
        traits: ['Animals stay calmer around him', 'People greet him from further away'],
        idle: 'emote-no',
    },
    k: {
        name: 'Bram',
        role: 'Early riser',
        bio: 'Up with the sun, asleep by dusk, and quickest when the light is good.',
        stats: { walk: 1, run: 1, jump: 1 },
        jumps: 2,
        quirks: { daySpeed: 1.25 },
        traits: ['25% faster in daylight'],
        idle: 'interact-right',
    },
    l: {
        name: 'Mr. Graves',
        role: 'Night-shift zombie',
        bio: 'Still wears the suit to work. Only really wakes up after dark.',
        stats: { walk: 0.85, run: 0.9, jump: 0.9 },
        jumps: 2,
        quirks: { nightSpeed: 1.45 },
        traits: ['Shuffles by day, nearly half again as fast at night'],
        idle: 'emote-no',
    },
    m: {
        name: 'Rowan',
        role: 'Tracker',
        bio: 'Reads the grass like a map and can tell a goat track from a deer track at a glance.',
        stats: { walk: 1.05, run: 1, jump: 1 },
        jumps: 2,
        quirks: { spotRange: 1.6, animalCalm: 0.75 },
        traits: ['Spots wildlife from further away', 'Animals are a little calmer around him'],
        idle: 'pick-up',
    },
    n: {
        name: 'Suki',
        role: 'Kite flyer',
        bio: 'Light as the kites she makes; the wind seems to lift her when she jumps.',
        stats: { walk: 1, run: 1, jump: 1 },
        jumps: 2,
        quirks: { featherlight: 0.6 },
        traits: ['Floaty jumps: falls more gently and hangs in the air'],
        idle: 'emote-yes',
    },
    o: {
        name: 'Grut',
        role: 'Orc wrestler',
        bio: 'Gentle at heart, but when he lands from a big jump the whole hillside knows.',
        stats: { walk: 0.95, run: 1.1, jump: 0.9 },
        jumps: 2,
        quirks: { groundPound: 30 },
        traits: ['A double-jump landing shakes the ground and scatters animals nearby'],
        idle: 'attack-melee-right',
    },
    p: {
        name: 'Captain Saltbeard',
        role: 'Landlocked pirate',
        bio: 'Lost his ship, kept the coat, and still heads for the water whenever he can.',
        stats: { walk: 1, run: 1, jump: 0.95 },
        jumps: 2,
        quirks: { seaLegs: 1.5 },
        traits: ['50% faster wading through lakes'],
        idle: 'holding-right',
    },
    q: {
        name: 'Marcus',
        role: 'Always in a hurry',
        bio: 'Has a meeting on the other side of the valley. He has always had a meeting.',
        stats: { walk: 1.4, run: 1.1, jump: 0.8 },
        jumps: 2,
        quirks: {},
        traits: ['Walks as fast as some people run', 'Lower jumps'],
        idle: 'holding-left',
    },
    r: {
        name: 'Kage',
        role: 'Ninja',
        bio: 'Moves without a sound. The rabbits only notice when it is far too late.',
        stats: { walk: 1.05, run: 1.1, jump: 1.05 },
        jumps: 3,
        quirks: { animalCalm: 0.6 },
        traits: ['Triple jump', 'Quiet steps: animals notice later'],
        idle: 'attack-kick-right',
    },
}

export const LETTERS = Object.keys(PROFILES)

export const BASE = { walk: 4.5, run: 9, doubleTapWindow: 0.3 }

export function profile(letter)
{
    return PROFILES[letter] ?? PROFILES.a
}

/**
 * The walk and run speeds for a character right now. `context` says what the world is like:
 * { night: bool, stormy: bool, inWater: bool }.
 */
export function speeds(letter, context = {})
{
    const p = profile(letter)
    const q = p.quirks
    let factor = 1
    if(q.stormSpeed && context.stormy)
        factor *= q.stormSpeed
    if(q.nightSpeed && context.night)
        factor *= q.nightSpeed
    if(q.daySpeed && !context.night)
        factor *= q.daySpeed
    if(q.seaLegs && context.inWater)
        factor *= q.seaLegs
    return { walk: BASE.walk * p.stats.walk * factor, run: BASE.run * p.stats.run * factor }
}

/** Jump settings for a character, in the form jumpLogic.js takes. */
export function jumpSettings(letter, defaults)
{
    const p = profile(letter)
    const q = p.quirks
    const lift = Math.sqrt(p.stats.jump) // height goes with the square of take-off speed
    const gravity = defaults.gravity * (q.featherlight ?? 1)
    const weightless = Math.sqrt(q.featherlight ?? 1) // keep the same height under lighter gravity
    return {
        ...defaults,
        gravity,
        first: defaults.first * lift * weightless,
        second: defaults.second * lift * weightless,
        max: p.jumps,
        glide: q.glide ?? 0,
        bounce: q.bounce ?? 0,
    }
}

/** The two robots hover: they float a little off the ground, legs hanging still, bobbing gently. */
export const HOVER = { lift: 0.4, bob: 0.06, speed: 2.4 }
export const hovers = (letter) => letter === 'g' || letter === 'h'

/**
 * A clip for a hovering character: the same, without the legs (and without the walk's bounce),
 * so they glide rather than stride. Clips are three.js AnimationClips; returns a new one.
 */
export function hoverClip(clip)
{
    const tracks = clip.tracks.filter((track) => !track.name.startsWith('leg-') && track.name !== 'root.position')
    return new clip.constructor(clip.name, clip.duration, tracks)
}
