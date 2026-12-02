// The echo stone: echoes are spent at camp on upgrades that last for this valley. Each purchase
// costs more than the one before, whatever it is, so the first upgrades come quickly and later ones
// are worth chasing echoes for. Pure: no Game imports, so it runs in Node tests.
import { POWER_DURATION } from './collectiblesLogic.js'

export const UPGRADES = {
    glide: {
        label: 'Longer glide',
        levels: 2,
        about: [
            'Hold jump while falling to glide down slowly.',
            'Glide even further, and drift down more gently.',
        ],
    },
    jump: {
        label: 'Springier jumps',
        levels: 2,
        about: [
            'Jump a little higher, and double jump much higher.',
            'Higher again: reach sky echoes with room to spare, and higher lookout steps.',
        ],
    },
    power: {
        label: 'Longer power-ups',
        levels: 2,
        about: [
            'Power-ups last 25 seconds instead of 20.',
            'Power-ups last 30 seconds.',
        ],
    },
    lantern: {
        label: 'Lantern',
        levels: 1,
        about: [
            'Points the way to the nearest person who still has a favour to ask.',
        ],
    },
}
export const KINDS = Object.keys(UPGRADES)

/** What the 1st, 2nd, 3rd... purchase costs, in echoes. */
export const PRICES = [8, 15, 25, 35, 50, 65, 80]

export const emptyLevels = () => Object.fromEntries(KINDS.map((kind) => [kind, 0]))

export const bought = (levels) => KINDS.reduce((sum, kind) => sum + (levels[kind] ?? 0), 0)

/** The price of the next purchase, or null once everything is bought. */
export function nextPrice(levels)
{
    return PRICES[bought(levels)] ?? null
}

/**
 * Whether `kind` can be bought with `echoes` to spend: { ok, price, reason }.
 * `reason` is 'max' (fully upgraded) or 'short' (not enough echoes).
 */
export function canBuy(levels, kind, echoes)
{
    const price = nextPrice(levels)
    if((levels[kind] ?? 0) >= UPGRADES[kind].levels || price === null)
        return { ok: false, price, reason: 'max' }
    if(echoes < price)
        return { ok: false, price, reason: 'short' }
    return { ok: true, price, reason: null }
}

/** Jump settings with the glide and jump upgrades applied. */
export function upgradeJump(settings, levels)
{
    const out = { ...settings }
    const glide = levels.glide ?? 0
    if(glide > 0)
    {
        // a glide for everyone; a character who already glides glides further, falling slower too
        const glider = settings.glide > 0
        out.glide = glider ? settings.glide * 0.6 : 0.35
        out.glideFall = settings.glideFall * (glider ? 0.7 : 1)
        if(glide > 1)
        {
            out.glide *= 0.6
            out.glideFall *= 0.7
        }
    }
    const jump = levels.jump ?? 0
    out.first = settings.first * (1 + 0.06 * jump)
    out.second = settings.second * (1 + 0.14 * jump)
    return out
}

/** How long a power-up lasts, in seconds. */
export function powerDuration(levels)
{
    return POWER_DURATION + 5 * (levels.power ?? 0)
}
