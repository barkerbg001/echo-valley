// Campers chatting: friends sitting by the fire now and then talk to each other, and the player
// overhears them. Some pairs have their own exchanges; otherwise one says something in character
// and the other answers. Lines can notice the night, the rain, the festival and the player (by
// the name of the character being played). Plain JS with no Game imports, so it runs in Node tests.
import { unit } from './weatherTimeline.js'

/** Each character's own lines: things they say, and how they answer someone. */
export const VOICES = {
    a: { says: ['The deer came right up to my door this morning.', 'Quiet out here. I like quiet.', 'This fire is the warmest I have been in years.'], replies: ['Hm. Fair enough.', 'Is that so.', 'Takes all sorts.'] },
    b: { says: ['Has everyone met everyone? I can do introductions!', 'Best evening of the week, this.', 'I saved a seat for you. Well, for whoever.'], replies: ['Ha! Love that.', 'Tell me more!', 'You always say the best things.'] },
    c: { says: ['I got round the lake in under a minute today.', 'Bet I can beat the sunrise to the top of the hill.', 'Sitting still is the hardest race there is.'], replies: ['Okay, but how fast?', 'Race you to it.', 'Cool. Anyway, about my time...'] },
    d: { says: ['I fell off the high steps three times. Personal best.', 'Nothing hurts if you bounce.', 'Has anyone tried rolling down the big hill? Highly recommend.'], replies: ['Did you fall over doing it?', 'Sounds like a good tumble.', 'I would have bounced.'] },
    e: { says: ['I nearly cleared the whole meadow in one jump.', 'Running starts are everything.', 'One day I will jump the river. Not today.'], replies: ['How far was that, would you say?', 'Did you take a run-up?', 'Nice. I would have jumped it.'] },
    f: { says: ['There is a storm coming. I can smell it.', 'Clear skies are a bit boring, honestly.', 'Lightning over the far hills last night. Beautiful.'], replies: ['Was it raining at the time?', 'Wild. I love it.', 'Bring on the weather.'] },
    g: { says: ['BOOT COMPLETE. MOOD: EXCELLENT.', 'My fans are spinning. That means I am happy.', 'I have calculated the perfect marshmallow.'], replies: ['ACKNOWLEDGED.', 'PROCESSING... DELIGHTFUL.', 'LOGGED FOR LATER.'] },
    h: { says: ['I hovered over the pond today. Very gently.', 'Hills are better than warehouses. Much better.', 'The stars are nicer from up high.'], replies: ['How lovely.', 'I would like to see that.', 'Noted, softly.'] },
    i: { says: ['I saw a goat on the high ridge. Third time this week.', 'The rabbits are nesting by the lake again.', 'Keep still and the valley comes to you.'], replies: ['A fine sight, I am sure.', 'Hm, the birds would agree.', 'Patience pays, you know.'] },
    j: { says: ['All quiet on my rounds. Just how I like it.', 'Remember: leave the meadows as you found them.', 'Lovely evening for a patrol.'], replies: ['Good to hear.', 'Noted, thank you.', 'Keep it calm, keep it kind.'] },
    k: { says: ['Early night for me. Big sunrise tomorrow.', 'The best light is just after dawn.', 'I have been up since before the birds.'], replies: ['Mm, as long as it is not past my bedtime.', 'Lovely. Early start, though?', 'I will hear all about it at sunrise.'] },
    l: { says: ['Ah, night. Finally I can think.', 'Day shift? Never heard of it.', 'The moon makes a very good desk lamp.'], replies: ['Fascinating. Truly.', 'I shall consider it after dark.', 'Hmm, very good.'] },
    m: { says: ['Fresh deer tracks by the stream. Going north.', 'Something big walked past the cave last night.', 'Every path in this valley has a story.'], replies: ['Which way did it go?', 'Show me the tracks tomorrow.', 'I will keep an eye out.'] },
    n: { says: ['Perfect wind for a kite today.', 'I lost a kite to the lookouts. It looked happy up there.', 'If I jump just right, the breeze takes me.'], replies: ['Ooh, did it fly?', 'That sounds lovely and breezy.', 'Let us go and find the wind!'] },
    o: { says: ['Grut sat on a log. Log is fine. Mostly.', 'Gentle landings are hard when you are Grut.', 'Grut likes the fire. Fire likes Grut.'], replies: ['Grut agrees.', 'Hmm. Grut thinks so too.', 'Ha! Good one, small friend.'] },
    p: { says: ['Arr, no sea here, but that lake will do.', 'I once sailed through a storm with only a spoon.', 'A good crew is a good camp, I say.'], replies: ['Aye, that it is.', 'Arr, well said.', 'Reminds me of a voyage...'] },
    q: { says: ['I am late for something. I am always late for something.', 'Five minutes by the fire, then I really must go.', 'Has anyone seen my diary? I have a meeting with it.'], replies: ['Sorry, must dash. Go on, though.', 'Quickly, quickly, what then?', 'I will put it in the diary.'] },
    r: { says: ['...', 'I was here the whole time.', 'The rabbits still have not noticed me.'], replies: ['...nod.', 'Quietly agreed.', 'Hm.'] },
}

/** Exchanges between particular friends, used whenever both are at camp. */
export const PAIRS = [
    ['d', 'o', [['o', 'Small metal friend. Grut will throw you. For fun.'], ['d', 'Oh, yes please! Aim for the soft grass.'], ['o', 'Grut always aims for the soft grass.']]],
    ['c', 'q', [['c', 'Race you to the far side of the valley.'], ['q', 'Can not, I have a meeting over there.'], ['c', 'So you are going anyway! Ready, set...']]],
    ['g', 'h', [['g', 'H-3. YOUR FANS ARE QUIET TONIGHT.'], ['h', 'I am trying a calmer setting, R-7.'], ['g', 'FASCINATING. I WILL TRY IT. ... TOO CALM.']]],
    ['k', 'l', [['k', 'Morning, Mr. Graves! Well, nearly.'], ['l', 'Goodnight, Bram. Well, nearly.'], ['k', 'Same time tomorrow, then.']]],
    ['i', 'm', [['m', 'Fresh goat tracks on the ridge, Ned.'], ['i', 'Three of them, I reckon. A mother and two kids.'], ['m', 'How could you possibly know that?'], ['i', 'I saw them. I was sitting very still.']]],
    ['f', 'n', [['n', 'Zuri, is the wind good tomorrow?'], ['f', 'Better than good. There is a storm coming.'], ['n', 'Then my kite and I will be ready.']]],
    ['e', 'r', [['e', 'Kage, how do you jump without a sound?'], ['r', '...practice.'], ['e', 'Teach me sometime?'], ['r', 'You would hear me coming.']]],
    ['p', 'f', [['p', 'Arr, Zuri, ever been at sea in a storm?'], ['f', 'No, but I would love to.'], ['p', 'Bring a spare coat. And a spare ship.']]],
    ['a', 'b', [['b', 'Tam! You came to the fire!'], ['a', 'Only for a bit.'], ['b', 'That is what you said last night!'], ['a', 'Hm. Pass the bread.']]],
    ['j', 'd', [['j', 'Bumper, please stop rolling down the hill.'], ['d', 'But I bounce at the bottom.'], ['j', '...Fair point. Carry on, carefully.']]],
]

/** Lines that notice the moment: the night, the rain, the festival, and you. */
export const MOMENTS = {
    night: ['Look at all those stars.', 'The fire is best at night.', 'Hear the crickets?'],
    rain: ['Good thing we have tents.', 'Rain on the tent roof is my favourite sound.', 'The meadows will be greener for this.'],
    festival: ['Everyone is home! Festival tonight!', 'Lanterns are up. I can not wait for dark.'],
    player: ['{player} helped me too, you know.', 'Did you see {player} out on the lookouts?', 'We would not all be here without {player}.'],
}

const fill = (text, player) => text.replaceAll('{player}', player)

/**
 * A conversation between friends at camp (`atCamp`: letters, settled by the fire), or null when
 * fewer than two are there. `roll` is a seed for this one (the same roll gives the same talk);
 * `moment` is { night, rain, festival }; `player` is the played character's name.
 * Returns { who: [a, b], lines: [{ who, text }] }.
 */
export function pickChat(atCamp, roll, moment = {}, player = 'you')
{
    if(atCamp.length < 2)
        return null
    const r = (n) => unit(`${roll}`, n)
    const pairs = PAIRS.filter(([a, b]) => atCamp.includes(a) && atCamp.includes(b))
    // a friends' own exchange, most of the time when there is one
    if(pairs.length && r(0) < 0.55)
    {
        const [a, b, lines] = pairs[Math.floor(r(1) * pairs.length)]
        return { who: [a, b], lines: lines.map(([who, text]) => ({ who, text: fill(text, player) })) }
    }
    const a = atCamp[Math.floor(r(2) * atCamp.length)]
    const others = atCamp.filter((letter) => letter !== a)
    const b = others[Math.floor(r(3) * others.length)]
    // something about the moment, or something in character
    const topics = [
        ...(moment.festival ? MOMENTS.festival : []),
        ...(moment.night ? MOMENTS.night : []),
        ...(moment.rain ? MOMENTS.rain : []),
    ]
    let opener
    if(r(4) < 0.2)
        opener = MOMENTS.player[Math.floor(r(5) * MOMENTS.player.length)]
    else if(topics.length && r(6) < 0.5)
        opener = topics[Math.floor(r(7) * topics.length)]
    else
        opener = VOICES[a].says[Math.floor(r(8) * VOICES[a].says.length)]
    const reply = VOICES[b].replies[Math.floor(r(9) * VOICES[b].replies.length)]
    return { who: [a, b], lines: [{ who: a, text: fill(opener, player) }, { who: b, text: reply }] }
}

/** Something a friend at camp says to the player when talked to. */
export function campGreeting(letter, roll, player = 'you')
{
    const voice = VOICES[letter]
    if(!voice)
        return `Thanks again, ${player}. See you by the fire!`
    const pool = [...voice.says, `Thanks again, ${player}. Sit with us a while.`]
    return fill(pool[Math.floor(unit(`${roll}`, 11) * pool.length)], player)
}
