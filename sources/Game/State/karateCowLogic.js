// The karate cow: now and then a cow in a white gi and a red headband comes out of her dojo, gallops
// across the valley and charges up behind you. When she catches you she bows, chops the air three
// times ("HI-YAH!"), knocks you into a little hop, bows again and gallops all the way home. Close by
// she runs faster than you walk but slower than you run, so running away works, and she gives up
// after a while. Out of the dojo and home again she goes by its door and its gate. Plain JS with no
// Game imports, so it runs in Node tests.

export const COW = {
    behind: 26, // metres behind you she turns up
    speed: 7.5, // metres a second chasing (you walk 4.5, run 9)
    leaveSpeed: 9,
    reach: 1.7, // metres: close enough to chop
    bow: 0.7, // seconds of bowing, before and after
    chop: 0.5, // seconds a chop
    chops: 3,
    giveUp: 22, // seconds of chasing before she gives up
    leaveFor: 4, // seconds galloping off before she is gone (when she has no dojo to go home to)
    travel: 12, // metres a second crossing the valley, to you and home again
    near: 32, // metres from you where the crossing becomes the chase
    comeFor: 120, // seconds she keeps on crossing before she gives up and goes home
    homeFor: 150, // seconds at most on the way home (then she is simply home)
    range: [80, 420], // metres from her dojo you can be for a visit: not on her doorstep, not miles off
    first: [120, 300], // seconds of play before the first visit, [least, most]
    every: [600, 1200], // and between visits
}

/** Seconds until the next visit; `random` is 0..1. */
export function nextVisit(first, random = Math.random())
{
    const [least, most] = first ? COW.first : COW.every
    return least + (most - least) * random
}

/** Where she turns up: `behind` metres behind someone facing `rotation` (the player's convention: forward is -sin, -cos). */
export function arrivalSpot(x, z, rotation, distance = COW.behind)
{
    return { x: x + Math.sin(rotation) * distance, z: z + Math.cos(rotation) * distance }
}

/**
 * Her, ready to set off for `towards`. With `way` ([{ x, z }, ...]: out of her dojo, through its
 * door to its gate) she comes out that way and crosses the valley first, and goes home the same way
 * backwards; without it she starts the chase where she stands and runs off when it is over.
 */
export function createCow(x, z, towards, way = null)
{
    const cow = { x, z, heading: Math.atan2(towards.x - x, towards.z - z), mode: way ? 'come' : 'chase', timer: 0, chops: 0, speed: 0, gait: 0, mooed: false }
    if(way)
    {
        cow.out = way.map((p) => ({ ...p })) // still to go on the way out
        cow.home = way.map((p) => ({ ...p })).reverse() // the way home, gate first
    }
    return cow
}

const turnTowards = (from, to, step) =>
{
    const d = Math.atan2(Math.sin(to - from), Math.cos(to - from))
    return from + Math.max(-step, Math.min(step, d))
}

/**
 * Move her on by `dt` seconds after `who` ({ x, z }). Returns events: 'moo' (as she sets off or gives
 * up), 'bow', 'chop' ({ count }), 'hiyah' (the last chop), 'bump' ({ dx, dz }: which way you get
 * knocked), 'gone'. Modes: chase → bow → chop → bowOut → leave → gone; or chase → leave if you get away.
 */
export function stepCow(cow, dt, who)
{
    const events = []
    if(cow.mode === 'gone')
        return events
    cow.timer += dt
    const dx = who.x - cow.x
    const dz = who.z - cow.z
    const distance = Math.hypot(dx, dz)
    const facing = Math.atan2(dx, dz)
    cow.speed = 0

    const run = (heading, speed) =>
    {
        cow.heading = turnTowards(cow.heading, heading, dt * 6)
        cow.x += Math.sin(cow.heading) * speed * dt
        cow.z += Math.cos(cow.heading) * speed * dt
        cow.speed = speed
        cow.gait += dt * speed * 1.6
    }
    const next = (mode) =>
    {
        cow.mode = mode
        cow.timer = 0
    }

    // towards a point: true once there
    const towards = (point, speed) =>
    {
        const px = point.x - cow.x
        const pz = point.z - cow.z
        const far = Math.hypot(px, pz)
        if(far < 0.6)
            return true
        run(Math.atan2(px, pz), Math.min(speed, far / dt))
        cow.heading = Math.atan2(px, pz) // on a set path: straight along it
        return false
    }

    switch(cow.mode)
    {
        case 'come':
            // out of the dojo by its door and gate, then across the valley to you
            if(!cow.mooed)
            {
                cow.mooed = true
                events.push({ type: 'moo' })
            }
            if(cow.out?.length)
            {
                if(towards(cow.out[0], COW.travel * 0.6))
                    cow.out.shift()
            }
            else if(distance < COW.near)
                next('chase')
            else if(cow.timer > COW.comeFor)
            {
                next('leave')
                events.push({ type: 'moo' })
            }
            else
                run(facing, COW.travel)
            break
        case 'chase':
            if(!cow.mooed)
            {
                cow.mooed = true
                events.push({ type: 'moo' })
            }
            if(distance <= COW.reach)
            {
                next('bow')
                events.push({ type: 'bow' })
            }
            else if(cow.timer > COW.giveUp)
            {
                next('leave')
                events.push({ type: 'moo' })
            }
            else
                run(facing, Math.min(COW.speed, (distance - COW.reach * 0.8) / dt))
            break
        case 'bow':
            cow.heading = turnTowards(cow.heading, facing, dt * 8)
            if(cow.timer > COW.bow)
                next('chop')
            break
        case 'chop':
        {
            cow.heading = turnTowards(cow.heading, facing, dt * 8)
            // a chop lands halfway through each beat
            const landed = Math.floor((cow.timer + COW.chop / 2) / COW.chop)
            if(landed > cow.chops && cow.chops < COW.chops)
            {
                cow.chops++
                events.push({ type: 'chop', count: cow.chops })
                if(cow.chops === COW.chops)
                {
                    events.push({ type: 'hiyah' })
                    const away = distance > 0.01 ? { dx: dx / distance, dz: dz / distance } : { dx: Math.sin(cow.heading), dz: Math.cos(cow.heading) }
                    events.push({ type: 'bump', ...away })
                }
            }
            if(cow.timer > COW.chop * COW.chops + 0.3)
            {
                next('bowOut')
                events.push({ type: 'bow' })
            }
            break
        }
        case 'bowOut':
            if(cow.timer > COW.bow)
            {
                next('leave')
                events.push({ type: 'moo' })
            }
            break
        case 'leave':
            if(cow.home)
            {
                // all the way home: across the valley to the gate, up the path and in at the door
                const going = cow.home[0]
                if(towards(going, cow.home.length > 1 ? COW.travel : COW.travel * 0.6))
                    cow.home.shift()
                if(!cow.home.length || cow.timer > COW.homeFor)
                {
                    next('gone')
                    events.push({ type: 'gone', escaped: cow.chops === 0 })
                }
            }
            else
            {
                run(facing + Math.PI, COW.leaveSpeed)
                if(cow.timer > COW.leaveFor)
                {
                    next('gone')
                    events.push({ type: 'gone', escaped: cow.chops === 0 })
                }
            }
            break
    }
    return events
}

/** How she stands, for drawing: 0..1 for the bow, and the chopping arm's swing (0 down, 1 raised). */
export function pose(cow)
{
    if(cow.mode === 'bow' || cow.mode === 'bowOut')
        return { bow: Math.sin(Math.min(1, cow.timer / COW.bow) * Math.PI), chop: 0 }
    if(cow.mode === 'chop')
    {
        const beat = (cow.timer % COW.chop) / COW.chop
        return { bow: 0, chop: beat < 0.5 ? beat * 2 : Math.max(0, 1 - (beat - 0.5) * 6) }
    }
    return { bow: 0, chop: 0 }
}

/**
 * Her four little yellow-belt students. They trail behind her as she runs, line up two on each side
 * of her when she stops, and copy her bows and chops a beat late, each a little later than the last.
 */
export const CALVES = {
    // [across, along] her: metres to one side (negative: the other) and in front (negative: behind)
    follow: [[-1.1, -1.4], [1.1, -1.4], [-0.6, -2.6], [0.6, -2.6]],
    lineUp: [[-1.3, -0.2], [1.3, -0.2], [-2.4, -0.5], [2.4, -0.5]],
    speed: 14, // metres a second at most: quick little legs (they keep up with her across the valley)
    late: [0.1, 0.18, 0.26, 0.34], // seconds behind her moves
}

/** The calves, round where she starts. */
export function createCalves(cow)
{
    return CALVES.follow.map((slot, i) =>
    {
        const at = slotFor(cow, slot)
        return { x: at.x, z: at.z, heading: cow.heading, speed: 0, gait: i * 0.8, late: CALVES.late[i], index: i }
    })
}

/** Where a slot [across, along] lies round her now. */
export function slotFor(cow, [across, along])
{
    const fx = Math.sin(cow.heading)
    const fz = Math.cos(cow.heading)
    return { x: cow.x + fx * along - fz * across, z: cow.z + fz * along + fx * across }
}

/** Move the calves on by `dt` seconds after her. */
export function stepCalves(calves, cow, dt)
{
    const still = cow.mode === 'bow' || cow.mode === 'chop' || cow.mode === 'bowOut'
    for(const calf of calves)
    {
        const target = slotFor(cow, (still ? CALVES.lineUp : CALVES.follow)[calf.index])
        const dx = target.x - calf.x
        const dz = target.z - calf.z
        const distance = Math.hypot(dx, dz)
        calf.speed = 0
        if(distance > 0.12)
        {
            const speed = Math.min(CALVES.speed, Math.max(cow.speed * 1.1, 3), distance / dt)
            calf.heading = turnTowards(calf.heading, Math.atan2(dx, dz), dt * 10)
            calf.x += (dx / distance) * speed * dt
            calf.z += (dz / distance) * speed * dt
            calf.speed = speed
            calf.gait += dt * speed * 2.6
        }
        else
            calf.heading = turnTowards(calf.heading, cow.heading, dt * 8) // in place: face where she faces
    }
    return calves
}

/** A calf's moves: hers, a beat late. */
export function calfPose(cow, calf)
{
    const timer = cow.timer - calf.late
    if(timer < 0)
        return { mode: cow.mode === 'chop' ? 'bow' : cow.mode, bow: 0, chop: 0 }
    return { mode: cow.mode, ...pose({ mode: cow.mode, timer }) }
}
