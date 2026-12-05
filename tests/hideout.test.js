// Kage's hideout: where it stands, its levels (cellar, house, loft), its walls and its three secrets.
import { describe, it, expect } from 'vitest'

import { PLAN, HIDEOUT, hideoutFor, build, toWorld, toLocal, wallPosts, groundAt, levelAt, bodiesAt, inside, roomAt, trickAt, onHatch } from '../sources/Game/State/hideoutLogic.js'
import { terrainSampler, campFor } from '../sources/Game/State/campLogic.js'
import { residentsFor } from '../sources/Game/State/favoursLogic.js'
import { WATER } from '../sources/Game/State/waterLogic.js'

const SEEDS = ['echo', 'moo', 'ninja-1', 'valley-42', 'sprout']

describe('where the hideout stands', () =>
{
    it('is on dry ground a short walk from Kage’s home, its door towards it, clear of other homes', () =>
    {
        for(const seed of SEEDS)
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed)
            const homes = residentsFor(seed, camp, elevation)
            const hideout = hideoutFor(seed, camp, elevation, homes)
            const home = homes.r
            const far = Math.hypot(hideout.x - home.homeX, hideout.z - home.homeZ)
            expect(far).toBeGreaterThanOrEqual(HIDEOUT.near - 1)
            expect(far).toBeLessThan(120)
            const door = toWorld(hideout, 0, 6)
            const back = toWorld(hideout, 0, -6)
            expect(Math.hypot(door.x - home.homeX, door.z - home.homeZ)).toBeLessThan(Math.hypot(back.x - home.homeX, back.z - home.homeZ))
            for(const [lx, lz] of [[-6, -4.5], [6, -4.5], [-6, 4.5], [6, 4.5], [0, 0]])
            {
                const p = toWorld(hideout, lx, lz)
                expect(hideout.floor).toBeGreaterThan(elevation(p.x, p.z))
                expect(hideout.cellar).toBeGreaterThan(WATER.level)
            }
            expect(hideout.cellar).toBeLessThan(hideout.floor)
            expect(hideout.loft).toBeGreaterThan(hideout.floor + 1.5)
        }
    })

    it('is the same every time for a seed', () =>
    {
        const elevation = terrainSampler('moo')
        const camp = campFor('moo')
        const homes = residentsFor('moo', camp, elevation)
        expect(hideoutFor('moo', camp, elevation, homes)).toEqual(hideoutFor('moo', camp, elevation, homes))
    })

    it('turns plan points into the valley and back', () =>
    {
        const site = { x: 40, z: -12, facing: 1.1 }
        const w = toWorld(site, 3, -2)
        const back = toLocal(site, w.x, w.z)
        expect(back.x).toBeCloseTo(3)
        expect(back.z).toBeCloseTo(-2)
    })
})

// a hideout on flat ground at the origin, facing +z
const flat = build({ x: 0, z: 0, facing: 0, base: 1 })

describe('its walls', () =>
{
    it('leave the front door and the inner doorway open, and close the hidden rooms', () =>
    {
        const posts = wallPosts()
        const near = (x, z) => posts.some((p) => Math.hypot(p.x - x, p.z - z) < HIDEOUT.post + 0.2)
        expect(near(0, 4.5)).toBe(false) // the front door
        expect(near(-1, 0)).toBe(false) // into the back room
        expect(near(3.8, 0)).toBe(true) // the spinning wall is a wall
        expect(near(1.5, -2)).toBe(true) // the shadow room's side
        expect(near(-3.5, 0.5)).toBe(true) // the cellar's wall
    })

    it('in the cellar only its own walls count, and upstairs none of them do', () =>
    {
        const down = bodiesAt(flat, -3.5, 1, flat.cellar, 3)
        expect(down.length).toBeGreaterThan(0)
        expect(down.every((b) => b.level === 'cellar')).toBe(true)
        const up = bodiesAt(flat, -3.5, 1, flat.floor, 3)
        expect(up.some((b) => b.level === 'cellar')).toBe(false)
    })

    it('the loft’s chest only stands in the way up in the loft', () =>
    {
        const chest = PLAN.solid.find((s) => s.what === 'chest')
        expect(bodiesAt(flat, chest.x, chest.z, flat.floor, 1).some((b) => b.hideout === 'chest')).toBe(false)
        expect(bodiesAt(flat, chest.x, chest.z, flat.loft, 1).some((b) => b.hideout === 'chest')).toBe(true)
    })
})

describe('its floors', () =>
{
    it('stand you on the main floor indoors and on the porch, and slope down the steps', () =>
    {
        expect(groundAt(flat, 3, 2, flat.floor, 0.5)).toBe(flat.floor)
        expect(groundAt(flat, 0, 5, flat.floor, 0.5)).toBe(flat.floor)
        const mid = groundAt(flat, 0, (PLAN.steps[2] + PLAN.steps[3]) / 2, flat.floor, 0.5)
        expect(mid).toBeLessThan(flat.floor)
        expect(mid).toBeGreaterThan(0.5)
        expect(groundAt(flat, 0, 20, 0.5, 0.5)).toBe(0.5)
        expect(groundAt(flat, 0, 0, 0, null)).toBe(null)
    })

    it('drop you through the trapdoor into the cellar, and keep you there', () =>
    {
        const [hx0, hx1, hz0, hz1] = PLAN.hatch
        const hx = (hx0 + hx1) / 2
        const hz = (hz0 + hz1) / 2
        expect(onHatch(flat, hx, hz)).toBe(true)
        expect(groundAt(flat, hx, hz, flat.floor, 0.5)).toBe(flat.cellar)
        // beside the trapdoor the floor holds, upstairs; downstairs the cellar floor is under you
        expect(groundAt(flat, -2, 3.4, flat.floor, 0.5)).toBe(flat.floor)
        expect(groundAt(flat, -2, 3.4, flat.cellar, 0.5)).toBe(flat.cellar)
        expect(levelAt(flat, -2, 3.4, flat.cellar)).toBe('cellar')
        expect(roomAt(flat, -2, 3.4, flat.cellar).id).toBe('cellar')
    })

    it('hold you on the loft once you are up there, and not before', () =>
    {
        expect(groundAt(flat, -3, -2, flat.floor, 0.5)).toBe(flat.floor)
        expect(groundAt(flat, -3, -2, flat.loft, 0.5)).toBe(flat.loft)
        expect(roomAt(flat, -3, -2, flat.loft).id).toBe('loft')
        expect(roomAt(flat, -3, -2, flat.floor).id).toBe('back')
    })

    it('knows the rooms and indoors', () =>
    {
        expect(roomAt(flat, 3, 2, flat.floor).id).toBe('shed')
        expect(roomAt(flat, 4, -2, flat.floor).id).toBe('shadow')
        expect(roomAt(flat, 0, 9, 1)).toBe(null)
        expect(inside(flat, 0, 0)).toBe(true)
        expect(inside(flat, 0, 9)).toBe(false)
    })
})

describe('its secrets', () =>
{
    it('the spinning wall takes you through, both ways', () =>
    {
        const s = PLAN.spin
        const through = trickAt(flat, s.x, s.front, flat.floor)
        expect(through.id).toBe('spin')
        expect(roomAt(flat, through.to.x, through.to.z, through.to.y).id).toBe('shadow')
        const back = trickAt(flat, s.x, s.back, flat.floor)
        expect(roomAt(flat, back.to.x, back.to.z, back.to.y).id).toBe('shed')
    })

    it('the hidden ladder takes you up to the loft', () =>
    {
        const up = trickAt(flat, PLAN.ladder.x, PLAN.ladder.z, flat.floor)
        expect(up.id).toBe('ladder')
        expect(up.to.y).toBe(flat.loft)
        expect(roomAt(flat, up.to.x, up.to.z, up.to.y).id).toBe('loft')
    })

    it('the cellar ladder takes you up beside the trapdoor, not onto it', () =>
    {
        const up = trickAt(flat, PLAN.cellarLadder.x, PLAN.cellarLadder.z, flat.cellar)
        expect(up.id).toBe('climb')
        expect(onHatch(flat, up.to.x, up.to.z)).toBe(false)
        expect(levelAt(flat, up.to.x, up.to.z, up.to.y)).toBe('house')
        expect(groundAt(flat, up.to.x, up.to.z, up.to.y, 0.5)).toBe(flat.floor)
    })

    it('nothing to use out in the yard or in the middle of a room', () =>
    {
        expect(trickAt(flat, 0, 9, 1)).toBe(null)
        expect(trickAt(flat, 0, 2.5, flat.floor)).toBe(null)
    })

    it('has five stars, each on a floor you can stand on', () =>
    {
        expect(flat.stars).toHaveLength(5)
        for(const [i, star] of flat.stars.entries())
        {
            const level = PLAN.stars[i].level
            if(level !== 'ground')
                expect(levelAt(flat, star.x, star.z, star.y)).toBe(level)
        }
    })
})
