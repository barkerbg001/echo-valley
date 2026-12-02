// Building: the things in the hotbar make camp pieces: a bench from two logs, a
// mushroom lamp, a planter of flowers. B opens build mode; a see-through piece shows where it will
// go (R turns it, Q puts it there), and with empty hands Q near a piece takes it apart again,
// giving back what it was made of. The first of each kind of piece is worth a few echoes, and a
// friend nearby always has something to say. Plain JS with no Game imports, so it runs in Node tests.

import { STACK, SLOTS, addThing } from './inventoryLogic.js'

export const PIECES = {
    bench: { name: 'Bench', needs: { log: 2 }, radius: 0.9, height: 0.55, solid: true, about: 'Somewhere to sit and watch the valley' },
    fence: { name: 'Fence', needs: { log: 1 }, radius: 0.8, height: 0.9, solid: true, about: 'A short run of rail fence' },
    stones: { name: 'Stepping stones', needs: { stone: 2 }, radius: 0.9, height: 0.1, solid: false, about: 'A little path to follow' },
    planter: { name: 'Planter', needs: { stone: 1, flower: 2 }, radius: 0.6, height: 0.7, solid: true, about: 'Flowers in a stone tub' },
    lamp: { name: 'Mushroom lamp', needs: { log: 1, mushroom: 2 }, radius: 0.35, height: 1.3, solid: true, about: 'Glows softly after dark' },
    chime: { name: 'Shell chime', needs: { log: 1, shell: 2 }, radius: 0.35, height: 1.6, solid: true, about: 'Tinkles in the breeze' },
    stool: { name: 'Log stool', needs: { log: 1 }, radius: 0.3, height: 0.4, solid: true, about: 'A seat for one' },
    table: { name: 'Table', needs: { log: 3 }, radius: 0.85, height: 0.8, solid: true, about: 'Somewhere to gather round' },
    cairn: { name: 'Cairn', needs: { stone: 3 }, radius: 0.45, height: 0.9, solid: true, about: 'Stones stacked just so' },
    arch: { name: 'Flower arch', needs: { log: 2, flower: 3 }, radius: 0.9, height: 2.1, solid: false, about: 'Walk under it, through the flowers' },
    birdbath: { name: 'Birdbath', needs: { stone: 3, shell: 1 }, radius: 0.45, height: 0.8, solid: true, about: 'A splash for passing birds' },
    well: { name: 'Well', needs: { stone: 4, log: 1 }, radius: 0.8, height: 1.9, solid: true, about: 'With a little roof and a bucket' },
    signpost: { name: 'Signpost', needs: { log: 1, stone: 1 }, radius: 0.25, height: 1.6, solid: true, about: 'Points the way home' },
    scarecrow: { name: 'Scarecrow', needs: { log: 2, mushroom: 1 }, radius: 0.35, height: 1.9, solid: true, about: 'With a mushroom for a hat' },
    rug: { name: 'Picnic rug', needs: { flower: 3 }, radius: 0.9, height: 0.05, solid: false, about: 'Somewhere to sit on the grass' },
    toadstools: { name: 'Toadstool seats', needs: { mushroom: 3 }, radius: 0.75, height: 0.55, solid: true, about: 'Two big spotted seats' },
    rockpool: { name: 'Rock pool', needs: { stone: 3, shell: 2 }, radius: 0.8, height: 0.3, solid: true, about: 'A tiny pool ringed with stones' },
    woodpile: { name: 'Woodpile', needs: { log: 4 }, radius: 0.7, height: 0.8, solid: true, about: 'Logs stacked for the fire' },
}
export const PIECE_KINDS = Object.keys(PIECES)

export const BUILD = {
    reach: 2.4, // metres in front of the player that a piece goes
    gap: 0.3, // metres kept clear between pieces
    clearFire: 3.2, // metres kept clear round the camp fire
    steep: 0.9, // metres of height difference across a piece that is too steep for it
    dry: 0.15, // ground lower than this is water
    takeReach: 2, // metres from a piece to take it apart
    reward: 3, // echoes for the first of each kind
    turn: Math.PI / 8, // a press of R turns the piece this far
}

/** How many of each kind the hotbar holds: { kind: count }. */
export function counts(inventory)
{
    const out = {}
    for(const slot of inventory.slots)
        if(slot)
            out[slot.kind] = (out[slot.kind] ?? 0) + slot.ids.length
    return out
}

/** Can the hotbar pay for this piece? */
export function canAfford(inventory, piece)
{
    const have = counts(inventory)
    return Object.entries(PIECES[piece]?.needs ?? { none: 1 }).every(([kind, n]) => (have[kind] ?? 0) >= n)
}

/** What's still missing for a piece, in words ('' when nothing): "1 more log". */
export function missing(inventory, piece)
{
    const have = counts(inventory)
    const short = Object.entries(PIECES[piece].needs).filter(([kind, n]) => (have[kind] ?? 0) < n)
    return short.map(([kind, n]) => `${n - (have[kind] ?? 0)} more ${kind}`).join(', ')
}

/**
 * Take what a piece needs out of the hotbar (from the stacks at the end first, so the held one goes
 * last). Returns the things taken ([{ id, kind }]), or null (and takes nothing) when it can't pay.
 */
export function spend(inventory, piece)
{
    if(!canAfford(inventory, piece))
        return null
    const taken = []
    for(const [kind, n] of Object.entries(PIECES[piece].needs))
    {
        let left = n
        for(let i = SLOTS - 1; i >= 0 && left > 0; i--)
        {
            const slot = inventory.slots[i]
            if(slot?.kind !== kind)
                continue
            while(left > 0 && slot.ids.length)
            {
                taken.push({ id: slot.ids.pop(), kind })
                left--
            }
            if(!slot.ids.length)
                inventory.slots[i] = null
        }
    }
    return taken
}

/** Is there room in the hotbar for all of these things? (Checked on a copy.) */
export function roomFor(inventory, things)
{
    const copy = { selected: inventory.selected, slots: inventory.slots.map((slot) => slot && { kind: slot.kind, ids: [...slot.ids] }) }
    return things.every((thing) => addThing(copy, thing) >= 0)
}

/** Where a piece goes: `reach` metres in front of a player at (x, z) facing `rotation`. */
export function buildSpot(x, z, rotation, reach = BUILD.reach)
{
    return { x: x - Math.sin(rotation) * reach, z: z - Math.cos(rotation) * reach }
}

/**
 * Can `piece` go at (x, z)? `ground(x, z)` gives the ground height; `built` is the pieces already
 * there ([{ piece, x, z }]); `fire` the camp fire ({ x, z }). Returns '' when it can, or the reason
 * it can't, in a few words.
 */
export function placeProblem(piece, x, z, ground, built = [], fire = null)
{
    const spec = PIECES[piece]
    if(!spec)
        return 'Nothing to build'
    const r = spec.radius
    const heights = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dz]) => ground(x + dx, z + dz))
    if(heights.some((h) => typeof h !== 'number'))
        return 'Too far away'
    if(heights.some((h) => h < BUILD.dry))
        return 'Not in the water'
    if(Math.max(...heights) - Math.min(...heights) > BUILD.steep)
        return 'Too steep here'
    if(fire && Math.hypot(x - fire.x, z - fire.z) < BUILD.clearFire + r)
        return 'Too close to the fire'
    for(const other of built)
        if(Math.hypot(x - other.x, z - other.z) < r + (PIECES[other.piece]?.radius ?? 0.5) + BUILD.gap)
            return 'Something is in the way'
    return ''
}

/** The nearest built piece within reach of (x, z), or null. */
export function nearestPiece(built, x, z, reach = BUILD.takeReach)
{
    let best = null
    let bestD = reach
    for(const piece of built)
    {
        const d = Math.hypot(piece.x - x, piece.z - z)
        if(d < bestD)
        {
            best = piece
            bestD = d
        }
    }
    return best
}

// what a friend says about a piece just built (by kind; any friend)
export const BUILT_LINES = {
    bench: ['A bench! Save me a seat.', 'Now that’s a proper place to sit.', 'My legs thank you.'],
    fence: ['Very tidy.', 'Keeping the goats in, or out?', 'A fine bit of fencing.'],
    stones: ['Ooh, a little path!', 'I’ll hop across those later.', 'Mind your step!'],
    planter: ['Flowers! It smells lovely.', 'That brightens the place up.', 'Did you plant those yourself?'],
    lamp: ['It’ll glow tonight, won’t it?', 'A mushroom lamp! How cosy.', 'No more stubbed toes after dark.'],
    chime: ['Listen to it tinkle!', 'Shells that sing. Lovely.', 'It sounds like the sea.'],
    stool: ['A stool! Mine?', 'Just the right height.', 'Cosy little seat.'],
    table: ['A table! Supper out here tonight?', 'Now we can all eat together.', 'I’ll bring the bread.'],
    cairn: ['Steady hands, those.', 'It’ll be there a hundred years.', 'Don’t sneeze near it.'],
    arch: ['Oh, how pretty!', 'I feel like a bride walking under that.', 'The bees will love it.'],
    birdbath: ['The birds will be so pleased.', 'Grandpa Ned will want to see this.', 'Splish splash!'],
    well: ['A well! Proper water at last.', 'Make a wish!', 'I can hear it echo.'],
    signpost: ['Now nobody gets lost.', 'Which way’s camp? Oh, that way!', 'Very official.'],
    scarecrow: ['Ha! He looks just like Grut.', 'The crows won’t dare.', 'Nice hat.'],
    rug: ['Picnic time!', 'Shoes off on the rug, please.', 'I’ll bring the sandwiches.'],
    toadstools: ['Giant mushrooms! Can I sit on one?', 'Like something out of a story.', 'Spotty seats!'],
    rockpool: ['A little pool! Any fish?', 'Look at the shells shine.', 'Paddling pool for the frogs.'],
    woodpile: ['That’ll keep the fire going.', 'Neatly stacked!', 'Winter’s sorted.'],
}

/** A friend's line about a piece; `n` picks one (the build count, say). */
export const builtLine = (piece, n = 0) => (BUILT_LINES[piece] ?? ['How lovely!'])[Math.abs(n) % (BUILT_LINES[piece]?.length ?? 1)]

/** A recipe in words: "2 logs", "1 stone, 2 flowers". */
export function recipeText(piece)
{
    const plural = { log: 'logs', stone: 'stones', flower: 'flowers', mushroom: 'mushrooms', shell: 'shells' }
    return Object.entries(PIECES[piece].needs).map(([kind, n]) => `${n} ${n === 1 ? kind : plural[kind] ?? `${kind}s`}`).join(', ')
}

/** Pieces read back from a save, anything odd dropped. */
export function readBuilt(saved, isKind)
{
    if(!Array.isArray(saved))
        return []
    return saved.filter((p) => p && PIECES[p.piece] && typeof p.id === 'string' && Number.isFinite(p.x) && Number.isFinite(p.z))
        .map((p) => ({
            id: p.id,
            piece: p.piece,
            x: p.x,
            z: p.z,
            turn: Number.isFinite(p.turn) ? p.turn : 0,
            made: Array.isArray(p.made) ? p.made.filter((t) => t && typeof t.id === 'string' && isKind(t.kind)).slice(0, STACK) : [],
        }))
}
