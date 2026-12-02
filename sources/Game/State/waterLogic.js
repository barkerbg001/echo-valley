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
