// Camper jobs: every friend who comes home to camp takes on a job there, and each job shows. The
// gatherers fill a basket by the echo stone with echoes for the player; the gardeners grow flower
// beds round the fire; the fire tenders keep it bigger; the lamplighters light lantern posts round
// camp at night; Suki flies a kite over it. At the festival, everyone is thanked for their work.
// Plain JS with no Game imports, so it runs in Node tests.

export const JOBS = {
    gather: { label: 'gathers echoes for the basket', pose: 'pick-up', letters: ['c', 'e', 'f', 'i', 'm', 'q', 'r'] },
    garden: { label: 'grows the flower beds', pose: 'interact-right', letters: ['a', 'b', 'k'] },
    fire: { label: 'keeps the fire fed', pose: 'interact-left', letters: ['d', 'o', 'p'] },
    lamps: { label: 'lights the lanterns at night', pose: 'holding-right', letters: ['g', 'h', 'j', 'l'] },
    kite: { label: 'flies a kite over camp', pose: 'holding-left', letters: ['n'] },
}
export const KINDS = Object.keys(JOBS)

export const BASKET = {
    every: 75, // seconds of play for each gatherer to bring back an echo
    most: 24, // the basket holds this many
}

/** A friend's job, or null. */
export function jobOf(letter)
{
    for(const [kind, job] of Object.entries(JOBS))
        if(job.letters.includes(letter))
            return { kind, ...job }
    return null
}

/** How many friends at camp do each job (`atCamp`: letters, the player excluded). */
export function workers(atCamp)
{
    const out = Object.fromEntries(KINDS.map((kind) => [kind, 0]))
    for(const letter of atCamp)
    {
        const job = jobOf(letter)
        if(job)
            out[job.kind]++
    }
    return out
}

/**
 * The basket after `dt` seconds of play: { echoes, progress } where progress (0 to 1) is how far
 * the next echo is. Gatherers each bring one every `BASKET.every` seconds; a full basket waits.
 */
export function fillBasket(basket, gatherers, dt)
{
    if(gatherers <= 0 || basket.echoes >= BASKET.most)
        return { echoes: Math.min(basket.echoes, BASKET.most), progress: basket.echoes >= BASKET.most ? 0 : basket.progress }
    let progress = basket.progress + (dt * gatherers) / BASKET.every
    let echoes = basket.echoes
    while(progress >= 1 && echoes < BASKET.most)
    {
        progress -= 1
        echoes++
    }
    return { echoes, progress: echoes >= BASKET.most ? 0 : progress }
}

const around = (camp, radius, a) => ({ x: camp.x + Math.sin(a) * radius, z: camp.z + Math.cos(a) * radius })

/**
 * Where the jobs show at camp: the basket beside the echo stone, three flower beds behind the fire
 * (away from the way in), and six lantern posts in a wide ring outside the tents.
 */
export function jobPlaces(camp)
{
    const way = Math.atan2(camp.spawn.x - camp.x, camp.spawn.z - camp.z)
    const toFire = Math.atan2(camp.x - camp.stone.x, camp.z - camp.stone.z)
    return {
        basket: { x: camp.stone.x + Math.sin(toFire) * 1.4 + Math.cos(toFire) * 0.9, z: camp.stone.z + Math.cos(toFire) * 1.4 - Math.sin(toFire) * 0.9 },
        beds: [-0.8, 0, 0.8].map((turn) => around(camp, 7, way + Math.PI + turn)),
        posts: Array.from({ length: 6 }, (_, i) => around(camp, 15.5, way + Math.PI / 6 + (i / 6) * Math.PI * 2)),
    }
}

/** The festival's thanks: who did what, in a few words each. */
export function festivalThanks(atCamp, nameOf)
{
    return atCamp
        .map((letter) => ({ letter, job: jobOf(letter) }))
        .filter(({ job }) => job)
        .map(({ letter, job }) => `${nameOf(letter)} ${job.label}`)
}
