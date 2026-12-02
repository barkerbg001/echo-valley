// Friends reacting to a thrown mushroom: one that lands right on someone is a bonk (a shake of the
// head and a line in their own voice); one that lands close by is curious (a nod and a line).
// Bonk the same friend again soon and they get a little weary of it. Each friend has their own
// lines; all of them are gentle. Plain JS with no Game imports, so it runs in Node tests.

export const REACT = {
    hit: 1.6, // metres from where it lands: it bonked them
    near: 5, // metres: close enough to notice
    time: 2.2, // seconds the reaction (pose and bubble) lasts
    cooldown: 4, // seconds before the same friend reacts again
    memory: 40, // seconds a bonk is remembered (a second bonk within this is "again")
}

// [bonk, near, again] for each friend
export const LINES = {
    a: ['Ow! The deer never throw things at me.', 'A mushroom! Saves me looking for one.', 'I am going back up my hill.'],
    b: ['Ha! Good shot, friend!', 'Ooh, is that for me? You shouldn’t have!', 'Ha! Okay, okay, you got me twice!'],
    c: ['Hey! That cost me half a second!', 'Mushroom spotted. Skipping it.', 'Is this a speedrun of bonking me?'],
    d: ['Bonk! Ten out of ten, didn’t feel a thing.', 'Throw it harder! I can take it!', 'Again! Again!'],
    e: ['Oof! Nice distance on that throw, mind.', 'That’s a decent long jump for a mushroom.', 'Okay, you’re better at throwing than me.'],
    f: ['Whoa! Didn’t see that in the forecast.', 'Light showers of mushroom, then.', 'Mushrooms again, heavy at times.'],
    g: ['IMPACT DETECTED. Mushroom. Unexpected.', 'SCANNING. Edible: probably.', 'REPEAT IMPACT. Filing a complaint.'],
    h: ['Bzzt! Hover stabilisers wobbling!', 'Mushroom detected below. Hovering over it.', 'Please stop. My gyroscope is dizzy.'],
    i: ['Goodness! I thought it was a woodpecker.', 'Ah, a fine specimen. Not a bird, though.', 'Twice! I’ll put you in my notebook.'],
    j: ['Hey! No throwing things in the park!', 'I’ll let that one go. This time.', 'Right, that’s a warning. A friendly one.'],
    k: ['Oh! Morning to you too!', 'A mushroom! Good for breakfast.', 'I’m awake, I’m awake!'],
    l: ['Uurgh… is that a mushroom? Smells lovely.', 'Mmm. Mushrooms. Better than brains.', 'Brr… you’ll knock my head off.'],
    m: ['Huh! Didn’t hear that one coming.', 'Fresh one. You found it near the trees, I bet.', 'I’m tracking where these come from. You.'],
    n: ['Eek! It came out of the sky like a kite!', 'Ooh, it flew! Almost like a kite.', 'If only it had a string…'],
    o: ['HA! You throw like a feather.', 'GRUT LIKE MUSHROOM.', 'Grut is not hurt. Grut is a little hurt.'],
    p: ['Arr! Cannon fire off the starboard bow!', 'Land ho, a mushroom! Not a sea in sight.', 'Mutiny! I’ll have you walk the plank!'],
    q: ['Ow! No time for this, I’m late!', 'Can’t stop! Lovely mushroom, though!', 'Seriously, I’ve got places to be!'],
    r: ['…I saw it coming. I let it hit me.', '…A ninja is never surprised by a mushroom.', '…You are learning the way of the mushroom.'],
}

const FALLBACK = ['Hey! Watch it!', 'Oh, a mushroom!', 'Not again!']

/** How a friend `distance` metres from where it landed reacts: 'bonk', 'near' or null. */
export function reaction(distance)
{
    if(!(distance >= 0))
        return null
    if(distance <= REACT.hit)
        return 'bonk'
    if(distance <= REACT.near)
        return 'near'
    return null
}

/** Their words: `kind` is 'bonk' or 'near'; `again` says they were bonked a moment ago. */
export function reactionLine(letter, kind, again = false)
{
    const lines = LINES[letter] ?? FALLBACK
    if(kind === 'bonk')
        return again ? lines[2] : lines[0]
    return lines[1]
}

/** The pose they strike: a head-shake for a bonk, a nod for a curious look. */
export const reactionPose = (kind) => (kind === 'bonk' ? 'emote-no' : 'emote-yes')

/**
 * Who reacts to a thing landing at (x, z): the nearest of `people` ({ character, x, z }) within
 * reach, as { person, kind }, or null. A thing lands on one friend at a time; the rest pretend not
 * to have seen.
 */
export function whoReacts(people, x, z)
{
    let best = null
    for(const person of people)
    {
        const d = Math.hypot(person.x - x, person.z - z)
        const kind = reaction(d)
        if(kind && (!best || d < best.d))
            best = { person, kind, d }
    }
    return best && { person: best.person, kind: best.kind }
}
