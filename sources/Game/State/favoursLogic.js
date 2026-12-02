// Favours: each of the 18 characters lives somewhere near camp and asks the player one small
// favour, in character. Finishing it sends them to camp. Pure: no Game imports, so it runs in Node
// tests. Where people live and where favours lead are chosen from the seed and the terrain height.
import { FOX_FAVOUR, wantsFox } from './foxFriendLogic.js'
import { hash } from './weatherTimeline.js'
import { rng } from './wildlifeLogic.js'
import { roughness } from './campLogic.js'

export const LETTERS = 'abcdefghijklmnopqr'.split('')
export const HOME_MIN = 110 // metres from the camp fire
export const HOME_MAX = 520
export const NEIGHBOURS = ['b', 'j'] // live close to camp, so there is someone to meet straight away
export const NEIGHBOUR_RANGE = [45, 75]
export const TALK_DISTANCE = 4.5 // metres: close enough to talk
export const REACH = 6 // metres: close enough to a favour's spot to count as there
export const RACE_SPEED = 6 // metres per second a race's time allows for, plus RACE_SPARE seconds
export const RACE_SPARE = 8

/**
 * What each character asks. `task.type` is one of:
 * spot (get near an animal that is not running away), greet (people say hello), race (reach a spot
 * in time), bump (walk into animals or people), airtime (stay in the air), reach (stand on a
 * spot, sometimes only in rain or at dawn), power (pick up a power-up), echo (collect echoes,
 * sometimes only sky echoes or only after dark), patrol (visit several spots), wade (stand in water)
 * and befriend (stand still near an animal for a while; see foxFriendLogic.js).
 */
export const FAVOURS = {
    a: {
        title: 'Count the goats',
        ask: 'Haven\'t seen the goats in a while. Find a herd and get within 15 metres of them for me?',
        thanks: 'Goats are fine, then. Good. I\'ll come and sit by your fire.',
        task: { type: 'spot', species: 'goat', distance: 15 },
    },
    b: {
        title: 'Say hello',
        ask: 'Have you met everyone yet? Go and say hello to three other people. They\'re lovely, honestly.',
        thanks: 'See? Lovely. Right, I\'m off to camp to meet the rest of them.',
        task: { type: 'greet', count: 3 },
    },
    c: {
        title: 'Race Dex',
        ask: 'Race you to the marker! Clock\'s already running. Go go go!',
        thanks: 'Okay, okay, you win. Rematch at camp.',
        retry: 'Too slow! Talk to me again for another go.',
        task: { type: 'race', target: 'point' },
    },
    d: {
        title: 'Crash test',
        ask: 'For science: bump into five people or animals. You won\'t feel a thing. I never do.',
        thanks: 'Excellent data. I\'ll write it up at camp.',
        task: { type: 'bump', count: 5 },
    },
    e: {
        title: 'Big air',
        ask: 'Show me a proper jump: stay off the ground for 1.3 seconds in one go.',
        thanks: 'That\'s a valley record! See you at camp.',
        hint: 'A double jump does it. No double jump? A Spring or a Feather helps.',
        task: { type: 'airtime', seconds: 1.3 },
    },
    f: {
        title: 'Storm watch',
        ask: 'Meet me on the hilltop when it rains. The view up there in a storm is unreal.',
        thanks: 'Did you see that sky?! I\'m going to dry off by the fire.',
        hint: 'Rain comes and goes. N changes the weather.',
        task: { type: 'reach', target: 'hilltop', when: 'rain' },
    },
    g: {
        title: 'Spare parts',
        ask: 'REQUEST: ONE PAIR OF SWIFT BOOTS. FOR PARTS. THANK YOU.',
        thanks: 'BOOTS RECEIVED. RELOCATING TO CAMP.',
        task: { type: 'power', kind: 'boots' },
    },
    h: {
        title: 'Sky echo',
        ask: 'Sensors show gold echoes high in the air. Please collect one. My hover range is... limited.',
        thanks: 'Sample confirmed. Hovering to camp.',
        task: { type: 'echo', count: 1, sky: true },
    },
    i: {
        title: 'Close to a deer',
        ask: 'Forty years and I\'ve never got near a deer. Get within 12 metres of one without it running?',
        thanks: 'Within 12 metres! Wait till I tell them at camp.',
        hint: 'Deer run at about 22 metres. A Calm leaf lets you walk right up.',
        task: { type: 'spot', species: 'deer', distance: 12 },
    },
    j: {
        title: 'Patrol',
        ask: 'Help me check the trail markers: visit all three and I\'ll sign off the patrol.',
        thanks: 'All clear. I\'ll make my report at camp.',
        task: { type: 'patrol', count: 3 },
    },
    k: {
        title: 'Sunrise',
        ask: 'Best sunrise in the valley is from the hilltop. Be up there as the sun comes up.',
        thanks: 'Worth getting up for, wasn\'t it? Breakfast at camp.',
        hint: 'A day lasts two minutes, so dawn is never far off.',
        task: { type: 'reach', target: 'hilltop', when: 'dawn' },
    },
    l: {
        title: 'Night echoes',
        ask: 'Bring me five echoes... but only ones you collect after dark. The day ones taste of sunshine.',
        thanks: 'Mmm. Crunchy. I\'ll see you at the fire. Not too close to it.',
        task: { type: 'echo', count: 5, night: true },
    },
    m: {
        title: 'Find the birds',
        ask: 'There\'s a flock about. Get within 18 metres of it and tell me which way it went.',
        thanks: 'East, you say? Thought so. I\'ll track my way to camp.',
        task: { type: 'spot', species: 'bird', distance: 18 },
    },
    n: {
        title: 'A feather',
        ask: 'My kite needs a new tail. Could you find me a Feather?',
        thanks: 'Perfect! I\'ll fly it over camp.',
        task: { type: 'power', kind: 'feather' },
    },
    o: {
        title: 'Wrestle a deer',
        ask: 'GRUT WANTS WORTHY OPPONENT. YOU. BUMP INTO A DEER.',
        thanks: 'HA! STRONG FRIEND. GRUT GOES TO CAMP.',
        hint: 'Deer run from you long before you reach them. A Calm leaf lets you walk right up.',
        task: { type: 'bump', count: 1, species: 'deer' },
    },
    p: {
        title: 'Sea legs',
        ask: 'Arr, I\'ve forgotten what water feels like. Go wading for five seconds and tell me all about it.',
        thanks: 'Wet, ye say? Glorious. I\'ll be at the camp, dreaming of the sea.',
        task: { type: 'wade', seconds: 5 },
    },
    q: {
        title: 'Rush delivery',
        ask: 'Quick! Run this message to camp before the clock runs out. No time to explain!',
        thanks: 'Made it? Brilliant. I\'ll catch up with you there.',
        retry: 'Too late! Come back, I\'ll write another.',
        task: { type: 'race', target: 'camp' },
    },
    r: {
        title: 'Silent steps',
        ask: 'A ninja moves unseen. Get within 5 metres of a rabbit before it notices you.',
        thanks: 'You have learned well. I will wait at the camp. You will not see me arrive.',
        hint: 'Rabbits bolt at about 10 metres. A Calm leaf helps.',
        task: { type: 'spot', species: 'rabbit', distance: 5 },
    },
}

/**
 * Where each character lives: a dry, fairly flat spot between HOME_MIN and HOME_MAX from the fire,
 * apart from each other. The captain likes to live near water.
 */
export function residentsFor(gameSeed, camp, elevation)
{
    const random = rng(hash(`${gameSeed}`, 61))
    const homes = {}
    const taken = [{ x: camp.x, z: camp.z, gap: 40 }]
    const turn = random() * Math.PI * 2
    LETTERS.forEach((letter, i) =>
    {
        let best = null
        for(let k = 0; k < (NEIGHBOURS.includes(letter) ? 120 : 40); k++)
        {
            const neighbour = NEIGHBOURS.includes(letter)
            // everyone has their own direction from camp; neighbours look all the way round
            const a = neighbour && k
                ? random() * Math.PI * 2
                : turn + (i + random() * 0.8) / LETTERS.length * Math.PI * 2 + (k ? (random() - 0.5) * 1.2 : 0)
            const [from, to] = neighbour ? NEIGHBOUR_RANGE : [HOME_MIN, HOME_MAX]
            const r = from + random() * (to - from)
            const x = camp.x + Math.sin(a) * r
            const z = camp.z + Math.cos(a) * r
            const ground = roughness(elevation, x, z, 6)
            let score = ground.spread + (ground.low > 1 ? 0 : 1000)
            for(const other of taken)
                if(Math.hypot(other.x - x, other.z - z) < (other.gap ?? 50))
                    score += 500
            if(letter === 'p' && !waterNear(elevation, x, z, 90))
                score += 40
            if(!best || score < best.score)
                best = { x, z, score }
            if(score < 4 && (letter !== 'p' || k > 20 || waterNear(elevation, x, z, 90)))
                break
        }
        homes[letter] = { letter, homeX: best.x, homeZ: best.z }
        taken.push({ x: best.x, z: best.z })
    })
    return homes
}

function waterNear(elevation, x, z, reach)
{
    return !!waterSpot(elevation, x, z, reach)
}

/** The nearest water (ground below 0) within `reach` metres of (x, z), or null. */
export function waterSpot(elevation, x, z, reach)
{
    for(let r = 10; r <= reach; r += 10)
        for(let k = 0; k < 16; k++)
        {
            const a = k / 16 * Math.PI * 2
            const wx = x + Math.sin(a) * r
            const wz = z + Math.cos(a) * r
            if(elevation(wx, wz) < -0.3)
                return { x: wx, z: wz }
        }
    return null
}

/** The highest dry ground 50 to 200 metres from (x, z). */
export function hilltop(elevation, x, z, random)
{
    let best = null
    const turn = random() * Math.PI * 2
    for(const r of [50, 80, 110, 140, 170, 200])
        for(let k = 0; k < 12; k++)
        {
            const a = turn + k / 12 * Math.PI * 2
            const hx = x + Math.sin(a) * r
            const hz = z + Math.cos(a) * r
            const h = elevation(hx, hz)
            if(!best || h > best.h)
                best = { x: hx, z: hz, h }
        }
    return { x: best.x, z: best.z }
}

/** A dry spot `from` to `to` metres from (x, z), in a seeded direction. */
function drySpot(elevation, x, z, from, to, random, angle = random() * Math.PI * 2)
{
    let fallback = null
    for(let k = 0; k < 24; k++)
    {
        const a = angle + (k ? (random() - 0.5) * Math.PI : 0)
        const r = from + random() * (to - from)
        const sx = x + Math.sin(a) * r
        const sz = z + Math.cos(a) * r
        const h = elevation(sx, sz)
        if(h > 1)
            return { x: sx, z: sz }
        if(!fallback || h > fallback.h)
            fallback = { x: sx, z: sz, h }
    }
    return { x: fallback.x, z: fallback.z }
}

/**
 * The favour as it will be played for this seed: its task (with any fallback) and the spots it
 * leads to, chosen from the seed and the terrain around the person's home.
 */
export function planFavour(gameSeed, resident, camp, elevation)
{
    // in about half the valleys Rowan asks for a fox friend instead of finding the birds
    const favour = resident.letter === 'm' && wantsFox(gameSeed) ? FOX_FAVOUR : FAVOURS[resident.letter]
    const random = rng(hash(`${gameSeed}:${resident.letter}`, 71))
    const { homeX: x, homeZ: z } = resident
    let task = { ...favour.task }
    let targets = []

    if(task.type === 'race' && task.target === 'camp')
        targets = [{ x: camp.x, z: camp.z }]
    else if(task.type === 'race')
        targets = [drySpot(elevation, x, z, 140, 200, random)]
    else if(task.type === 'reach')
        targets = [hilltop(elevation, x, z, random)]
    else if(task.type === 'patrol')
    {
        const turn = random() * Math.PI * 2
        for(let i = 0; i < task.count; i++)
            targets.push(drySpot(elevation, x, z, 70, 160, random, turn + i / task.count * Math.PI * 2))
    }
    else if(task.type === 'wade')
    {
        const water = waterSpot(elevation, x, z, 400)
        if(water)
            targets = [water]
        else
            task = { type: 'echo', count: 3 } // no water anywhere near: bring echoes instead
    }

    if(task.type === 'race')
    {
        const distance = Math.hypot(targets[0].x - x, targets[0].z - z)
        task.time = Math.ceil(distance / RACE_SPEED + RACE_SPARE)
    }
    return { ...favour, letter: resident.letter, task, targets }
}

/** A fresh attempt at a favour, started at time `now` (seconds). */
export function startProgress(plan, now)
{
    const task = plan.task
    return {
        type: task.type,
        count: 0,
        need: task.count ?? 1,
        seconds: 0,
        visited: plan.targets.map(() => false),
        greeted: [],
        bumped: [],
        deadline: task.type === 'race' ? now + task.time : null,
        done: false,
        failed: false,
    }
}

const near = (x, z, target) => Math.hypot(target.x - x, target.z - z) <= REACH

/**
 * Move a favour on with something that happened. Events:
 * - { type: 'tick', now, dt, x, z, airborne, inWater, rainy, dawn, still, calmNear: { species: metres } }
 * - { type: 'echo', high, night }
 * - { type: 'greet', who } (a character letter)
 * - { type: 'bump', who, species } (who: anything that identifies the body)
 * - { type: 'power', kind }
 * Returns the same progress object, with `done` or `failed` set when that happens.
 */
export function stepProgress(progress, plan, event)
{
    if(progress.done || progress.failed)
        return progress
    const task = plan.task

    switch(event.type)
    {
        case 'tick':
            if(task.type === 'race')
            {
                if(near(event.x, event.z, plan.targets[0]))
                    progress.done = true
                else if(event.now > progress.deadline)
                    progress.failed = true
            }
            else if(task.type === 'reach')
            {
                const weatherOk = task.when === 'rain' ? event.rainy : task.when === 'dawn' ? event.dawn : true
                if(weatherOk && near(event.x, event.z, plan.targets[0]))
                    progress.done = true
            }
            else if(task.type === 'patrol')
            {
                plan.targets.forEach((target, i) =>
                {
                    if(near(event.x, event.z, target))
                        progress.visited[i] = true
                })
                progress.count = progress.visited.filter(Boolean).length
                progress.done = progress.count >= plan.targets.length
            }
            else if(task.type === 'airtime')
            {
                progress.seconds = event.airborne ? progress.seconds + event.dt : 0
                progress.best = Math.max(progress.best ?? 0, progress.seconds)
                progress.done = progress.seconds >= task.seconds
            }
            else if(task.type === 'wade')
            {
                if(event.inWater)
                    progress.seconds += event.dt
                progress.done = progress.seconds >= task.seconds
            }
            else if(task.type === 'befriend')
            {
                // standing quietly beside one; walk off or let it run, and it starts over
                const distance = event.calmNear?.[task.species]
                const beside = typeof distance === 'number' && distance <= task.distance
                progress.seconds = beside && event.still ? progress.seconds + event.dt : beside ? progress.seconds : 0
                progress.done = progress.seconds >= task.seconds
            }
            else if(task.type === 'spot')
            {
                const distance = event.calmNear?.[task.species]
                progress.done = typeof distance === 'number' && distance <= task.distance
            }
            break
        case 'echo':
            if(task.type === 'echo' && (!task.sky || event.high) && (!task.night || event.night))
                progress.count++
            break
        case 'greet':
            if(task.type === 'greet' && event.who !== plan.letter && !progress.greeted.includes(event.who))
            {
                progress.greeted.push(event.who)
                progress.count = progress.greeted.length
            }
            break
        case 'bump':
            if(task.type === 'bump' && (!task.species || event.species === task.species) && !progress.bumped.includes(event.who))
            {
                progress.bumped.push(event.who)
                progress.count = progress.bumped.length
            }
            break
        case 'power':
            if(task.type === 'power' && event.kind === task.kind)
                progress.count++
            break
    }
    if(progress.count >= progress.need && ['echo', 'greet', 'bump', 'power'].includes(task.type))
        progress.done = true
    return progress
}

/** A short line saying how the favour is going, for the HUD. */
export function progressText(progress, plan, now)
{
    const task = plan.task
    if(progress.done)
        return 'Done!'
    if(progress.failed)
        return 'Failed: try again'
    switch(task.type)
    {
        case 'race': return `${Math.max(0, Math.ceil(progress.deadline - now))} s left`
        case 'reach': return task.when === 'rain' ? 'On the hilltop, in the rain' : task.when === 'dawn' ? 'On the hilltop, at dawn' : 'Reach the spot'
        case 'airtime': return `Best ${(progress.best ?? 0).toFixed(1)} of ${task.seconds} s`
        case 'wade': return `${progress.seconds.toFixed(1)} of ${task.seconds} s`
        case 'spot': return `Within ${task.distance} m`
        case 'befriend': return progress.seconds > 0 ? `Quiet beside it: ${progress.seconds.toFixed(1)} of ${task.seconds} s` : `Walk up gently, then stand still`
        default: return `${progress.count} of ${progress.need}`
    }
}

/** Where the `index`-th friend to arrive sits at camp: their seat in the ring around the fire. */
export function campSpot(camp, index)
{
    return camp.seats[index % camp.seats.length]
}
