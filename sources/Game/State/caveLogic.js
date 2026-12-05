// Grut's cave: dug into the side of a mountain near the orc wrestler's home. A cut in the hillside
// (the trench) leads to the mouth; inside, rooms of rock run back into the mountain, and in some
// valleys ramps lead down to more levels: sometimes he has dug out the whole mountain. Every valley's
// cave is different: where it is, how many levels, and what rooms (his den, a mushroom grotto, a
// crystal cave, a mine, a storeroom, a wrestling pit).
//
// The cave is a grid of cells, CAVE.cell metres square, in the cave's own frame: x across, z out of
// the mountain (the mouth faces +z). Cell (i, j) is i cells across and j cells in from the mouth.
// Every cell is under at least CAVE.cover metres of mountain, except the trench, which is open to
// the sky. The terrain is a height map, so it is only cut away over the trench (the terrain shader
// discards it there); the rooms sit inside the mountain under it. Plain JS, no Game imports.
import { unit } from './weatherTimeline.js'
import { WATER } from './waterLogic.js'

export const CAVE = {
    cell: 6, // metres, each cell is square
    room: 3.6, // floor to ceiling
    slab: 0.8, // rock between one level's ceiling and the next level's floor
    cover: 2, // metres of mountain over every ceiling, at least
    trench: 3, // at most this many open cells cut into the hillside before the mouth
    margin: 0.7, // how close the player's middle comes to a wall
    owner: 'o', // Grut, the orc wrestler
    levels: [0.4, 0.3, 0.18, 0.12], // the odds of 1, 2, 3 or 4 levels
    cells: [4, 8], // cells on a level (besides the trench and ramps)
    echoes: [3, 4, 5, 6], // echoes on each level: more the deeper you go
}
CAVE.storey = CAVE.room + CAVE.slab

export const ROOMS = {
    den: 'Grut’s den',
    grotto: 'the mushroom grotto',
    crystal: 'the crystal cave',
    mine: 'the mine',
    store: 'the storeroom',
    pit: 'the wrestling pit',
    hall: 'the hall',
    ramp: 'the ramp',
    trench: 'the way in',
}

/** The four ways out of a cell: N is further in, S back towards the mouth. */
export const DIRS = {
    N: { di: 0, dj: 1, back: 'S' },
    S: { di: 0, dj: -1, back: 'N' },
    E: { di: 1, dj: 0, back: 'W' },
    W: { di: -1, dj: 0, back: 'E' },
}

const CAMP_CLEAR = 40
const HOME_CLEAR = 12

// ---------------------------------------------------------------- the cave's frame

/** A point in the cave's frame (lx across, lz out of the mountain) to the valley. */
export function toWorld(cave, lx, lz)
{
    const s = Math.sin(cave.facing)
    const c = Math.cos(cave.facing)
    return { x: cave.x + lx * c + lz * s, z: cave.z - lx * s + lz * c }
}

/** A point of the valley in the cave's frame. */
export function toLocal(cave, x, z)
{
    const s = Math.sin(cave.facing)
    const c = Math.cos(cave.facing)
    const dx = x - cave.x
    const dz = z - cave.z
    return { x: dx * c - dz * s, z: dx * s + dz * c }
}

/** The middle of cell (i, j) in the cave's frame. */
export const cellMiddle = (i, j, cell = CAVE.cell) => ({ x: i * cell, z: -(j + 0.5) * cell })

/** Which cell a point of the cave's frame is in, and where in it: u across (+E), v in (+N), both within ±cell/2. */
export function cellOf(lx, lz, cell = CAVE.cell)
{
    const i = Math.round(lx / cell)
    const j = Math.floor(-lz / cell)
    return { i, j, u: lx - i * cell, v: -lz - (j + 0.5) * cell }
}

const key = (i, j) => `${i},${j}`

/** The floor of a cell at (u, v): level, or sloping along a ramp. */
export function floorIn(cell, u, v, size = CAVE.cell)
{
    if(!cell.dir)
        return cell.floor
    const along = { N: v, S: -v, E: u, W: -u }[cell.dir]
    const t = Math.min(1, Math.max(0, along / size + 0.5))
    return cell.from + (cell.to - cell.from) * t
}

// ---------------------------------------------------------------- where it goes

/** Whether the mountain covers a cell with a ceiling at `ceiling`: the ground all over it (and a little round it) is high enough. */
function covered(elevation, site, i, j, ceiling, cover = CAVE.cover, cell = CAVE.cell)
{
    const m = cellMiddle(i, j, cell)
    const reach = cell / 2 + 1
    for(const [a, b] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]])
    {
        const p = toWorld(site, m.x + a * reach, m.z + b * reach)
        if(elevation(p.x, p.z) < ceiling + cover)
            return false
    }
    return true
}

/** The highest ground along one edge of a cell (for the trench's walls). */
function edgeTop(elevation, site, i, j, dir, cell = CAVE.cell)
{
    const m = cellMiddle(i, j, cell)
    const d = DIRS[dir]
    const ex = m.x + d.di * cell / 2
    const ez = m.z - d.dj * cell / 2
    let top = -Infinity
    for(const t of [-0.5, -0.25, 0, 0.25, 0.5])
    {
        const p = toWorld(site, ex + (d.dj ? t * cell : 0), ez + (d.di ? t * cell : 0))
        top = Math.max(top, elevation(p.x, p.z))
    }
    return top
}

/**
 * A site for the mouth near (x, z): facing straight down the slope, with how many open trench cells
 * it takes to get under the mountain (0 if it never does within CAVE.trench).
 */
function siteAt(elevation, x, z, cave = CAVE)
{
    const h = 3
    const gx = (elevation(x + h, z) - elevation(x - h, z)) / (2 * h)
    const gz = (elevation(x, z + h) - elevation(x, z - h)) / (2 * h)
    const slope = Math.hypot(gx, gz)
    const facing = Math.atan2(-gx, -gz) // downhill, out of the mountain
    const y = elevation(x, z)
    const site = { x, z, y, facing, slope, trench: 0 }
    for(let a = 1; a <= cave.trench; a++)
        if(covered(elevation, site, 0, a, y + cave.room, cave.cover, cave.cell) && covered(elevation, site, 0, a + 1, y + cave.room, cave.cover, cave.cell))
        {
            site.trench = a
            break
        }
    return site
}

/**
 * Where the cave goes for a seed: the foot of a mountainside near Grut's home, facing down the
 * slope, away from camp, the other homes and anything in `avoid` ([{ x, z, gap }]).
 */
export function siteFor(gameSeed, camp, elevation, homes, avoid = [], cave = CAVE)
{
    const home = homes[cave.owner]
    const others = Object.values(homes).filter((h) => h.letter !== cave.owner)
    const seed = `${gameSeed}:cave`
    let best = null
    for(let k = 0; k < 700; k++)
    {
        const a = unit(seed, k * 2) * Math.PI * 2
        const r = 12 + Math.min(k, 500) * 0.4 + unit(seed, k * 2 + 1) * 12
        const site = siteAt(elevation, home.homeX + Math.sin(a) * r, home.homeZ + Math.cos(a) * r, cave)
        let score = r * 0.02 + site.trench * 0.6
        if(!site.trench)
            score += 1000
        if(site.y < WATER.level + 1.5)
            score += 1000
        // the ground in front of the mouth is not a cliff up or down
        const front = toWorld(site, 0, 5)
        const ahead = elevation(front.x, front.z)
        if(ahead > site.y + 0.6 || ahead < site.y - 4)
            score += 200
        const mid = toWorld(site, 0, -site.trench * cave.cell * 0.5)
        if(Math.hypot(mid.x - camp.x, mid.z - camp.z) < CAMP_CLEAR)
            score += 1000
        for(const other of others)
            if(Math.hypot(other.homeX - mid.x, other.homeZ - mid.z) < HOME_CLEAR + site.trench * cave.cell * 0.5)
                score += 500
        for(const spot of avoid)
            if(Math.hypot(spot.x - mid.x, spot.z - mid.z) < cave.cell * 2 + (spot.gap ?? 4))
                score += 500
        if(!best || score < best.score)
            best = { ...site, score }
        if(score < 1.4)
            break
    }
    return best
}

// ---------------------------------------------------------------- the layout

/**
 * The cave for a seed: { x, z, y (the floor at the mouth), facing, trench, levels, cells, grid,
 * rooms, echoes, props, lights, bodies, fence, entrance }. (x, z) is the middle of the mouth's
 * front edge, out on the hillside.
 */
export function caveFor(gameSeed, camp, elevation, homes, avoid = [], cave = CAVE)
{
    const site = siteFor(gameSeed, camp, elevation, homes, avoid, cave)
    const seed = `${gameSeed}:cave:layout`
    let n = 0
    const random = () => unit(seed, n++)
    const pick = (list) => list[Math.floor(random() * list.length)]

    const cells = []
    const taken = new Map() // `i,j` → cells there, any level
    const levelOf = new Map() // `i,j,level` → cell
    const takenAt = (i, j, level) => levelOf.has(`${i},${j},${level}`)
    const add = (cell, levels = [cell.level]) =>
    {
        cell.id = cells.length
        cells.push(cell)
        const k = key(cell.i, cell.j)
        if(!taken.has(k))
            taken.set(k, [])
        taken.get(k).push(cell)
        for(const level of levels)
            levelOf.set(`${cell.i},${cell.j},${level}`, cell)
        return cell
    }
    const floorOf = (level) => site.y - level * cave.storey
    const under = (i, j, ceiling) => covered(elevation, site, i, j, ceiling, cave.cover, cave.cell)

    // how deep: by the odds, but never down to the water, and never under a thin mountain
    let want = 1
    let roll = random()
    for(let l = 0; l < cave.levels.length; l++)
    {
        if(roll < cave.levels[l])
        {
            want = l + 1
            break
        }
        roll -= cave.levels[l]
    }
    const deepest = Math.max(0, Math.floor((site.y - WATER.level - 1) / cave.storey))
    want = Math.max(1, Math.min(want, deepest + 1))

    // the trench: open to the sky, cut straight in
    const trench = Math.max(1, site.trench || 1)
    for(let j = 0; j < trench; j++)
        add({ i: 0, j, level: 0, floor: site.y, kind: 'trench', open: true }, [0, 1, 2, 3])

    // a level: grow out from where you come in, cell by cell, under the mountain
    const grow = (start, level, count) =>
    {
        const mine = [start]
        const floor = floorOf(level)
        for(let tries = 0; tries < 200 && mine.length < count; tries++)
        {
            const from = pick(mine)
            const dir = pick(['N', 'N', 'E', 'W', 'S'])
            const d = DIRS[dir]
            const i = from.i + d.di
            const j = from.j + d.dj
            if(j < trench || takenAt(i, j, level) || !under(i, j, floor + cave.room))
                continue
            mine.push(add({ i, j, level, floor, kind: 'hall' }))
        }
        return mine
    }

    const levels = []
    let entry = add({ i: 0, j: trench, level: 0, floor: site.y, kind: 'hall' })
    for(let level = 0; level < want; level++)
    {
        const count = cave.cells[0] + Math.floor(random() * (cave.cells[1] - cave.cells[0] + 1))
        const mine = grow(entry, level, count)
        levels.push({ level, floor: floorOf(level), cells: mine })
        if(level + 1 >= want)
            break
        // a ramp down: two sloping cells from a cell on this level to a landing on the next
        const floor = floorOf(level)
        const below = floorOf(level + 1)
        let ramp = null
        const order = [...mine].sort((a, b) => (b.j - a.j) + (random() - 0.5) * 3)
        for(const from of order)
        {
            for(const dir of ['N', 'E', 'W'].sort(() => random() - 0.5))
            {
                const d = DIRS[dir]
                const steps = [1, 2, 3].map((s) => ({ i: from.i + d.di * s, j: from.j + d.dj * s }))
                const [a, b, land] = steps
                if(steps.some((c) => c.j < trench))
                    continue
                if([a, b].some((c) => takenAt(c.i, c.j, level) || takenAt(c.i, c.j, level + 1) || !under(c.i, c.j, floor + cave.room)))
                    continue
                if(takenAt(land.i, land.j, level + 1) || !under(land.i, land.j, below + cave.room))
                    continue
                ramp = { from, dir, a, b, land }
                break
            }
            if(ramp)
                break
        }
        if(!ramp)
            break
        const half = floor - cave.storey / 2
        add({ ...ramp.a, level, floor, from: floor, to: half, dir: ramp.dir, kind: 'ramp' }, [level, level + 1])
        add({ ...ramp.b, level, floor: half, from: half, to: below, dir: ramp.dir, kind: 'ramp', ceiling: floor + cave.room }, [level, level + 1])
        entry = add({ ...ramp.land, level: level + 1, floor: below, kind: 'hall' })
    }

    // every cell's ceiling and its ways out
    for(const cell of cells)
    {
        cell.ceiling = cell.ceiling ?? (cell.dir ? cell.from + cave.room : cell.floor + cave.room)
        cell.links = {}
    }
    const at = (i, j, level) => levelOf.get(`${i},${j},${level}`)
    for(const cell of cells)
    {
        for(const [dir, d] of Object.entries(DIRS))
        {
            const other = at(cell.i + d.di, cell.j + d.dj, cell.level) ?? at(cell.i + d.di, cell.j + d.dj, cell.level + 1)
            if(!other || other === cell)
                continue
            // level cells on the same level open into each other; a ramp opens only at its two ends
            const edge = (c, side) => (c.dir ? (side === c.dir ? c.to : side === DIRS[c.dir].back ? c.from : null) : c.floor)
            const mine = edge(cell, dir)
            const theirs = edge(other, d.back)
            if(mine === null || theirs === null || Math.abs(mine - theirs) > 0.05)
                continue
            // the trench's sides are rock; it opens only along its line
            if((cell.kind === 'trench' || other.kind === 'trench') && d.di)
                continue
            cell.links[dir] = other.id
        }
    }
    cells[0].links.S = 'outside'

    // rooms: Grut's den is the deepest-in hall at the top; the rest from the seed, by level
    const kinds = [['den'], ['grotto', 'store', 'pit'], ['mine', 'crystal', 'grotto'], ['crystal', 'mine']]
    const rooms = []
    for(const { level, cells: mine } of levels)
    {
        const halls = mine.filter((c) => c.kind === 'hall')
        if(!halls.length)
            continue
        const seeds = []
        if(level === 0)
        {
            const den = halls.reduce((a, b) => (b.j > a.j || (b.j === a.j && Math.abs(b.i) < Math.abs(a.i)) ? b : a))
            seeds.push({ cell: den, kind: 'den' })
            const other = halls.filter((c) => c !== den)
            if(other.length > 2)
                seeds.push({ cell: pick(other), kind: pick(kinds[1]) })
        }
        else
        {
            const choices = kinds[Math.min(level + 1, kinds.length - 1)]
            seeds.push({ cell: pick(halls), kind: pick(choices) })
            const other = halls.filter((c) => c !== seeds[0].cell)
            if(other.length > 2)
                seeds.push({ cell: pick(other), kind: pick([...choices, ...kinds[1]].filter((k) => k !== seeds[0].kind)) })
        }
        for(const cell of halls)
        {
            const near = seeds.reduce((a, b) => (Math.abs(b.cell.i - cell.i) + Math.abs(b.cell.j - cell.j) < Math.abs(a.cell.i - cell.i) + Math.abs(a.cell.j - cell.j) ? b : a))
            cell.kind = near.kind
        }
        for(const s of seeds)
            rooms.push({ kind: s.kind, level, name: ROOMS[s.kind] })
    }

    const out = { ...cave, x: site.x, z: site.z, y: site.y, facing: site.facing, owner: cave.owner, trench, levels: levels.length, cells, rooms }
    out.grid = taken
    out.entrance = toWorld(out, 0, 4)
    out.middle = toWorld(out, 0, -(trench + 1) * cave.cell)
    out.props = propsFor(out, random)
    out.lights = out.props.filter((p) => p.light)
    out.echoes = echoesFor(out, levels, random)
    // the trench's walls stand up to the hillside either side
    // (in three lengths along each side, so they follow the slope rather than stand up as slabs)
    for(const cell of cells.filter((c) => c.kind === 'trench'))
    {
        cell.walls = {}
        cell.sides = {}
        for(const dir of ['E', 'W', 'N'])
        {
            cell.walls[dir] = Math.max(cell.floor + cave.room, edgeTop(elevation, out, cell.i, cell.j, dir, cave.cell) + 0.3)
            cell.sides[dir] = [-1, 0, 1].map((k) =>
            {
                const m = cellMiddle(cell.i, cell.j, cave.cell)
                const d = DIRS[dir]
                const lx = m.x + d.di * cave.cell / 2 + (d.dj ? k * cave.cell / 3 : 0)
                const lz = m.z - d.dj * cave.cell / 2 + (d.di ? k * cave.cell / 3 : 0)
                let top = -Infinity
                for(const t of [-1.2, 0, 1.2])
                {
                    const p = toWorld(out, lx + (d.dj ? t : 0), lz + (d.di ? t : 0))
                    top = Math.max(top, elevation(p.x, p.z))
                }
                return { lx, lz, top: Math.max(cell.floor + 1, top + 0.3) }
            })
        }
    }
    out.bodies = outsideBodies(out)
    out.fence = [...out.bodies, ...frontBodies(out)]
    return out
}

/** Where the props go in each cell: against its walls, so the way through stays clear. */
function propsFor(cave, random)
{
    const SETS = {
        den: [['bed', 1.3], ['rug', 0], ['barrel', 0.5], ['torch', 0]],
        grotto: [['mushrooms', 0.8], ['mushrooms', 0.8], ['shroom', 0.5]],
        crystal: [['crystals', 0.8], ['crystals', 0.8], ['stalagmite', 0.5]],
        mine: [['cart', 0.9], ['timbers', 0], ['torch', 0]],
        store: [['crates', 0.9], ['barrel', 0.5], ['torch', 0]],
        pit: [['ring', 0], ['torch', 0]],
        hall: [['torch', 0], ['stalagmite', 0.5]],
        ramp: [['torch', 0]],
        trench: [],
    }
    const props = []
    const half = cave.cell / 2
    for(const cell of cave.cells)
    {
        const walls = Object.keys(DIRS).filter((d) => cell.links[d] === undefined)
        const set = SETS[cell.kind] ?? []
        const used = new Set()
        for(const [what, radius] of set)
        {
            let u = 0
            let v = 0
            let turn = 0
            if(what === 'rug' || what === 'ring')
            {
                // on the floor in the middle
                turn = Math.floor(random() * 4) * Math.PI / 2
            }
            else
            {
                const free = walls.filter((w) => !used.has(w) || what === 'torch')
                if(!free.length)
                    continue
                const wall = free[Math.floor(random() * free.length)]
                if(what !== 'torch')
                    used.add(wall)
                const d = DIRS[wall]
                const inset = what === 'torch' ? 0.45 : what === 'timbers' ? 0.3 : radius + 0.5
                const slide = (random() - 0.5) * (cave.cell - 2.4)
                u = d.di * (half - inset) + (d.dj ? slide : 0)
                v = d.dj * (half - inset) + (d.di ? slide : 0)
                turn = Math.atan2(-d.di, d.dj) // facing back into the cell
                if(what === 'cart' || what === 'timbers')
                {
                    u = d.di * (half - inset)
                    v = d.dj * (half - inset)
                }
            }
            const m = cellMiddle(cell.i, cell.j, cave.cell)
            const lx = m.x + u
            const lz = m.z - v
            const w = toWorld(cave, lx, lz)
            props.push({
                what, cell: cell.id, lx, lz, x: w.x, z: w.z, y: floorIn(cell, u, v, cave.cell), turn, radius,
                light: what === 'torch' ? '#ffb45a' : what === 'mushrooms' || what === 'shroom' ? '#7cf0d0' : what === 'crystals' ? '#a58cff' : null,
            })
        }
    }
    return props
}

/** The echoes: more on each level down, one to a cell where there is room. */
function echoesFor(cave, levels, random)
{
    const echoes = []
    for(const { level, cells } of levels)
    {
        const spots = cells.filter((c) => !c.dir)
        const count = cave.echoes[Math.min(level, cave.echoes.length - 1)]
        for(let k = 0; k < count && spots.length; k++)
        {
            const cell = spots[k % spots.length]
            const round = Math.floor(k / spots.length)
            const u = (random() - 0.5) * 2.4 + round * 0.8
            const v = (random() - 0.5) * 2.4
            const m = cellMiddle(cell.i, cell.j, cave.cell)
            const w = toWorld(cave, m.x + u, m.z - v)
            echoes.push({ id: `cave:${level}:${k}`, x: w.x, z: w.z, y: cell.floor + 1.1, lift: 1.1, high: false, level })
        }
    }
    return echoes
}

/** Upright bodies along the trench's sides and the cliff over the mouth, so no one walks off the hillside into it. */
function outsideBodies(cave)
{
    const out = []
    const half = cave.cell / 2
    const r = 0.6
    const along = (x0, z0, x1, z1) =>
    {
        const length = Math.hypot(x1 - x0, z1 - z0)
        const count = Math.ceil(length / (r * 1.4))
        for(let k = 0; k <= count; k++)
        {
            const p = toWorld(cave, x0 + (x1 - x0) * k / count, z0 + (z1 - z0) * k / count)
            out.push({ x: p.x, z: p.z, radius: r, height: 30, cave: true })
        }
    }
    const back = -cave.trench * cave.cell
    along(-half - r, 0, -half - r, back - r) // the trench's sides
    along(half + r, 0, half + r, back - r)
    along(-half - r, back - r, half + r, back - r) // over the mouth
    return out
}

/** A line across the trench's open end, for wanderers and animals (the player may walk in). */
function frontBodies(cave)
{
    const out = []
    const half = cave.cell / 2
    for(let x = -half; x <= half; x += 0.9)
    {
        const p = toWorld(cave, x, 0.3)
        out.push({ x: p.x, z: p.z, radius: 0.6, height: 30, cave: true })
    }
    return out
}

// ---------------------------------------------------------------- inside

/** The cell (x, z, y) is in, or null: the one whose floor is just under your feet. */
export function cellAt(cave, x, z, y)
{
    const l = toLocal(cave, x, z)
    const { i, j, u, v } = cellOf(l.x, l.z, cave.cell)
    const here = cave.grid.get(key(i, j))
    if(!here)
        return null
    let best = null
    let bestFloor = -Infinity
    for(const cell of here)
    {
        const floor = floorIn(cell, u, v, cave.cell)
        const top = cell.kind === 'trench' ? floor + 2.5 : cell.ceiling
        if(y >= floor - 0.8 && y <= top && floor > bestFloor)
        {
            best = cell
            bestFloor = floor
        }
    }
    return best
}

/** The floor under (x, z) in `cell`. */
export function groundIn(cave, cell, x, z)
{
    const l = toLocal(cave, x, z)
    const { u, v } = cellOf(l.x, l.z, cave.cell)
    return floorIn(cell, u, v, cave.cell)
}

/**
 * A step from (x, z) to (tx, tz) inside the cave, starting in `cell`: through the open sides into the
 * next cell, stopped by the walls. Returns { x, z, cell } (cell null once you walk out of the mouth).
 */
export function step(cave, cell, tx, tz, margin = CAVE.margin)
{
    const half = cave.cell / 2
    const l = toLocal(cave, tx, tz)
    let i = cell.i
    let j = cell.j
    const m = cellMiddle(i, j, cave.cell)
    let u = l.x - m.x
    let v = -l.z + m.z
    let now = cell
    const through = (dir) =>
    {
        const link = now.links[dir]
        if(link === undefined)
            return false
        if(link === 'outside')
        {
            now = null
            return true
        }
        now = cave.cells[link]
        return true
    }
    // across, then in or out: each side either lets you through or holds you
    if(u > half || u < -half)
    {
        const dir = u > 0 ? 'E' : 'W'
        if(through(dir))
        {
            if(!now)
                return { x: tx, z: tz, cell: null }
            u -= DIRS[dir].di * cave.cell
            i = now.i
        }
        else
            u = Math.sign(u) * (half - margin)
    }
    if(v > half || v < -half)
    {
        const dir = v > 0 ? 'N' : 'S'
        if(through(dir))
        {
            if(!now)
                return { x: tx, z: tz, cell: null }
            v -= DIRS[dir].dj * cave.cell
            j = now.j
        }
        else
            v = Math.sign(v) * (half - margin)
    }
    // keep off the walls of the cell you are in
    if(now.links.E === undefined)
        u = Math.min(u, half - margin)
    if(now.links.W === undefined)
        u = Math.max(u, -half + margin)
    if(now.links.N === undefined)
        v = Math.min(v, half - margin)
    if(now.links.S === undefined)
        v = Math.max(v, -half + margin)
    const c = cellMiddle(now.i, now.j, cave.cell)
    const w = toWorld(cave, c.x + u, c.z - v)
    return { x: w.x, z: w.z, cell: now }
}

/** Whether (x, z) is in the cave at height y (the trench counts). */
export function inside(cave, x, z, y)
{
    return !!cellAt(cave, x, z, y)
}

/**
 * How far the camera may stand back from `focus` ([x, y, z]) along the level direction (dx, dz),
 * starting in `cell`, and stay inside the cave: it follows the open sides from cell to cell and stops
 * short of the first wall. Infinity with no cell (outside), or once the line leaves by the mouth.
 */
export function roomBehind(cave, cell, focus, dx, dz, keep = 0.45)
{
    if(!cell)
        return Infinity
    const length = Math.hypot(dx, dz) || 1
    const ux = dx / length
    const uz = dz / length
    let now = cell
    const stride = 0.2
    for(let t = 0; t < 30; t += stride)
    {
        const x = focus[0] + ux * t
        const z = focus[2] + uz * t
        const l = toLocal(cave, x, z)
        const { i, j, u, v } = cellOf(l.x, l.z, cave.cell)
        if(i !== now.i || j !== now.j)
        {
            const di = i - now.i
            const dj = j - now.j
            const dir = Math.abs(di) >= Math.abs(dj) ? (di > 0 ? 'E' : 'W') : (dj > 0 ? 'N' : 'S')
            const link = now.links[dir]
            if(link === 'outside')
                return Infinity
            if(link === undefined || Math.abs(di) + Math.abs(dj) > 1)
                return Math.max(0.8, t - keep)
            now = cave.cells[link]
        }
        // too near a wall of this cell sideways
        const half = cave.cell / 2 - 0.25
        if((u > half && now.links.E === undefined) || (u < -half && now.links.W === undefined) || (v > half && now.links.N === undefined) || (v < -half && now.links.S === undefined))
            return Math.max(0.8, t - keep)
    }
    return 30
}

/** The lowest ceiling over the camera's line back (for keeping it under the roof). */
export function ceilingOver(cave, cell)
{
    if(!cell || cell.kind === 'trench')
        return Infinity
    return cell.ceiling
}
