// Valley moods and moon echoes: night and weather as things the story shapes, not only a clock.
//
// Every valley has one mood that is not right when you arrive: a mist that will not lift, a hush
// where birdsong should be, or grey skies that hang on even on fine days. It lifts a stage at a
// time as friends come home (a third of them, two thirds, everyone), and clears for good on the
// night of the festival. The weather still comes and goes on top of it.
//
// Moon echoes are silvery echoes that only show after dark, so the night has something of its
// own. Anyone who would rather play by day sees them too, once they have the lantern from the
// echo stone.
//
// Plain JS with no Game imports, so it runs in Node tests.
import { unit } from './weatherTimeline.js'

export const MOODS = {
    mist: {
        name: 'The lingering mist',
        label: 'Misty',
        about: 'A mist hangs over the valley and will not lift.',
        lifts: ['The mist is thinning', 'The mist is thinner still', 'Only wisps of mist are left'],
        cleared: 'The mist has lifted: the whole valley shines',
        fog: 0.85,
    },
    hush: {
        name: 'The hush',
        label: 'Hushed',
        about: 'No birds sing in this valley.',
        lifts: ['A bird is singing again', 'More birds are singing', 'The valley is almost full of birdsong'],
        cleared: 'Birdsong fills the valley again',
        hush: 1,
    },
    grey: {
        name: 'The grey skies',
        label: 'Grey skies',
        about: 'Grey cloud hangs over the valley, even on fine days.',
        lifts: ['The cloud is breaking up', 'Blue sky shows through the grey', 'Only a few grey clouds are left'],
        cleared: 'The grey has gone: the sky is clear and blue',
        overcast: 0.62,
    },
}
export const MOOD_KINDS = Object.keys(MOODS)
export const STAGES = 4 // as it was, then lifting at each third of the friends home; gone at the festival

/** The mood of a valley. */
export function moodFor(seed)
{
    return MOOD_KINDS[Math.floor(unit(`${seed}:mood`, 0) * MOOD_KINDS.length)]
}

/**
 * How far the mood has lifted: { stage (0: as it was, up to STAGES: gone), strength (1 down to 0) }.
 * It lifts a stage with each third of the friends home, and is only gone at the festival.
 */
export function moodStage(home, total, festivalDone)
{
    if(festivalDone)
        return { stage: STAGES, strength: 0 }
    const stage = Math.min(STAGES - 1, Math.floor((Math.max(0, home) / Math.max(1, total)) * (STAGES - 1) + 1e-9))
    return { stage, strength: 1 - stage / STAGES }
}

/** The weather with the mood laid over it: a mist thickens the fog, grey skies the cloud. */
export function withMood(weather, kind, strength)
{
    const mood = MOODS[kind] ?? {}
    return {
        ...weather,
        fog: Math.max(weather.fog, (mood.fog ?? 0) * strength),
        overcast: Math.max(weather.overcast, (mood.overcast ?? 0) * strength),
    }
}

/** How loud the birds are, 0 to 1, under a hush of this strength. */
export const birdsong = (kind, strength) => 1 - (MOODS[kind]?.hush ?? 0) * strength

/** What is said when the mood lifts to `stage`. */
export function liftWords(kind, stage)
{
    const mood = MOODS[kind]
    if(!mood || stage <= 0)
        return ''
    return stage >= STAGES ? mood.cleared : mood.lifts[stage - 1]
}

// ---------------------------------------------------------------- moon echoes
export const MOON_CELL = 130 // metres
export const MOON_CHANCE = 0.6

/** The moon echoes in cell (cx, cz): none, or a little ring of three round a spot. */
export function moonEchoesInCell(seed, cx, cz)
{
    const key = `${seed}:moon:${cx}:${cz}`
    if(unit(key, 0) >= MOON_CHANCE)
        return []
    const x0 = (cx + 0.2 + unit(key, 1) * 0.6) * MOON_CELL
    const z0 = (cz + 0.2 + unit(key, 2) * 0.6) * MOON_CELL
    const turn = unit(key, 3) * Math.PI * 2
    return [0, 1, 2].map((i) => ({
        id: `m:${cx}:${cz}:${i}`,
        x: x0 + Math.sin(turn + (i / 3) * Math.PI * 2) * 2.2,
        z: z0 + Math.cos(turn + (i / 3) * Math.PI * 2) * 2.2,
        lift: 1.4,
        high: false,
        moon: true,
    }))
}

/** Every moon echo whose cell lies within `radius` of (x, z). */
export function moonEchoesAround(seed, x, z, radius)
{
    const out = []
    for(let cx = Math.floor((x - radius) / MOON_CELL); cx <= Math.floor((x + radius) / MOON_CELL); cx++)
        for(let cz = Math.floor((z - radius) / MOON_CELL); cz <= Math.floor((z + radius) / MOON_CELL); cz++)
            for(const echo of moonEchoesInCell(seed, cx, cz))
                if(Math.hypot(echo.x - x, echo.z - z) <= radius)
                    out.push(echo)
    return out
}

/** Whether moon echoes show now: after dark, or by day for someone carrying the lantern. */
export const moonOut = (sunHeight, lantern) => sunHeight < -0.02 || lantern > 0
