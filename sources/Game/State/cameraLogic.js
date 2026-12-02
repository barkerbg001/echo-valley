// The third-person camera's feel: drags turn it smoothly rather than in jumps, it glides on a
// little after a flick, it settles gently at the edges of its tilt and zoom, and it follows the
// player softly (slower up and down, so jumps do not jolt the view). Plain JS with no Game
// imports, so it runs in Node tests.

export const ORBIT = {
    sensitivity: 0.0045, // radians turned per pixel dragged
    touchSensitivity: 0.0065, // fingers move fewer pixels for the same turn
    turnDamping: 16, // how quickly the view catches up with a drag (per second)
    glide: 6, // how quickly a flick's glide dies away (per second)
    maxGlide: 3, // radians per second at most
    phiMin: Math.PI * 0.2, // highest view: looking down at about 54°
    phiMax: Math.PI * 0.56, // lowest view: looking up a little
    distance: 8,
    distanceMin: 4.5,
    distanceMax: 16,
    zoomDamping: 10,
    wheelZoom: 0.0012, // share of the distance per wheel pixel
    followAcross: 14, // how tightly the camera follows the player along the ground
    followUp: 5, // and up and down (looser: jumps do not jolt it)
    maxLag: 1.8, // metres the view may trail the player up or down
    clearance: 0.9, // metres the camera keeps above the ground
    liftDamping: 9,
}

/** Move `current` towards `target` by exponential smoothing at `rate` per second, the same at any frame rate. */
export function damp(current, target, rate, dt)
{
    return target + (current - target) * Math.exp(-rate * dt)
}

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/** A fresh orbit: the view's current and target angles and distance, and any glide after a flick. */
export function createOrbit(theta = 0, phi = Math.PI * 0.38, distance = ORBIT.distance)
{
    return { theta, phi, distance, targetTheta: theta, targetPhi: phi, targetDistance: distance, spinTheta: 0, spinPhi: 0, velocity: { theta: 0, phi: 0 } }
}

/**
 * One frame of the orbit. `drag` is { x, y, touch, held } in pixels moved this frame (held: a
 * pointer is down), `zoom` a multiplier for the distance (1: none), `invert` flips up and down,
 * `calm` stops the glide after a flick (less motion on screen).
 */
export function stepOrbit(orbit, { drag = { x: 0, y: 0, touch: false, held: false }, zoom = 1, invert = false, sensitivity = 1, calm = false } = {}, dt, settings = ORBIT)
{
    dt = Math.min(dt, 0.1)
    const per = (drag.touch ? settings.touchSensitivity : settings.sensitivity) * sensitivity
    const dTheta = -drag.x * per
    const dPhi = -drag.y * per * (invert ? -1 : 1)
    if(drag.held)
    {
        orbit.targetTheta += dTheta
        orbit.targetPhi += dPhi
        // remember how fast it is turning, for a glide when let go
        if(dt > 0)
        {
            const k = 1 - Math.exp(-25 * dt)
            orbit.velocity.theta += (dTheta / dt - orbit.velocity.theta) * k
            orbit.velocity.phi += (dPhi / dt - orbit.velocity.phi) * k
        }
    }
    else if(calm)
    {
        orbit.velocity.theta = 0
        orbit.velocity.phi = 0
    }
    else
    {
        // a flick glides on, slowing down
        orbit.velocity.theta = clamp(orbit.velocity.theta, -settings.maxGlide, settings.maxGlide)
        orbit.velocity.phi = clamp(orbit.velocity.phi, -settings.maxGlide, settings.maxGlide)
        orbit.targetTheta += orbit.velocity.theta * dt
        orbit.targetPhi += orbit.velocity.phi * dt
        const fade = Math.exp(-settings.glide * dt)
        orbit.velocity.theta *= fade
        orbit.velocity.phi *= fade
    }
    // the tilt stops at its limits (and the glide with it); the damping below eases into them
    if(orbit.targetPhi < settings.phiMin || orbit.targetPhi > settings.phiMax)
        orbit.velocity.phi = 0
    orbit.targetPhi = clamp(orbit.targetPhi, settings.phiMin, settings.phiMax)
    orbit.targetDistance = clamp(orbit.targetDistance * zoom, settings.distanceMin, settings.distanceMax)

    orbit.theta = damp(orbit.theta, orbit.targetTheta, settings.turnDamping, dt)
    orbit.phi = damp(orbit.phi, orbit.targetPhi, settings.turnDamping, dt)
    orbit.distance = damp(orbit.distance, orbit.targetDistance, settings.zoomDamping, dt)
    return orbit
}

/**
 * Follow the player's point `to` ([x, y, z]) from `focus` (updated in place): tightly along the
 * ground, more loosely up and down, never trailing more than `maxLag` metres vertically.
 */
export function follow(focus, to, dt, settings = ORBIT, calm = false)
{
    dt = Math.min(dt, 0.1)
    focus[0] = damp(focus[0], to[0], settings.followAcross, dt)
    focus[2] = damp(focus[2], to[2], settings.followAcross, dt)
    // a calm camera follows up and down as steadily as along the ground
    focus[1] = clamp(damp(focus[1], to[1], calm ? settings.followAcross : settings.followUp, dt), to[1] - settings.maxLag, to[1] + settings.maxLag)
    // a teleport (loading a place, changing valley): jump straight there
    if(Math.hypot(focus[0] - to[0], focus[2] - to[2]) > 20)
        focus.splice(0, 3, ...to)
    return focus
}
