// Favours: who lives where, what they ask, and when a favour is done.
import { describe, it, expect } from 'vitest'
import {
    LETTERS, FAVOURS, HOME_MIN, HOME_MAX, REACH, NEIGHBOURS, NEIGHBOUR_RANGE,
    residentsFor, planFavour, startProgress, stepProgress, progressText, waterSpot,
} from '../sources/Game/State/favoursLogic.js'
import { campFor, terrainSampler } from '../sources/Game/State/campLogic.js'
import { PROFILES } from '../sources/Game/characterProfiles.js'
import { JUMP, createJump, pressJump, stepJump } from '../sources/Game/State/jumpLogic.js'
import { jumpSettings } from '../sources/Game/characterProfiles.js'

const SEEDS = ['p', 'hello', 'valley', 'zz']
const world = (seed) =>
{
    const elevation = terrainSampler(seed)
    const camp = campFor(seed, elevation)
    return { elevation, camp, residents: residentsFor(seed, camp, elevation) }
}
const tick = (extra) => ({ type: 'tick', now: 0, dt: 0.1, x: 1e6, z: 1e6, airborne: false, inWater: false, rainy: false, dawn: false, calmNear: {}, ...extra })

describe('who lives where', () =>
{
    it('every character has a favour, and every favour has its words', () =>
    {
        expect(Object.keys(FAVOURS).sort()).toEqual(Object.keys(PROFILES).sort())
        for(const favour of Object.values(FAVOURS))
        {
            expect(favour.title.length).toBeGreaterThan(3)
            expect(favour.ask.length).toBeGreaterThan(20)
            expect(favour.thanks.length).toBeGreaterThan(10)
        }
    })

    it('the seed decides where everyone lives', () =>
    {
        expect(world('p').residents).toEqual(world('p').residents)
        expect(world('p').residents).not.toEqual(world('hello').residents)
    })

    it('everyone lives on dry land within reach of camp, apart from each other', () =>
    {
        for(const seed of SEEDS)
        {
            const { elevation, camp, residents } = world(seed)
            const homes = Object.values(residents)
            expect(homes).toHaveLength(18)
            for(const home of homes)
            {
                const d = Math.hypot(home.homeX - camp.x, home.homeZ - camp.z)
                const [from, to] = NEIGHBOURS.includes(home.letter) ? NEIGHBOUR_RANGE : [HOME_MIN, HOME_MAX]
                expect(d, `${seed} ${home.letter}`).toBeGreaterThan(from - 1)
                expect(d, `${seed} ${home.letter}`).toBeLessThan(to + 1)
                expect(elevation(home.homeX, home.homeZ), `${seed} ${home.letter}`).toBeGreaterThan(0.6)
                for(const other of homes)
                    if(other !== home)
                        expect(Math.hypot(other.homeX - home.homeX, other.homeZ - home.homeZ)).toBeGreaterThan(20)
            }
        }
    })
})

describe('what the favours lead to', () =>
{
    it('every favour can be planned for every seed, and its spots are on dry land', () =>
    {
        for(const seed of SEEDS)
        {
            const { elevation, camp, residents } = world(seed)
            for(const letter of LETTERS)
            {
                const plan = planFavour(seed, residents[letter], camp, elevation)
                for(const target of plan.targets)
                    if(plan.task.type !== 'wade')
                        expect(elevation(target.x, target.z), `${seed} ${letter}`).toBeGreaterThan(0)
                    else
                        expect(elevation(target.x, target.z)).toBeLessThan(0)
            }
        }
    })

    it('the hilltop is higher than home', () =>
    {
        const { elevation, camp, residents } = world('p')
        const plan = planFavour('p', residents.f, camp, elevation)
        expect(elevation(plan.targets[0].x, plan.targets[0].z)).toBeGreaterThan(elevation(residents.f.homeX, residents.f.homeZ))
    })

    it('a race gives enough time to run there, but not to walk', () =>
    {
        const { elevation, camp, residents } = world('p')
        for(const letter of ['c', 'q'])
        {
            const plan = planFavour('p', residents[letter], camp, elevation)
            const distance = Math.hypot(plan.targets[0].x - residents[letter].homeX, plan.targets[0].z - residents[letter].homeZ)
            expect(distance / 9).toBeLessThan(plan.task.time) // running
            expect(distance / 4.5).toBeGreaterThan(plan.task.time) // walking
        }
    })

    it('without water nearby, the captain asks for echoes instead', () =>
    {
        const dry = () => 5
        const camp = campFor('p', dry)
        const plan = planFavour('p', { letter: 'p', homeX: 200, homeZ: 0 }, camp, dry)
        expect(waterSpot(dry, 0, 0, 400)).toBe(null)
        expect(plan.task.type).toBe('echo')
    })
})

describe('when a favour is done', () =>
{
    const plan = (task, targets = []) => ({ letter: 'x', task, targets })

    it('counting favours: echoes, greetings, bumps and power-ups', () =>
    {
        const night = plan({ type: 'echo', count: 2, night: true })
        const p = startProgress(night, 0)
        stepProgress(p, night, { type: 'echo', high: false, night: false })
        expect(p.count).toBe(0) // collected by day: does not count
        stepProgress(p, night, { type: 'echo', high: false, night: true })
        stepProgress(p, night, { type: 'echo', high: true, night: true })
        expect(p.done).toBe(true)

        const sky = plan({ type: 'echo', count: 1, sky: true })
        const s = startProgress(sky, 0)
        stepProgress(s, sky, { type: 'echo', high: false, night: false })
        expect(s.done).toBe(false)
        stepProgress(s, sky, { type: 'echo', high: true, night: false })
        expect(s.done).toBe(true)

        const greet = { ...plan({ type: 'greet', count: 2 }), letter: 'b' }
        const g = startProgress(greet, 0)
        for(const who of ['b', 'c', 'c'])
            stepProgress(g, greet, { type: 'greet', who })
        expect(g.count).toBe(1) // not the giver, and nobody twice
        stepProgress(g, greet, { type: 'greet', who: 'd' })
        expect(g.done).toBe(true)

        const deer = plan({ type: 'bump', count: 1, species: 'deer' })
        const d = startProgress(deer, 0)
        stepProgress(d, deer, { type: 'bump', who: 'herd1', species: 'goat' })
        expect(d.done).toBe(false)
        stepProgress(d, deer, { type: 'bump', who: 'herd2', species: 'deer' })
        expect(d.done).toBe(true)

        const boots = plan({ type: 'power', kind: 'boots' })
        const b = startProgress(boots, 0)
        stepProgress(b, boots, { type: 'power', kind: 'magnet' })
        expect(b.done).toBe(false)
        stepProgress(b, boots, { type: 'power', kind: 'boots' })
        expect(b.done).toBe(true)
    })

    it('a race is won by reaching the spot in time, and lost after', () =>
    {
        const race = plan({ type: 'race', time: 10 }, [{ x: 100, z: 0 }])
        const won = startProgress(race, 0)
        stepProgress(won, race, tick({ now: 9, x: 100 - REACH + 1, z: 0 }))
        expect(won.done).toBe(true)
        const lost = startProgress(race, 0)
        stepProgress(lost, race, tick({ now: 11, x: 50, z: 0 }))
        expect(lost.failed).toBe(true)
        stepProgress(lost, race, tick({ now: 12, x: 100, z: 0 }))
        expect(lost.done).toBe(false) // too late
        expect(progressText(startProgress(race, 0), race, 3)).toBe('7 s left')
    })

    it('the hilltop counts only in the rain (or at dawn) for those who ask for it', () =>
    {
        const storm = plan({ type: 'reach', when: 'rain' }, [{ x: 0, z: 0 }])
        const p = startProgress(storm, 0)
        stepProgress(p, storm, tick({ x: 0, z: 0 }))
        expect(p.done).toBe(false)
        stepProgress(p, storm, tick({ x: 0, z: 0, rainy: true }))
        expect(p.done).toBe(true)
        const dawn = plan({ type: 'reach', when: 'dawn' }, [{ x: 0, z: 0 }])
        const q = startProgress(dawn, 0)
        stepProgress(q, dawn, tick({ x: 0, z: 0, rainy: true }))
        expect(q.done).toBe(false)
        stepProgress(q, dawn, tick({ x: 0, z: 0, dawn: true }))
        expect(q.done).toBe(true)
    })

    it('a patrol needs every marker, in any order', () =>
    {
        const patrol = plan({ type: 'patrol', count: 3 }, [{ x: 0, z: 0 }, { x: 50, z: 0 }, { x: 100, z: 0 }])
        const p = startProgress(patrol, 0)
        stepProgress(p, patrol, tick({ x: 100, z: 0 }))
        stepProgress(p, patrol, tick({ x: 0, z: 0 }))
        expect(p.count).toBe(2)
        expect(p.done).toBe(false)
        stepProgress(p, patrol, tick({ x: 50, z: 2 }))
        expect(p.done).toBe(true)
    })

    it('airtime must be in one go; wading adds up', () =>
    {
        const air = plan({ type: 'airtime', seconds: 1 })
        const a = startProgress(air, 0)
        for(let i = 0; i < 8; i++)
            stepProgress(a, air, tick({ airborne: true }))
        stepProgress(a, air, tick({ airborne: false }))
        for(let i = 0; i < 8; i++)
            stepProgress(a, air, tick({ airborne: true }))
        expect(a.done).toBe(false)
        for(let i = 0; i < 3; i++)
            stepProgress(a, air, tick({ airborne: true }))
        expect(a.done).toBe(true)

        const wade = plan({ type: 'wade', seconds: 1 }, [{ x: 0, z: 0 }])
        const w = startProgress(wade, 0)
        for(let i = 0; i < 6; i++)
            stepProgress(w, wade, tick({ inWater: i % 2 === 0 }))
        for(let i = 0; i < 8; i++)
            stepProgress(w, wade, tick({ inWater: true }))
        expect(w.done).toBe(true)
    })

    it('spotting counts only animals that are not running away', () =>
    {
        const deer = plan({ type: 'spot', species: 'deer', distance: 12 })
        const p = startProgress(deer, 0)
        stepProgress(p, deer, tick({ calmNear: { deer: 20, goat: 3 } }))
        expect(p.done).toBe(false)
        stepProgress(p, deer, tick({ calmNear: { deer: 11 } }))
        expect(p.done).toBe(true)
    })

    it('a double jump stays up long enough for Maya, and the robot needs a Spring', () =>
    {
        const airtime = (settings, presses) =>
        {
            const jump = createJump()
            let y = 0
            let air = 0
            const queue = [...presses]
            for(let t = 0; t < 6; t += 1 / 120)
            {
                while(queue.length && queue[0] <= t)
                {
                    queue.shift()
                    pressJump(jump, settings)
                }
                y = stepJump(jump, y, 0, 1 / 120, settings)
                if(jump.airborne)
                    air += 1 / 120
            }
            return air
        }
        const need = FAVOURS.e.task.seconds
        expect(airtime(jumpSettings('b', JUMP), [0])).toBeLessThan(need)
        expect(airtime(jumpSettings('b', JUMP), [0, 0.5])).toBeGreaterThan(need)
        const robot = jumpSettings('g', JUMP)
        expect(airtime(robot, [0, 0.5])).toBeLessThan(need)
        expect(airtime({ ...robot, max: robot.max + 1 }, [0, 0.5])).toBeGreaterThan(need)
    })
})

describe('arriving at camp', () =>
{
    it('everyone gets their own seat around the fire, facing it', async () =>
    {
        const { campSpot } = await import('../sources/Game/State/favoursLogic.js')
        const camp = campFor('p')
        const spots = LETTERS.slice(1).map((letter, i) => campSpot(camp, i))
        for(const spot of spots)
        {
            const d = Math.hypot(spot.x - camp.x, spot.z - camp.z)
            expect(d).toBeGreaterThan(3) // clear of the fire
            expect(d).toBeLessThan(5)
            expect(Math.hypot(spot.x - camp.tree.x, spot.z - camp.tree.z)).toBeGreaterThan(1.5)
            // facing the fire: a step along the heading gets closer
            const step = { x: spot.x + Math.sin(spot.face), z: spot.z + Math.cos(spot.face) }
            expect(Math.hypot(step.x - camp.x, step.z - camp.z)).toBeLessThan(d)
            for(const other of spots)
                if(other !== spot)
                    expect(Math.hypot(other.x - spot.x, other.z - spot.z)).toBeGreaterThan(0.9)
        }
    })
})
