// Knacks: some friends, once you have helped them, teach you their own way of getting about,
// so making friends is how you reach new ground (a ninja's extra leap opens the higher lookout
// steps, a kite glide carries you off them). Each lasts for this valley, like the echo stone's
// upgrades. You cannot learn your own character's knack: you cannot do yourself a favour.
// Plain JS with no Game imports, so it runs in Node tests.

export const KNACKS = {
    r: { name: 'Ninja\'s leap', about: 'one more jump in the air', effect: { extraJumps: 1 } },
    e: { name: 'Long jump', about: 'mid-air jumps carry you further forward', effect: { airDash: 1.5 } },
    n: { name: 'Kite glide', about: 'hold jump while falling to glide', effect: { glide: true } },
    c: { name: 'Quick feet', about: 'you run a little faster', effect: { run: 1.12 } },
    i: { name: 'Quiet steps', about: 'animals let you come much closer', effect: { animalCalm: 0.5 } },
    m: { name: 'Echo sense', about: 'echoes close by drift to you', effect: { magnet: 5 } },
    p: { name: 'Sea legs', about: 'you move faster through water', effect: { seaLegs: 1.4 } },
}
export const TEACHERS = Object.keys(KNACKS)

/** The glide a knack gives a character who cannot glide yet (the same as the echo stone's first glide). */
export const KNACK_GLIDE = 0.35

/** The knacks learned from the friends helped (`helped`: letters), never the player's own. */
export function knacksFor(helped, player)
{
    return TEACHERS.filter((letter) => letter !== player && helped.includes(letter)).map((letter) => ({ letter, ...KNACKS[letter] }))
}

/** What the knacks learned add up to. */
export function knackEffects(knacks)
{
    const out = { extraJumps: 0, airDash: 0, glide: false, run: 1, animalCalm: 1, magnet: 0, seaLegs: 1 }
    for(const { effect } of knacks)
    {
        if(effect.extraJumps)
            out.extraJumps += effect.extraJumps
        if(effect.airDash)
            out.airDash = Math.max(out.airDash, effect.airDash)
        if(effect.glide)
            out.glide = true
        if(effect.run)
            out.run *= effect.run
        if(effect.animalCalm)
            out.animalCalm = Math.min(out.animalCalm, effect.animalCalm)
        if(effect.magnet)
            out.magnet = Math.max(out.magnet, effect.magnet)
        if(effect.seaLegs)
            out.seaLegs = Math.max(out.seaLegs, effect.seaLegs)
    }
    return out
}

/** Jump settings with the knacks' jumps added: an extra jump in the air, and a glide for anyone without one. */
export function knackJump(settings, effects)
{
    return {
        ...settings,
        max: settings.max + effects.extraJumps,
        glide: effects.glide && !(settings.glide > 0) ? KNACK_GLIDE : settings.glide,
    }
}
