// Repainting the valley: each valley starts a little faded (straw-tinted grass), the camp is the
// one lush spot, and every favour done sends colour back out round that friend's home and along
// the way from there to camp. As more friends come home the whole valley brightens, and with
// everyone home it is in full colour. Liveliness never falls.
//
// The shaders (partials/getRestore.glsl) do the same sums per vertex; this is the plain-JS copy,
// so the rules are tested in Node and the view can feed the shaders.

export const RESTORE = {
    fade: 0.55, // how faded the untouched valley is at the start (0: not at all, 1: straw-grey)
    campRadius: 20, // the camp is lush from the start
    homeRadius: 28, // colour returns this far round a friend's home
    pathWidth: 6, // and along a trail this wide from their home to camp
    grow: 4, // seconds a fresh patch takes to spread to its full size
    slots: 18, // the most patches the shaders know about (everyone but the player)
}

const smoothstep = (a, b, x) =>
{
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
}

/** How lively the valley is: the share of friends who have been helped, 0 to 1. */
export function liveliness(done, total)
{
    return total > 0 ? Math.min(1, done / total) : 1
}

/** How faded the untouched valley is, for a liveliness: less with every friend helped, none at the end. */
export function baseFade(lively, settings = RESTORE)
{
    return settings.fade * Math.pow(1 - Math.min(1, Math.max(0, lively)), 0.6)
}

/**
 * The patches for the friends helped so far: { x, z, toX, toZ, grow } each, from their home towards
 * camp. `done` is [{ letter, at }] (at: when it was done, in game seconds, or -Infinity for long
 * ago); `homes` maps letters to { homeX, homeZ }. Fresh patches grow over `grow` seconds.
 */
export function patchesFor(done, homes, camp, now, settings = RESTORE)
{
    return done
        .filter(({ letter }) => homes[letter])
        .slice(0, settings.slots)
        .map(({ letter, at }) => ({
            letter,
            x: homes[letter].homeX,
            z: homes[letter].homeZ,
            toX: camp.x,
            toZ: camp.z,
            grow: Math.min(1, Math.max(0, (now - at) / settings.grow)),
        }))
}

/** How restored (x, z) is: 1 in full colour, 0 untouched. The same sum as the shaders. */
export function restoreAt(x, z, camp, patches, settings = RESTORE)
{
    let r = 1 - smoothstep(settings.campRadius * 0.7, settings.campRadius, Math.hypot(x - camp.x, z - camp.z))
    for(const p of patches)
    {
        if(p.grow <= 0)
            continue
        const radius = settings.homeRadius * p.grow
        r = Math.max(r, 1 - smoothstep(radius * 0.6, radius, Math.hypot(x - p.x, z - p.z)))
        // the trail reaches from home towards camp as it grows
        const bx = p.x + (p.toX - p.x) * p.grow
        const bz = p.z + (p.toZ - p.z) * p.grow
        const abx = bx - p.x
        const abz = bz - p.z
        const t = Math.min(1, Math.max(0, ((x - p.x) * abx + (z - p.z) * abz) / Math.max(abx * abx + abz * abz, 1e-4)))
        const d = Math.hypot(x - (p.x + abx * t), z - (p.z + abz * t))
        r = Math.max(r, 1 - smoothstep(settings.pathWidth * 0.5, settings.pathWidth, d))
    }
    return r
}

/** How faded (x, z) looks: the valley's fade, less wherever colour has returned. */
export function fadeAt(x, z, camp, patches, lively, settings = RESTORE)
{
    return baseFade(lively, settings) * (1 - restoreAt(x, z, camp, patches, settings))
}
