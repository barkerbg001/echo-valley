// Friends using what the player builds: now and then a friend sitting by the fire gets up, walks to
// a piece near camp and uses it for a while (sits on the bench, tends the planter, stands by the
// lamp after dark, listens to the chime), then goes back to their seat. Lamps draw friends at
// night. Plain JS with no Game imports, so it runs in Node tests.

export const VISIT = {
    every: [14, 30], // seconds between one friend setting off and the next
    stay: [20, 40], // seconds a friend spends at a piece
    reach: 45, // metres from the fire: pieces this close are part of camp life
    watch: 90, // metres: visits only start while the player is this close to camp (to see them)
    most: 3, // friends away from their seats at once
    talk: 30, // metres: a friend arriving this close to the player says something
}

// Where friends go at each piece, in the piece's own space (it faces +z): lx, lz, which way they
// face (relative to the piece), the pose, and for sitting how high the seat is.
export const SEATS = {
    bench: [
        { lx: -0.4, lz: 0.05, face: 0, pose: 'sit', lift: 0.02 },
        { lx: 0.4, lz: 0.05, face: 0, pose: 'sit', lift: 0.02 },
    ],
    planter: [{ lx: 0, lz: 0.95, face: Math.PI, pose: 'interact-right' }],
    lamp: [
        { lx: 0, lz: 1, face: Math.PI, pose: 'idle' },
        { lx: 0, lz: -1, face: 0, pose: 'idle' },
    ],
    chime: [{ lx: 0.2, lz: 1.1, face: Math.PI, pose: 'emote-yes' }],
    fence: [{ lx: 0, lz: 0.55, face: Math.PI, pose: 'idle' }],
    stones: [{ lx: 0, lz: 0.15, face: 0, pose: 'idle' }],
    stool: [{ lx: 0, lz: 0, face: 0, pose: 'sit', lift: -0.14 }],
    table: [
        { lx: 0, lz: 0.9, face: Math.PI, pose: 'interact-right' },
        { lx: 0, lz: -0.9, face: 0, pose: 'interact-left' },
    ],
    cairn: [{ lx: 0, lz: 1, face: Math.PI, pose: 'emote-yes' }],
    arch: [{ lx: 0, lz: 0, face: 0, pose: 'idle' }],
    birdbath: [{ lx: 0, lz: 0.9, face: Math.PI, pose: 'interact-left' }],
    well: [{ lx: 0.2, lz: 1.15, face: Math.PI, pose: 'interact-right' }],
    signpost: [{ lx: 0, lz: 0.8, face: Math.PI, pose: 'idle' }],
    scarecrow: [{ lx: 0, lz: 1.1, face: Math.PI, pose: 'emote-yes' }],
    rug: [
        { lx: -0.4, lz: 0, face: Math.PI / 2, pose: 'sit', lift: -0.5 },
        { lx: 0.4, lz: 0, face: -Math.PI / 2, pose: 'sit', lift: -0.5 },
    ],
    toadstools: [
        { lx: -0.45, lz: 0, face: 0, pose: 'sit', lift: -0.03 },
        { lx: 0.45, lz: 0, face: 0, pose: 'sit', lift: -0.03 },
    ],
    rockpool: [{ lx: 0, lz: 1.05, face: Math.PI, pose: 'interact-left' }],
    woodpile: [{ lx: 0, lz: 0.95, face: Math.PI, pose: 'pick-up' }],
}

// what a friend says on getting there (by piece)
export const ARRIVE_LINES = {
    bench: ['Ahh. A good sit.', 'Best seat in the valley.', 'Room for one more?'],
    planter: ['These need a little water.', 'Coming along nicely.', 'One more bud today!'],
    lamp: ['So warm and glowy.', 'Nice to have a light out here.', 'Moths love it too.'],
    chime: ['Listen…', 'The wind’s singing tonight.', 'Such a pretty sound.'],
    fence: ['Good sturdy fence.', 'Just leaning a moment.', 'Keeps the goats honest.'],
    stones: ['Hop, hop, hop.', 'Don’t fall in!', 'I like a little path.'],
    stool: ['Just for a minute.', 'Ooh, my knees.', 'Perfect perch.'],
    table: ['Who’s hungry?', 'Pass the jam!', 'Nice to sit and natter.'],
    cairn: ['I added one more stone. Don’t tell.', 'Still standing!', 'Steady as the hills.'],
    arch: ['Smell those flowers.', 'Under the arch I go.', 'Lovely spot for a photo.'],
    birdbath: ['A robin was here a minute ago.', 'Fresh water for the birds.', 'Look, a feather!'],
    well: ['Wishing for sunshine.', 'Hellooo down there!', 'Fresh and cold.'],
    signpost: ['Camp, that way. Home.', 'I’d have spelled it differently.', 'Good sturdy sign.'],
    scarecrow: ['Boo! Ha, got you.', 'Evening, Mr. Scarecrow.', 'He never says much.'],
    rug: ['Lovely spot for a picnic.', 'Pass the lemonade.', 'Cloud spotting, anyone?'],
    toadstools: ['Comfier than it looks.', 'I feel like a pixie.', 'Spotty and cosy.'],
    rockpool: ['I saw a little crab!', 'Cool on the toes.', 'The shells are so shiny.'],
    woodpile: ['One more log for the fire.', 'Heave-ho.', 'Stacking it neat.'],
}

/** Where seat `index` of a built piece ({ x, z, turn, piece }) is in the world: { x, z, face, pose, lift }. */
export function seatAt(built, index)
{
    const seat = SEATS[built.piece]?.[index]
    if(!seat)
        return null
    const c = Math.cos(built.turn)
    const s = Math.sin(built.turn)
    // the same turn as three.js's rotation.y: +x goes towards -z
    return {
        x: built.x + seat.lx * c + seat.lz * s,
        z: built.z - seat.lx * s + seat.lz * c,
        face: built.turn + seat.face,
        pose: seat.pose,
        lift: seat.lift ?? 0,
    }
}

/**
 * Who goes where next: `pieces` are the built pieces near camp, `free` the letters of friends
 * sitting by the fire now, `taken` a set of `${pieceId}#${seat}` in use, `night` whether it's dark,
 * `random()` a 0-1 source. Returns { letter, piece, seat } or null.
 */
export function pickVisit(pieces, free, taken, night, random = Math.random)
{
    if(!free.length)
        return null
    const options = []
    for(const piece of pieces)
        for(const [seat] of (SEATS[piece.piece] ?? []).entries())
            if(!taken.has(`${piece.id}#${seat}`))
            {
                // lamps after dark, and benches any time, are the favourites
                const weight = piece.piece === 'lamp' ? (night ? 4 : 0.3) : ['bench', 'table', 'rug', 'toadstools'].includes(piece.piece) ? 2 : 1
                options.push({ piece, seat, weight })
            }
    if(!options.length)
        return null
    let roll = random() * options.reduce((sum, o) => sum + o.weight, 0)
    let pick = options[options.length - 1]
    for(const option of options)
    {
        roll -= option.weight
        if(roll < 0)
        {
            pick = option
            break
        }
    }
    return { letter: free[Math.floor(random() * free.length) % free.length], piece: pick.piece, seat: pick.seat }
}

/** A friend's word on getting to a piece. */
export const arriveLine = (piece, n = 0) => (ARRIVE_LINES[piece] ?? ['How nice.'])[Math.abs(n) % (ARRIVE_LINES[piece]?.length ?? 1)]

/** A number in [min, max) from `random()`. */
export const between = ([min, max], random = Math.random) => min + random() * (max - min)
