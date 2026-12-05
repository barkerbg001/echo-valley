// The karate cow: catches you if you stand still, chops three times, knocks you, and leaves; you can outrun her.
import { describe, it, expect } from 'vitest'

import { COW, CALVES, createCow, stepCow, arrivalSpot, nextVisit, pose, createCalves, stepCalves, slotFor, calfPose } from '../sources/Game/State/karateCowLogic.js'

const run = (cow, seconds, who, dt = 1 / 30) =>
{
    const events = []
    for(let t = 0; t < seconds && cow.mode !== 'gone'; t += dt)
    {
        if(who.vx !== undefined)
        {
            who.x += who.vx * dt
            who.z += (who.vz ?? 0) * dt
        }
        for(const event of stepCow(cow, dt, who))
            events.push(event)
    }
    return events
}

describe('karate cow', () =>
{
    it('turns up behind you', () =>
    {
        // facing rotation 0, forward is -z, so behind is +z
        const spot = arrivalSpot(10, 10, 0)
        expect(spot.x).toBeCloseTo(10)
        expect(spot.z).toBeCloseTo(10 + COW.behind)
    })

    it('catches someone standing still, chops three times, knocks them away and leaves', () =>
    {
        const who = { x: 0, z: 0 }
        const cow = createCow(0, COW.behind, who)
        const events = run(cow, 30, who)
        const types = events.map((e) => e.type)
        expect(types[0]).toBe('moo')
        expect(types.filter((t) => t === 'chop')).toHaveLength(COW.chops)
        expect(types.filter((t) => t === 'hiyah')).toHaveLength(1)
        expect(types.indexOf('bow')).toBeLessThan(types.indexOf('chop'))
        expect(types.at(-1)).toBe('gone')
        // knocked away from her: she came from +z, so the bump points to -z
        const bump = events.find((e) => e.type === 'bump')
        expect(bump.dz).toBeLessThan(-0.9)
        // she stopped within reach, and left at a gallop
        expect(Math.hypot(cow.x, cow.z)).toBeGreaterThan(COW.leaveSpeed * COW.leaveFor * 0.8)
    })

    it('can be outrun, and gives up', () =>
    {
        const who = { x: 0, z: 0, vx: 0, vz: -9 } // running away at full speed
        const cow = createCow(0, COW.behind, who)
        const events = run(cow, COW.giveUp + COW.leaveFor + 2, who)
        expect(events.some((e) => e.type === 'chop')).toBe(false)
        expect(events.at(-1).type).toBe('gone')
    })

    it('catches a walker', () =>
    {
        const who = { x: 0, z: 0, vx: 0, vz: -4.5 }
        const cow = createCow(0, COW.behind, who)
        const events = run(cow, COW.giveUp, who)
        expect(events.some((e) => e.type === 'hiyah')).toBe(true)
    })

    it('raises and drops her hoof as she chops, and visits now and then', () =>
    {
        const cow = createCow(0, 0, { x: 0, z: 1 })
        cow.mode = 'chop'
        cow.timer = COW.chop * 0.5
        expect(pose(cow).chop).toBeCloseTo(1)
        cow.timer = COW.chop * 0.9
        expect(pose(cow).chop).toBe(0)
        expect(nextVisit(true, 0)).toBe(COW.first[0])
        expect(nextVisit(false, 1)).toBe(COW.every[1])
    })

    it('her four calves keep up behind her, then line up beside her and copy her a beat late', () =>
    {
        const who = { x: 0, z: 0 }
        const cow = createCow(0, COW.behind, who)
        const calves = createCalves(cow)
        expect(calves).toHaveLength(4)
        const dt = 1 / 30
        let seen = { chasing: false, lined: false }
        for(let t = 0; t < 12 && cow.mode !== 'gone'; t += dt)
        {
            stepCow(cow, dt, who)
            stepCalves(calves, cow, dt)
            for(const calf of calves)
            {
                const slot = slotFor(cow, (cow.mode === 'chase' || cow.mode === 'leave' ? CALVES.follow : CALVES.lineUp)[calf.index])
                const off = Math.hypot(calf.x - slot.x, calf.z - slot.z)
                if(cow.mode === 'chase' && cow.timer > 1)
                {
                    expect(off, 'keeping up').toBeLessThan(1.5)
                    seen.chasing = true
                }
                if(cow.mode === 'chop' && cow.timer > 0.4)
                {
                    expect(off, 'lined up').toBeLessThan(0.3)
                    seen.lined = true
                }
            }
        }
        expect(seen).toEqual({ chasing: true, lined: true })

        // the slots: left and right of her, not on top of her or each other
        const her = { x: 0, z: 0, heading: 0 }
        const spots = CALVES.lineUp.map((slot) => slotFor(her, slot))
        expect(Math.sign(spots[0].x)).toBe(-Math.sign(spots[1].x)) // one each side
        for(const spot of spots)
            expect(Math.abs(spot.x)).toBeGreaterThan(1)
        // copying her: at her chop's height, the calves are still on the way up
        const chopping = { mode: 'chop', timer: COW.chop * 0.5 }
        expect(calfPose(chopping, calves[3]).chop).toBeLessThan(pose(chopping).chop)
        expect(calfPose({ mode: 'chop', timer: 0.05 }, calves[0]).mode).toBe('bow')
    })
})

describe('from her dojo and home again', () =>
{
    const way = [{ x: 0, z: -4 }, { x: 0, z: 2.5 }, { x: 0, z: 7 }, { x: 0, z: 10 }, { x: 0, z: 15 }]

    it('comes out by the door and gate, crosses the valley, and chases you', () =>
    {
        const cow = createCow(way[0].x, way[0].z, way[1], way)
        expect(cow.mode).toBe('come')
        const who = { x: 150, z: 120 }
        const events = run(cow, 4, who)
        expect(events.some((e) => e.type === 'moo')).toBe(true)
        // out through the gate first: she passed it in a straight line down the path
        expect(cow.out.length).toBe(0)
        const later = run(cow, 30, who)
        expect(later.some((e) => e.type === 'bow')).toBe(true) // she caught up and bowed
    })

    it('runs all the way home after the chop, and is gone only at the hall', () =>
    {
        const cow = createCow(way[0].x, way[0].z, way[1], way)
        const who = { x: 120, z: 90 }
        const events = run(cow, 120, who)
        expect(events.some((e) => e.type === 'hiyah')).toBe(true)
        expect(events.some((e) => e.type === 'gone')).toBe(true)
        expect(cow.mode).toBe('gone')
        expect(Math.hypot(cow.x - way[0].x, cow.z - way[0].z)).toBeLessThan(1)
    })

    it('goes home too if you outrun her', () =>
    {
        const cow = createCow(way[0].x, way[0].z, way[1], way)
        const who = { x: 100, z: 0, vx: 9 } // running straight off at full speed
        const events = run(cow, 300, who)
        const gone = events.find((e) => e.type === 'gone')
        expect(gone?.escaped).toBe(true)
        expect(Math.hypot(cow.x - way[0].x, cow.z - way[0].z)).toBeLessThan(1)
    })

    it('her calves keep up with her across the valley', () =>
    {
        const cow = createCow(way[0].x, way[0].z, way[1], way)
        const calves = createCalves(cow)
        const who = { x: 200, z: 0 }
        for(let t = 0; t < 12; t += 1 / 30)
        {
            stepCow(cow, 1 / 30, who)
            stepCalves(calves, cow, 1 / 30)
        }
        for(const calf of calves)
            expect(Math.hypot(calf.x - cow.x, calf.z - cow.z)).toBeLessThan(6)
    })
})

