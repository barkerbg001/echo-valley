// Grut's cave: dug into a mountain near his home, different in every valley, walked through from
// the mouth to the deepest level, with whole walls and a camera that stays inside.
import { describe, it, expect } from 'vitest'
import { campFor, terrainSampler } from '../sources/Game/State/campLogic.js'
import { residentsFor } from '../sources/Game/State/favoursLogic.js'
import { WATER } from '../sources/Game/State/waterLogic.js'
import { PLAYER_RADIUS, resolve } from '../sources/Game/State/collisionLogic.js'
import { CAVE, DIRS, caveFor, cellAt, cellMiddle, groundIn, step, roomBehind, toWorld, toLocal } from '../sources/Game/State/caveLogic.js'

const seeds = Array.from({ length: 24 }, (_, i) => `cave-${i}`).concat(['p', 'echo', 'moo'])
const built = new Map()
const build = (seed) =>
{
    if(!built.has(seed))
    {
        const elevation = terrainSampler(seed)
        const camp = campFor(seed, elevation)
        const homes = residentsFor(seed, camp, elevation)
        built.set(seed, { elevation, camp, homes, cave: caveFor(seed, camp, elevation, homes) })
    }
    return built.get(seed)
}

const middleOf = (cave, cell) =>
{
    const m = cellMiddle(cell.i, cell.j)
    return toWorld(cave, m.x, m.z)
}

/** The way from the first cell to every other, through the open sides. */
function ways(cave)
{
    const from = new Map([[0, null]])
    const queue = [0]
    while(queue.length)
    {
        const id = queue.shift()
        for(const link of Object.values(cave.cells[id].links))
            if(link !== 'outside' && !from.has(link))
            {
                from.set(link, id)
                queue.push(link)
            }
    }
    return from
}

/** Walk from where you are towards (tx, tz) in small steps, the way the player does. */
function walk(cave, at, tx, tz)
{
    let { x, z, cell } = at
    let y = cell ? groundIn(cave, cell, x, z) : null
    let jump = 0
    for(let k = 0; k < 400 && cell; k++)
    {
        const d = Math.hypot(tx - x, tz - z)
        if(d < 0.05)
            break
        const s = Math.min(0.1, d)
        ;({ x, z, cell } = step(cave, cell, x + (tx - x) / d * s, z + (tz - z) / d * s))
        if(!cell)
            break
        const ground = groundIn(cave, cell, x, z)
        jump = Math.max(jump, Math.abs(ground - y))
        y = ground
    }
    return { x, z, cell, y, jump }
}

describe('where the cave is', () =>
{
    it('cut into a mountainside near Grut, on dry ground, away from camp', () =>
    {
        for(const seed of seeds)
        {
            const { cave, camp, homes } = build(seed)
            expect(cave.y, seed).toBeGreaterThan(WATER.level + 1)
            expect(Math.hypot(cave.x - homes.o.homeX, cave.z - homes.o.homeZ), seed).toBeLessThan(240)
            expect(Math.hypot(cave.middle.x - camp.x, cave.middle.z - camp.z), seed).toBeGreaterThan(30)
            expect(cave.trench, seed).toBeGreaterThanOrEqual(1)
            expect(cave.trench, seed).toBeLessThanOrEqual(CAVE.trench)
        }
    })

    it('is the same every time for a seed, and different from valley to valley', () =>
    {
        const a = caveFor('p', build('p').camp, build('p').elevation, build('p').homes)
        expect(a.cells.map((c) => [c.i, c.j, c.level])).toEqual(build('p').cave.cells.map((c) => [c.i, c.j, c.level]))
        const shapes = new Set(seeds.map((s) => build(s).cave.cells.map((c) => `${c.i},${c.j},${c.level}`).join(' ')))
        expect(shapes.size).toBe(seeds.length)
        const depths = new Set(seeds.map((s) => build(s).cave.levels))
        expect(depths.size).toBeGreaterThanOrEqual(3) // shallow caves and deep ones
    })

    it('every room is under the mountain, and the deepest floor is above the water', () =>
    {
        for(const seed of seeds)
        {
            const { cave, elevation } = build(seed)
            for(const cell of cave.cells.filter((c) => c.kind !== 'trench'))
            {
                const p = middleOf(cave, cell)
                expect(elevation(p.x, p.z), `${seed} ${cell.i},${cell.j}`).toBeGreaterThan(cell.ceiling + CAVE.cover - 0.01)
                expect(Math.min(cell.floor, cell.to ?? Infinity), seed).toBeGreaterThan(WATER.level)
            }
        }
    })

    it('has Grut\'s den on the top level, and a room or two to each level', () =>
    {
        for(const seed of seeds)
        {
            const { cave } = build(seed)
            expect(cave.rooms[0].kind).toBe('den')
            expect(cave.rooms[0].level).toBe(0)
            for(let level = 0; level < cave.levels; level++)
                expect(cave.rooms.some((r) => r.level === level), seed).toBe(true)
        }
    })
})

describe('getting about', () =>
{
    it('every cell can be reached from the mouth, and every way through goes both ways', () =>
    {
        for(const seed of seeds)
        {
            const { cave } = build(seed)
            expect(ways(cave).size, seed).toBe(cave.cells.length)
            for(const cell of cave.cells)
                for(const [dir, link] of Object.entries(cell.links))
                    if(link !== 'outside')
                        expect(cave.cells[link].links[DIRS[dir].back], seed).toBe(cell.id)
        }
    })

    it('you can walk in from the hillside to the deepest cell, the floor running on without a step', () =>
    {
        for(const seed of seeds)
        {
            const { cave } = build(seed)
            const from = ways(cave)
            const deepest = cave.cells.reduce((a, b) => (b.floor < a.floor ? b : a))
            const route = []
            for(let id = deepest.id; id !== null; id = from.get(id))
                route.unshift(cave.cells[id])
            // in from outside: the floor at the mouth is the ground there
            const start = toWorld(cave, 0, -0.5)
            const entered = cellAt(cave, start.x, start.z, cave.y)
            expect(entered?.id, seed).toBe(0)
            let at = { x: start.x, z: start.z, cell: entered }
            let jump = 0
            for(const cell of route)
            {
                const m = middleOf(cave, cell)
                at = walk(cave, at, m.x, m.z)
                jump = Math.max(jump, at.jump)
            }
            expect(at.cell?.id, seed).toBe(deepest.id)
            expect(jump, seed).toBeLessThan(0.3)
            expect(at.y, seed).toBeCloseTo(deepest.floor, 5)
        }
    })

    it('the walls hold: walking at a wall stops short of it, in the same cell', () =>
    {
        for(const seed of seeds.slice(0, 8))
        {
            const { cave } = build(seed)
            for(const cell of cave.cells)
                for(const [dir, d] of Object.entries(DIRS))
                {
                    if(cell.links[dir] !== undefined)
                        continue
                    const m = cellMiddle(cell.i, cell.j)
                    const out = toWorld(cave, m.x + d.di * 9, m.z - d.dj * 9)
                    const mid = middleOf(cave, cell)
                    const end = walk(cave, { ...mid, cell }, out.x, out.z)
                    expect(end.cell?.id, `${seed} ${cell.i},${cell.j} ${dir}`).toBe(cell.id)
                    const l = toLocal(cave, end.x, end.z)
                    const across = d.di ? Math.abs(l.x - m.x) : Math.abs(-l.z + m.z)
                    expect(across).toBeCloseTo(CAVE.cell / 2 - CAVE.margin, 5)
                }
        }
    })

    it('you walk out of the mouth onto the hillside', () =>
    {
        const { cave } = build('p')
        const mid = middleOf(cave, cave.cells[0])
        const out = toWorld(cave, 0, 3)
        const end = walk(cave, { ...mid, cell: cave.cells[0] }, out.x, out.z)
        expect(end.cell).toBe(null)
    })

    it('from the hillside, the trench\'s sides stop you dropping in', () =>
    {
        for(const seed of seeds.slice(0, 8))
        {
            const { cave } = build(seed)
            for(const side of [-1, 1])
            {
                let p = toWorld(cave, side * 10, -cave.trench * CAVE.cell / 2)
                const to = toWorld(cave, 0, -cave.trench * CAVE.cell / 2)
                for(let k = 0; k < 200; k++)
                {
                    const d = Math.hypot(to.x - p.x, to.z - p.z)
                    p = resolve(p.x + (to.x - p.x) / d * 0.1, p.z + (to.z - p.z) / d * 0.1, PLAYER_RADIUS, cave.bodies, 0)
                }
                const l = toLocal(cave, p.x, p.z)
                expect(Math.abs(l.x), seed).toBeGreaterThan(CAVE.cell / 2)
            }
        }
    })
})

describe('in the cave', () =>
{
    it('the echoes are in the rooms, at head height, more on the deeper levels', () =>
    {
        for(const seed of seeds)
        {
            const { cave } = build(seed)
            for(const echo of cave.echoes)
            {
                const cell = cellAt(cave, echo.x, echo.z, echo.y - 1.1)
                expect(cell, seed).not.toBe(null)
                expect(echo.y - groundIn(cave, cell, echo.x, echo.z)).toBeCloseTo(1.1, 5)
            }
            for(let level = 1; level < cave.levels; level++)
                expect(cave.echoes.filter((e) => e.level === level).length).toBeGreaterThan(cave.echoes.filter((e) => e.level === level - 1).length)
        }
    })

    it('the props stand against the walls, clear of the way through', () =>
    {
        for(const seed of seeds)
        {
            const { cave } = build(seed)
            for(const prop of cave.props.filter((p) => p.radius > 0))
            {
                const cell = cave.cells[prop.cell]
                const m = cellMiddle(cell.i, cell.j)
                expect(Math.hypot(prop.lx - m.x, prop.lz - m.z), seed).toBeGreaterThan(1)
            }
        }
    })

    it('the camera stays inside: short of the walls, free out of the mouth and outside', () =>
    {
        const { cave } = build('p')
        const den = cave.cells.find((c) => c.kind === 'den')
        const focus = (() => { const m = middleOf(cave, den); return [m.x, den.floor + 1.6, m.z] })()
        for(const [dir, d] of Object.entries(DIRS))
        {
            const w = toWorld(cave, d.di, -d.dj)
            const room = roomBehind(cave, den, focus, w.x - cave.x, w.z - cave.z)
            if(den.links[dir] === undefined)
                expect(room, dir).toBeLessThan(CAVE.cell / 2)
            else
                expect(room, dir).toBeGreaterThan(CAVE.cell / 2)
        }
        // out of the mouth from the trench: nothing in the way
        const m = middleOf(cave, cave.cells[0])
        const out = toWorld(cave, 0, 1)
        expect(roomBehind(cave, cave.cells[0], [m.x, cave.y + 1.6, m.z], out.x - cave.x, out.z - cave.z)).toBe(Infinity)
        expect(roomBehind(cave, null, [0, 0, 0], 1, 0)).toBe(Infinity)
    })
})
