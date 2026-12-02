// Mountain trails: worn earth paths from camp up into the hills. For each valley the higher peaks
// round camp are looked at (spread out in different directions), and a trail is found up to each
// of the first few that can be walked to, the way a walker would go: never through water, and
// taking a steep face at an angle, so it zig-zags up the mountainside. The trails are drawn on the
// ground (no grass on them) and kept clear of trees and rocks.
// Plain JS with no Game imports, so it runs in Node tests.

export const TRAIL = {
    reach: 700, // metres from camp: peaks this close can have a trail
    grid: 40, // metres between the spots looked at for peaks
    peaks: 3, // trails per valley at most
    climb: 22, // metres a peak must rise above camp to be worth a trail
    spread: Math.PI / 3, // radians kept between the directions of two trails
    step: 6, // metres between a trail's points
    cell: 8, // metres: the grid a trail's way is found on
    dry: 0.4, // ground lower than this is water
    width: 1.6, // metres across
    steep: 9, // how much a trail would rather go round than straight up (cost per unit of slope²)
}

/**
 * The peaks round (cx, cz) worth climbing: high points (no higher spot round them) well above camp,
 * the highest first, each in a different direction. A few more than there are trails, as some may
 * be across water. [{ x, z, height }].
 */
export function peaksNear(elevation, cx, cz, base = elevation(cx, cz))
{
    const found = []
    const g = TRAIL.grid
    for(let x = -TRAIL.reach; x <= TRAIL.reach; x += g)
        for(let z = -TRAIL.reach; z <= TRAIL.reach; z += g)
        {
            if(Math.hypot(x, z) > TRAIL.reach || Math.hypot(x, z) < 120)
                continue
            const px = cx + x
            const pz = cz + z
            const h = elevation(px, pz)
            if(!(h > base + TRAIL.climb))
                continue
            let top = true
            for(let dx = -1; dx <= 1 && top; dx++)
                for(let dz = -1; dz <= 1; dz++)
                    if((dx || dz) && elevation(px + dx * g, pz + dz * g) > h)
                    {
                        top = false
                        break
                    }
            if(top)
                found.push({ x: px, z: pz, height: h })
        }
    found.sort((a, b) => b.height - a.height)
    const picked = []
    for(const peak of found)
    {
        const angle = Math.atan2(peak.x - cx, peak.z - cz)
        const apart = picked.every((p) => Math.abs(Math.atan2(Math.sin(angle - p.angle), Math.cos(angle - p.angle))) >= TRAIL.spread)
        if(apart)
            picked.push({ ...peak, angle })
        if(picked.length >= TRAIL.peaks * 3)
            break
    }
    return picked.map(({ x, z, height }) => ({ x, z, height }))
}

/** A small binary heap of [priority, value], lowest priority first. */
function heap()
{
    const items = []
    return {
        get size() { return items.length },
        push(priority, value)
        {
            items.push([priority, value])
            let i = items.length - 1
            while(i > 0)
            {
                const parent = (i - 1) >> 1
                if(items[parent][0] <= items[i][0])
                    break
                ;[items[parent], items[i]] = [items[i], items[parent]]
                i = parent
            }
        },
        pop()
        {
            const top = items[0]
            const last = items.pop()
            if(items.length)
            {
                items[0] = last
                let i = 0
                for(;;)
                {
                    const l = i * 2 + 1
                    const r = l + 1
                    let m = i
                    if(l < items.length && items[l][0] < items[m][0]) m = l
                    if(r < items.length && items[r][0] < items[m][0]) m = r
                    if(m === i)
                        break
                    ;[items[m], items[i]] = [items[i], items[m]]
                    i = m
                }
            }
            return top[1]
        },
    }
}

/**
 * A trail from `from` to `to` ({ x, z }): the way a walker would go, found on a grid of
 * `TRAIL.cell`-metre squares (A*). Water can't be crossed; climbing costs more the steeper it is
 * (slope², so a steep face is taken at an angle and the trail zig-zags), and going downhill a
 * little. The route is smoothed and laid out a step apart. Returns null if there's no way there.
 */
export function trailTo(elevation, from, to)
{
    const cell = TRAIL.cell
    const half = Math.ceil((Math.hypot(to.x - from.x, to.z - from.z) / 2 + 160) / cell)
    const size = half * 2 + 1
    const ox = (from.x + to.x) / 2 - half * cell
    const oz = (from.z + to.z) / 2 - half * cell
    const heights = new Float32Array(size * size).fill(NaN)
    const heightAt = (k) =>
    {
        if(Number.isNaN(heights[k]))
            heights[k] = elevation(ox + (k % size) * cell, oz + Math.floor(k / size) * cell)
        return heights[k]
    }
    const cellOf = (p) => Math.round((p.z - oz) / cell) * size + Math.round((p.x - ox) / cell)
    const start = cellOf(from)
    const goal = cellOf(to)
    const gi = goal % size
    const gj = Math.floor(goal / size)
    const cost = new Float64Array(size * size).fill(Infinity)
    const came = new Int32Array(size * size).fill(-1)
    const open = heap()
    cost[start] = 0
    open.push(0, start)
    while(open.size)
    {
        const k = open.pop()
        if(k === goal)
            break
        const i = k % size
        const j = Math.floor(k / size)
        const here = heightAt(k)
        for(let di = -1; di <= 1; di++)
            for(let dj = -1; dj <= 1; dj++)
            {
                const ni = i + di
                const nj = j + dj
                if((!di && !dj) || ni < 0 || nj < 0 || ni >= size || nj >= size)
                    continue
                const n = nj * size + ni
                const h = heightAt(n)
                if(!(h > TRAIL.dry))
                    continue
                const length = Math.hypot(di, dj) * cell
                const slope = (h - here) / length
                const through = cost[k] + length * (1 + TRAIL.steep * slope * slope + Math.max(0, -slope) * 0.2)
                if(through < cost[n])
                {
                    cost[n] = through
                    came[n] = k
                    open.push(through + Math.hypot(ni - gi, nj - gj) * cell, n)
                }
            }
    }
    if(!Number.isFinite(cost[goal]))
        return null

    // back from the top to the start
    let route = []
    for(let k = goal; k !== -1; k = came[k])
        route.push({ x: ox + (k % size) * cell, z: oz + Math.floor(k / size) * cell })
    route.reverse()
    route[0] = { x: from.x, z: from.z }
    route[route.length - 1] = { x: to.x, z: to.z }
    // soften the grid's corners, keeping the ends
    for(let pass = 0; pass < 2; pass++)
    {
        const soft = [route[0]]
        for(let i = 0; i < route.length - 1; i++)
        {
            const a = route[i]
            const b = route[i + 1]
            soft.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 })
        }
        soft.push(route[route.length - 1])
        route = soft
    }
    // a point every step along the way
    const points = [{ ...route[0] }]
    let since = 0 // metres walked since the last point
    for(let i = 1; i < route.length; i++)
    {
        const a = route[i - 1]
        const b = route[i]
        const length = Math.hypot(b.x - a.x, b.z - a.z)
        let at = TRAIL.step - since
        while(at <= length)
        {
            points.push({ x: a.x + (b.x - a.x) * (at / length), z: a.z + (b.z - a.z) * (at / length) })
            at += TRAIL.step
        }
        since = length - (at - TRAIL.step)
    }
    const last = points[points.length - 1]
    if(Math.hypot(last.x - to.x, last.z - to.z) > 0.5)
        points.push({ x: to.x, z: to.z })
    return points
}

/** The trails of a valley: from camp up to its peaks. [{ to: { x, z, height }, points }]. */
export function trailsFor(elevation, camp)
{
    const out = []
    for(const peak of peaksNear(elevation, camp.x, camp.z))
    {
        // start at the edge of camp, on the side facing the peak, not in the fire
        const a = Math.atan2(peak.x - camp.x, peak.z - camp.z)
        const start = { x: camp.x + Math.sin(a) * 14, z: camp.z + Math.cos(a) * 14 }
        const points = trailTo(elevation, start, peak)
        if(points && points.length > 3)
            out.push({ to: peak, points })
        if(out.length >= TRAIL.peaks)
            break // the highest few that can be walked to (some are across water)
    }
    return out
}

/** How far (x, z) is from the nearest trail's centre line (Infinity with no trails). */
export function distanceToTrail(trails, x, z)
{
    let best = Infinity
    for(const trail of trails)
    {
        const p = trail.points
        for(let i = 1; i < p.length; i++)
        {
            const ax = p[i - 1].x
            const az = p[i - 1].z
            const dx = p[i].x - ax
            const dz = p[i].z - az
            const length = dx * dx + dz * dz || 1
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length))
            best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz))
        }
    }
    return best
}
