// Throwing: a carried mushroom can be lobbed ahead in a soft arc. It bounces once, settles where it
// lands (to be picked up again, or left as part of a corner), and startles animals close by.
// Plain JS with no Game imports, so it runs in Node tests.

export const THROWABLE = new Set(['mushroom'])

export const THROW = {
    speed: 9, // metres a second along the ground as it leaves the hands
    lift: 6.5, // metres a second upwards as it leaves
    gravity: 18, // a little heavier than life, so the arc reads well and lands quickly
    from: 1.6, // metres above the feet: let go from the hand, at the top of the swing
    bounce: 0.35, // share of the speed kept after the one bounce
    startle: 9, // metres: animals this close to where it lands take fright
    fright: 3, // seconds they run for
    maxTime: 4, // seconds: give up and settle it wherever it is (falling off the world, say)
    windup: 0.17, // seconds from pressing throw to letting go: the arm swings back, then forward
    swing: 'attack-melee-right', // the character's arm swing
}

/** Can this kind of thing be thrown? */
export const canThrow = (kind) => THROWABLE.has(kind)

/**
 * A thing just thrown from a player at (x, y, z) facing `rotation` (the player's heading: forward is
 * -sin, -cos, as everywhere else), moving at `run` metres a second along that heading. Returns the
 * flight: { x, y, z, vx, vy, vz, spin, bounced, age }.
 */
export function launch(x, y, z, rotation, run = 0)
{
    const along = THROW.speed + Math.max(0, run) * 0.5 // running throws a little further
    return {
        x, y: y + THROW.from, z,
        vx: -Math.sin(rotation) * along,
        vy: THROW.lift,
        vz: -Math.cos(rotation) * along,
        spin: 0,
        bounced: false,
        age: 0,
    }
}

/**
 * Move a flight on by `dt` seconds. `groundAt(x, z)` gives the ground height there (a number, or
 * not while that ground is not loaded, when it falls on as if over a drop). Returns 'flying',
 * 'bounced' (it hit the ground once and hopped) or 'landed' (it has settled at flight.x, flight.z).
 */
export function stepFlight(flight, dt, groundAt)
{
    flight.age += dt
    flight.vy -= THROW.gravity * dt
    flight.x += flight.vx * dt
    flight.y += flight.vy * dt
    flight.z += flight.vz * dt
    flight.spin += dt * (flight.bounced ? 6 : 11)
    const ground = groundAt(flight.x, flight.z)
    const floor = typeof ground === 'number' ? ground : -Infinity
    if(flight.age > THROW.maxTime)
    {
        if(Number.isFinite(floor))
            flight.y = floor
        return 'landed'
    }
    if(flight.y > floor || flight.vy > 0)
        return 'flying'
    flight.y = floor
    if(!flight.bounced)
    {
        flight.bounced = true
        flight.vx *= THROW.bounce
        flight.vz *= THROW.bounce
        flight.vy = -flight.vy * THROW.bounce
        return 'bounced'
    }
    return 'landed'
}

/** How far a thrown thing goes on flat ground, in metres (for the help text and tests). */
export function flatReach(dt = 1 / 60)
{
    const flight = launch(0, 0, 0, 0)
    for(let i = 0; i < 1000; i++)
        if(stepFlight(flight, dt, () => 0) === 'landed')
            break
    return Math.hypot(flight.x, flight.z)
}
