// Remembered voices: lore in the echoes. The echo stone keeps what was said near it, and long ago
// the valley's first campers said a great deal. A few of those voices are scattered round every
// valley as pale echoes; walk into one to hear it. There are 40, in five chapters, and each valley
// holds 8 of them (at least one from every chapter), so hearing them all takes several valleys.
// What you have heard is kept in this browser for every valley; which voices a valley still holds
// is kept per seed. Plain JS with no Game imports, so it runs in Node tests.
import { unit } from './weatherTimeline.js'

export const CHAPTERS = [
    {
        id: 'fire',
        title: 'The first fire',
        lines: [
            'We walked three days to find a valley with nobody in it. Then we lit a fire, and it had somebody in it.',
            'Mum says the tree by the fire was here first, so it gets the best seat.',
            'Logs are for sitting on. Not for throwing. Logs are for sitting on.',
            'Nobody owned the meadow. We just agreed to leave the flowers where they were.',
            'The first song anyone sang here had no words. Everyone knew it anyway.',
            'Put the tents in a ring, so nobody’s door faces away from the fire.',
            'The fish here don’t bite. They come up to look at you, then go back down.',
            'Somebody tripped over the very first log we put down. We kept the log. We kept them, too.',
        ],
    },
    {
        id: 'stone',
        title: 'The echo stone',
        lines: [
            'The stone was in the meadow before we were. It hums if you stand close and say nothing.',
            'Shout near the stone and the hills shout back. Whisper, and it keeps the whisper.',
            'An echo is something said kindly that didn’t want to end yet.',
            'When the little ones laughed, the stone glowed blue for an hour.',
            'We carved the bands round it so we’d know where to put our hands.',
            'Bring it echoes and it gives a little back: a spring in your step. That’s the deal.',
            'Gold echoes float higher because they were happier. That’s what Gran said, anyway.',
            'The stone remembers every voice. They just need gathering up again.',
        ],
    },
    {
        id: 'quiet',
        title: 'The long quiet',
        lines: [
            'One autumn the fire burned low, and nobody noticed, because everyone was busy.',
            'The grass went grey from the edges in, like a picture left in a sunny window.',
            'We stopped meeting at the fire. Then we stopped meeting at all.',
            'It wasn’t a storm. It was lots of little “maybe tomorrow”s.',
            'The birds were the last to go. They waited a long time.',
            'With no voices to keep, the stone went still, and the echoes drifted off into the grass.',
            'I left a lantern by the fire, just in case. I hope somebody finds it lit.',
            'Colour comes back where people come back. Remember that, whoever you are.',
        ],
    },
    {
        id: 'ways',
        title: 'Their own ways',
        lines: [
            'Some went up into the hills to be alone, and found they liked the deer better than us. Fair.',
            'The big one went into the rocks and dug himself a den. He snores. The whole hill purrs.',
            'The robots kept to the low ground, fanning each other in the heat, waiting for orders.',
            'The captain swore he would sail away. He never found a sea big enough, so he stayed.',
            'Everyone took something with them: a worry, a lost thing, a job half done.',
            'Don’t ask them for anything. Ask what they need. Then they’ll come.',
            'They aren’t far. They never were. They’re waiting for somebody to go first.',
            'If you find one of us, sit a while. The way back is easier with company.',
        ],
    },
    {
        id: 'lanterns',
        title: 'Lanterns',
        lines: [
            'When the last of us came home, we hung lanterns round the fire and stayed up all night.',
            'The festival isn’t for anything. That’s what it’s for.',
            'We set the floating stones so the little ones could see the whole valley at once.',
            'From up on a lookout you can see every fire in the valley. There used to be just the one.',
            'Each lantern is a friend. Count them, and you’ll know who’s still out there.',
            'After the festival, the echoes go up like sparks and come back down as morning.',
            'One day somebody new will light the fire. I hope they bring friends.',
            'If you can hear this, the stone kept us. Thank you for listening.',
        ],
    },
]

export const TOTAL = CHAPTERS.reduce((n, chapter) => n + chapter.lines.length, 0)
export const PER_VALLEY = 8
export const LIFT = 1.3 // metres above the ground (or the lookout) a voice floats
export const WILD = { near: 60, far: 240, apart: 50, clear: 12, tries: 300 }

/** Every voice's id: `chapter:index`. */
export const ALL = CHAPTERS.flatMap((chapter) => chapter.lines.map((_, i) => `${chapter.id}:${i}`))

/** A voice by id: { id, chapter, title, index, text, of } or null. */
export function voice(id)
{
    const [chapterId, n] = String(id).split(':')
    const chapter = CHAPTERS.find((c) => c.id === chapterId)
    const index = Number(n)
    if(!chapter || !Number.isInteger(index) || !(index >= 0 && index < chapter.lines.length))
        return null
    return { id: `${chapter.id}:${index}`, chapter: chapter.id, title: chapter.title, index, text: chapter.lines[index], of: chapter.lines.length }
}

/** Which 8 voices a valley holds: one from every chapter, then the rest from anywhere. */
export function voicesFor(seed)
{
    const key = `${seed}:voices`
    let n = 0
    const r = () => unit(key, n++)
    const picked = CHAPTERS.map((chapter) => `${chapter.id}:${Math.floor(r() * chapter.lines.length)}`)
    const rest = ALL.filter((id) => !picked.includes(id))
    while(picked.length < PER_VALLEY && rest.length)
        picked.push(...rest.splice(Math.floor(r() * rest.length), 1))
    // mixed up, so the cave doesn't always hold the first chapter
    for(let i = picked.length - 1; i > 0; i--)
    {
        const j = Math.floor(r() * (i + 1))
        ;[picked[i], picked[j]] = [picked[j], picked[i]]
    }
    return picked
}

/**
 * Where a valley's voices wait, each { slot, id, x, z, y?, lift, where }: one in the middle of
 * Grut's den, one on each sky lookout (beside its lookout stone; `y` is the height to float at),
 * and the rest out in the valley, on dry, gentle ground away from camp and from each other.
 */
export function voicePlaces(seed, camp, elevation, { cave = null, lookouts = [], avoid = [] } = {})
{
    const ids = voicesFor(seed)
    const spots = []
    if(cave)
    {
        // in the middle of Grut's den, over the rug
        const den = cave.cells?.find((c) => c.kind === 'den')
        const rug = den && cave.props?.find((p) => p.cell === den.id && p.what === 'rug')
        if(rug)
            spots.push({ x: rug.x, z: rug.z, y: den.floor + LIFT, where: 'cave' })
        else
            spots.push({ x: cave.x, z: cave.z, y: cave.y + LIFT, where: 'cave' })
    }
    for(const lookout of lookouts)
    {
        const isle = lookout.isle
        spots.push({ x: isle.x + 1.9, z: isle.z + 0.6, y: isle.top + LIFT, where: 'lookout' })
    }

    const blocked = [
        { x: camp.x, z: camp.z, gap: 40 },
        ...avoid,
        ...(cave ? [{ x: cave.x, z: cave.z, gap: 14 }, ...(cave.middle ? [{ ...cave.middle, gap: 20 }] : [])] : []),
        ...lookouts.flatMap((l) => [{ ...l.foot, gap: 8 }, { x: l.isle.x, z: l.isle.z, gap: 10 }]),
    ]
    // the rest out in the valley (usually 3: more if there is no cave or fewer lookouts)
    let n = 0
    const r = () => unit(`${seed}:voice-spots`, n++)
    for(let t = 0; t < WILD.tries && spots.length < PER_VALLEY; t++)
    {
        const a = r() * Math.PI * 2
        const d = WILD.near + r() * (WILD.far - WILD.near)
        const x = camp.x + Math.sin(a) * d
        const z = camp.z + Math.cos(a) * d
        const y = elevation(x, z)
        if(!(y > 0.8))
            continue // in or by the water
        const slope = Math.max(Math.abs(elevation(x + 2, z) - elevation(x - 2, z)), Math.abs(elevation(x, z + 2) - elevation(x, z - 2))) / 4
        if(slope > 0.45)
            continue
        if(blocked.some((b) => Math.hypot(b.x - x, b.z - z) < (b.gap ?? WILD.clear)))
            continue
        if(spots.some((s) => s.where === 'wild' && Math.hypot(s.x - x, s.z - z) < WILD.apart))
            continue
        spots.push({ x, z, where: 'wild' })
    }

    return spots.slice(0, ids.length).map((spot, i) => ({ slot: `v:${i}`, id: ids[i], lift: LIFT, ...spot }))
}

/** Progress for the journal: per chapter, which lines are heard, and the totals. */
export function journal(heard)
{
    const set = new Set(heard)
    const chapters = CHAPTERS.map((chapter) =>
    {
        const lines = chapter.lines.map((text, i) => ({ id: `${chapter.id}:${i}`, text, heard: set.has(`${chapter.id}:${i}`) }))
        const count = lines.filter((line) => line.heard).length
        return { id: chapter.id, title: chapter.title, lines, count, whole: count === lines.length }
    })
    return { chapters, count: chapters.reduce((n, c) => n + c.count, 0), total: TOTAL }
}

/** The words for where the voices still waiting in a valley are, e.g. "in Grut's cave and on 2 lookouts". */
export function stillWaiting(places, taken)
{
    const left = places.filter((place) => !taken.has(place.slot))
    const parts = []
    if(left.some((p) => p.where === 'cave'))
        parts.push('in Grut’s cave')
    const high = left.filter((p) => p.where === 'lookout').length
    if(high)
        parts.push(high === 1 ? 'on a sky lookout' : `on ${high} sky lookouts`)
    const wild = left.filter((p) => p.where === 'wild').length
    if(wild)
        parts.push(wild === 1 ? 'out in the valley' : `${wild} out in the valley`)
    return { count: left.length, words: parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '') }
}
