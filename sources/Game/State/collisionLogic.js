// Solid bodies: the player cannot walk through people or animals. Every body is an upright
// cylinder (a circle on the ground with a height), which suits blocky characters and keeps the
// maths cheap. Plain JS with no Game imports, so it runs in Node tests.

export const PLAYER_RADIUS = 0.35 // metres

/** Body sizes, in metres: radius on the ground and standing height. */
export const BODIES = {
    person: { radius: 0.35, height: 1.8 },
    deer: { radius: 0.55, height: 1.5 },
    goat: { radius: 0.45, height: 1 },
    rabbit: { radius: 0.25, height: 0.35 },
}

/**
 * Move a circle at (x, z) of `radius` out of every obstacle it overlaps, so it ends up touching
 * them instead. Obstacles are { x, z, radius, height, base }; one the player is above (their feet
 * higher than its top, `feet` being the player's height above the ground) is jumped over and
 * ignored. Pushing straight out of each one lets the player slide around a body rather than
 * stopping dead. Returns { x, z, hit } where `hit` is the obstacle pushed against, if any.
 */
export function resolve(x, z, radius, obstacles, feet = 0)
{
    let hit = null
    // a few passes settle the case of being squeezed between two bodies
    for(let pass = 0; pass < 3; pass++)
    {
        let moved = false
        for(const o of obstacles)
        {
            if(feet >= o.height)
                continue // high enough to clear it
            const dx = x - o.x
            const dz = z - o.z
            const reach = radius + o.radius
            const distanceSquared = dx * dx + dz * dz
            if(distanceSquared >= reach * reach)
                continue
            const distance = Math.sqrt(distanceSquared)
            if(distance < 1e-6)
            {
                // exactly on top of it: step out to the east
                x = o.x + reach
            }
            else
            {
                const push = (reach - distance) / distance
                x += dx * push
                z += dz * push
            }
            hit = o
            moved = true
        }
        if(!moved)
            break
    }
    return { x, z, hit }
}

/** Whether a body at (x, z) of `radius` would overlap a circle at (ox, oz) of `otherRadius`. */
export function overlaps(x, z, radius, ox, oz, otherRadius)
{
    const reach = radius + otherRadius
    return (x - ox) * (x - ox) + (z - oz) * (z - oz) < reach * reach
}
