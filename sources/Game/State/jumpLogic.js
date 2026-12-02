// Jumping, including double (and, for some characters, triple) jumps: one press on the ground
// jumps, another press in mid-air jumps again with a forward flip. Plain JS with no Game imports,
// so it runs in Node tests. Each character can change the settings (see characterProfiles.js).

export const JUMP = {
    gravity: -14, // metres per second squared
    first: 6, // take-off speed of the first jump, metres per second (about 1.3 m high)
    second: 5.5, // take-off speed of each mid-air jump (about 1.1 m higher again)
    max: 2, // jumps before landing
    flipTime: 0.55, // seconds a mid-air flip takes
    glide: 0, // 0 = no glide; otherwise how strongly gravity acts while gliding (hold jump, falling)
    glideFall: 1.6, // the fastest a glide falls, metres per second
    bounce: 0, // 0 = no bounce; otherwise a bounce after a multi-jump landing, as a share of `first`
}

export function createJump()
{
    return { airborne: false, velocity: 0, jumps: 0, flip: 0, flipping: false, bounced: false, landing: null }
}

/** A press of the jump key. Returns true if it jumped. */
export function pressJump(jump, settings = JUMP)
{
    if(jump.jumps >= settings.max)
        return false
    jump.velocity = jump.jumps === 0 ? settings.first : settings.second
    jump.jumps++
    jump.airborne = true
    if(jump.jumps >= 2)
    {
        jump.flipping = true
        jump.flip = 0
    }
    return true
}

/**
 * Advance the jump by `dt` seconds from height `y` over ground at `ground` (a number, or anything
 * else while that ground is not loaded, which counts as sea level). `holding` is whether the jump
 * key is held, for gliding. Returns the new height. When it lands, `jump.landing` is set to
 * { jumps } (how many jumps that landing ended) until the caller clears it.
 */
export function stepJump(jump, y, ground, dt, settings = JUMP, holding = false)
{
    if(jump.flipping)
    {
        jump.flip = Math.min(1, jump.flip + dt / settings.flipTime)
        if(jump.flip >= 1)
            jump.flipping = false
    }

    if(!jump.airborne)
        return y

    const gliding = settings.glide > 0 && holding && jump.velocity < 0
    y += jump.velocity * dt
    jump.velocity += settings.gravity * (gliding ? settings.glide : 1) * dt
    if(gliding)
        jump.velocity = Math.max(jump.velocity, -settings.glideFall)

    const floor = typeof ground === 'number' ? ground : 0
    if(jump.velocity <= 0 && y <= floor)
    {
        y = floor
        // a bouncy character springs up once more after a multi-jump landing
        if(settings.bounce > 0 && jump.jumps >= 2 && !jump.bounced)
        {
            jump.bounced = true
            jump.velocity = settings.first * settings.bounce
            jump.jumps = settings.max // no more jumps until it really lands
            return y
        }
        jump.landing = { jumps: jump.bounced ? 2 : jump.jumps }
        jump.airborne = false
        jump.velocity = 0
        jump.jumps = 0
        jump.bounced = false
        jump.flipping = false
        jump.flip = 0
    }
    return y
}

/** The flip angle in radians for the current point of a mid-air jump: one full forward turn, eased. */
export function flipAngle(jump)
{
    if(!jump.flipping && jump.flip === 0)
        return 0
    const t = jump.flip
    return (t * t * (3 - 2 * t)) * Math.PI * 2
}
