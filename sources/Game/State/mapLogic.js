// The valley map: it starts with the land round camp and fills in wherever you walk. The world is
// cut into square cells; a cell is explored once you have been within sight of its middle. The map
// draws the land under explored cells (water, meadow, hills, rock and snow, lit from the north-west)
// and leaves the rest as blank paper, fading softly at the edge of what you have seen.
// Plain JS with no Game imports, so it runs in Node tests.

export const MAP = {
    cell: 20, // metres a side
    sight: 70, // metres round you that you count as seen
    start: 150, // metres round camp shown from the start
    least: 320, // metres: the map never shows less than this across
    pad: 40, // metres of paper round what you have seen
}

export const cellKey = (cx, cz) => `${cx},${cz}`
export const cellOf = (x, z) => [Math.floor(x / MAP.cell), Math.floor(z / MAP.cell)]

/** Mark every cell whose middle is within `radius` of (x, z) as seen. Returns how many were new. */
export function reveal(seen, x, z, radius = MAP.sight)
{
    const c = MAP.cell
    let added = 0
    const [x0, z0] = cellOf(x - radius, z - radius)
    const [x1, z1] = cellOf(x + radius, z + radius)
    for(let cx = x0; cx <= x1; cx++)
        for(let cz = z0; cz <= z1; cz++)
        {
            if(Math.hypot((cx + 0.5) * c - x, (cz + 0.5) * c - z) > radius)
                continue
            const key = cellKey(cx, cz)
            if(!seen.has(key))
            {
                seen.add(key)
                added++
            }
        }
    return added
}

export const isSeen = (seen, x, z) => seen.has(cellKey(...cellOf(x, z)))

/** Whether (x, z) is in a seen cell or next to one: the land is painted that far, for the soft edge. */
export function nearSeen(seen, x, z)
{
    const [cx, cz] = cellOf(x, z)
    for(let i = -1; i <= 1; i++)
        for(let j = -1; j <= 1; j++)
            if(seen.has(cellKey(cx + i, cz + j)))
                return true
    return false
}

/** Square metres seen. */
export const area = (seen) => seen.size * MAP.cell * MAP.cell

/** The seen cells as plain data for saving: a flat list of cell numbers, x then z. */
export function packSeen(seen)
{
    const out = []
    for(const key of seen)
    {
        const [cx, cz] = key.split(',').map(Number)
        out.push(cx, cz)
    }
    return out
}

/** Saved cells read back; anything odd is skipped. */
export function unpackSeen(saved)
{
    const seen = new Set()
    if(!Array.isArray(saved))
        return seen
    for(let i = 0; i + 1 < saved.length; i += 2)
    {
        const [cx, cz] = [saved[i], saved[i + 1]]
        if(Number.isInteger(cx) && Number.isInteger(cz) && Math.abs(cx) < 1e5 && Math.abs(cz) < 1e5)
            seen.add(cellKey(cx, cz))
    }
    return seen
}

/**
 * The square of the world the map shows: everything seen plus a margin, at least MAP.least
 * across, as { x, z, size } (its north-west corner and side, in metres).
 */
export function frame(seen)
{
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity]
    for(const key of seen)
    {
        const [cx, cz] = key.split(',').map(Number)
        x0 = Math.min(x0, cx * MAP.cell)
        z0 = Math.min(z0, cz * MAP.cell)
        x1 = Math.max(x1, (cx + 1) * MAP.cell)
        z1 = Math.max(z1, (cz + 1) * MAP.cell)
    }
    if(!seen.size)
        [x0, z0, x1, z1] = [0, 0, 0, 0]
    const size = Math.max(MAP.least, x1 - x0 + MAP.pad * 2, z1 - z0 + MAP.pad * 2)
    return { x: (x0 + x1) / 2 - size / 2, z: (z0 + z1) / 2 - size / 2, size }
}

// map colours by ground height, low to high: [height, r, g, b]
const BANDS = [
    [-8, 52, 96, 140], // deep water
    [-0.6, 84, 142, 178], // shallows
    [0, 214, 200, 150], // shore sand
    [1, 132, 170, 96], // meadow
    [12, 104, 148, 80], // lowland woods and fields
    [24, 140, 150, 96], // hills
    [38, 150, 136, 118], // high rock
    [60, 236, 236, 240], // snow
]

/** The map's colour for ground at height `h`, as [r, g, b], blending between the bands. */
export function landColour(h)
{
    if(!(h > BANDS[0][0]))
        return BANDS[0].slice(1)
    for(let i = 1; i < BANDS.length; i++)
        if(h < BANDS[i][0])
        {
            const [a, b] = [BANDS[i - 1], BANDS[i]]
            // water stays flat: a sharp line at the shore
            const t = i === 2 ? 0 : (h - a[0]) / (b[0] - a[0])
            return [1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * t))
        }
    return BANDS[BANDS.length - 1].slice(1)
}

/**
 * Paint the map into `pixels` (RGBA, `width` square): land where seen (and a cell beyond, to fade
 * out over), lit by the slope, paper elsewhere. `elevation(x, z)` gives the ground height; `view` is a frame() square.
 */
export function paint(pixels, width, view, seen, elevation)
{
    const step = view.size / width
    const PAPER = [233, 221, 190]
    for(let py = 0; py < width; py++)
        for(let px = 0; px < width; px++)
        {
            const x = view.x + (px + 0.5) * step
            const z = view.z + (py + 0.5) * step
            const i = (py * width + px) * 4
            let colour = PAPER
            if(nearSeen(seen, x, z))
            {
                const h = elevation(x, z)
                colour = landColour(h)
                if(h > 0)
                {
                    // light from the north-west: slopes facing it brighter, the far side darker
                    const slope = (elevation(x - step, z - step) - h) / step
                    const light = Math.max(0.7, Math.min(1.3, 1 - slope * 0.9))
                    colour = colour.map((c) => Math.min(255, Math.round(c * light)))
                }
            }
            pixels[i] = colour[0]
            pixels[i + 1] = colour[1]
            pixels[i + 2] = colour[2]
            pixels[i + 3] = 255
        }
}
