// Water: the valley's hollows and basins below the water line (height 0) are filled. The seed's
// terrain places them, so every valley has its own ponds and lakes. Shallow water is waded through,
// a little slower; deeper than the player is tall at the chest, they swim: floating with their head
// out, paddling more slowly, never sinking, and walking out wherever the bed rises again.
// Plain JS with no Game imports, so it runs in Node tests.

export const WATER = {
    level: 0, // the water line, everywhere
    float: 1, // metres the feet hang below the surface while swimming (head and shoulders out)
    wade: 0.3, // water deeper than this slows walking
    wadeSpeed: 0.8, // share of the walking speed while wading
    swimSpeed: 0.6, // share of the walking speed while swimming
    swimRun: 0.9, // share of the walking speed while swimming hard (running)
}

/** How deep the water is over ground at `ground` metres (0 on dry land). */
export const depthAt = (ground) => (typeof ground === 'number' ? Math.max(0, WATER.level - ground) : 0)

export const DIVE = {
    down: 1.8, // metres a second, diving (holding crouch)
    up: 2.4, // metres a second, swimming up (holding jump)
    drift: 0.8, // metres a second, floating back up on its own
    clear: 0.45, // metres kept above the lake bed
    breath: 15, // seconds underwater before you float up for air (no harm: up you go)
    refill: 5, // breath back per second at the surface
    under: 0.5, // metres below the float line that count as underwater
    dip: 0.14, // metres of sinking per metre a second of speed going in
    dipMost: 1.8, // and at most this
    sink: 1.3, // metres a second a stone in your hands drags you down
}

/** Things too heavy to swim with: holding one, you sink. */
export const HEAVY = new Set(['stone'])

/** A diver's state: { depth (metres below the float line), breath (seconds left), gasping }. */
export const createDive = () => ({ depth: 0, breath: DIVE.breath, gasping: false })

/** How far below the float line the bed is: how deep a dive can go here. */
export const diveRoom = (ground) => (typeof ground === 'number' ? Math.max(0, (WATER.level - WATER.float) - (ground + DIVE.clear)) : 0)

/**
 * Advance a dive by `dt`: `down` (crouch held) dives, `up` (jump held) swims up, neither floats up
 * slowly. `heavy` (a stone in your hands) drags you down to the bottom whatever you do. Out of
 * breath, you float up whatever you hold until you have caught it again.
 */
export function stepDive(dive, dt, { down = false, up = false, heavy = false, ground } = {})
{
    const room = diveRoom(ground)
    if(dive.depth > DIVE.under)
        dive.breath = Math.max(0, dive.breath - dt)
    else
        dive.breath = Math.min(DIVE.breath, dive.breath + DIVE.refill * dt)
    if(dive.breath <= 0)
        dive.gasping = true
    else if(dive.gasping && dive.breath >= DIVE.breath * 0.6)
        dive.gasping = false
    let speed = -DIVE.drift
    if(dive.gasping)
        speed = -DIVE.up
    else if(heavy)
        speed = DIVE.sink // down you go, swimming up or not
    else if(down)
        speed = DIVE.down
    else if(up)
        speed = -DIVE.up
    dive.depth = Math.min(room, Math.max(0, dive.depth + speed * dt))
    return dive
}

/** Going into deep water fast (falling, jumping in): how far you sink before bobbing back up. */
export const dipFor = (speed) => Math.min(DIVE.dipMost, Math.abs(speed) * DIVE.dip)

/** 'dry', 'wade' or 'swim', for ground at `ground` metres. */
export function waterMode(ground)
{
    const depth = depthAt(ground)
    if(depth > WATER.float)
        return 'swim'
    if(depth > WATER.wade)
        return 'wade'
    return 'dry'
}

/** What the feet rest on: the ground, or (in deep water) the float line below the surface. */
export function floorFor(ground)
{
    if(typeof ground !== 'number')
        return ground
    return Math.max(ground, WATER.level - WATER.float)
}

/** Walking and running speeds in this water ({ walk, run } from speeds on land). */
export function waterSpeeds(mode, walk, run)
{
    if(mode === 'swim')
        return { walk: walk * WATER.swimSpeed, run: walk * WATER.swimRun }
    if(mode === 'wade')
        return { walk: walk * WATER.wadeSpeed, run: run * WATER.wadeSpeed }
    return { walk, run }
}
