// Release sweep: across many seeds, every favour can be done. Each friend lives on dry land within
// reach of camp, every spot a favour sends you to is dry ground (or water, for wading), races can
// be won at a run, and the animals a favour asks about live near enough to find.
import { describe, it, expect } from 'vitest'
import { campFor, terrainSampler } from '../sources/Game/State/campLogic.js'
import { residentsFor, planFavour, HOME_MIN, HOME_MAX, NEIGHBOURS, RACE_SPEED } from '../sources/Game/State/favoursLogic.js'
import { herdsAround, SPECIES } from '../sources/Game/State/wildlifeLogic.js'
import { LETTERS } from '../sources/Game/characterProfiles.js'

const SEEDS = Array.from({ length: 30 }, (_, i) => `sweep-${i}`).concat(['p', 'echo', 'moss-run', 'river-peak'])
const RUN = 9 // metres a second: an ordinary run
const SEARCH = 900 // metres from a friend's home worth searching for an animal

describe('every favour can be done, in every valley tried', () =>
{
    for(const seed of SEEDS)
    {
        it(seed, () =>
        {
            const elevation = terrainSampler(seed)
            const camp = campFor(seed, elevation)
            const homes = residentsFor(seed, camp, elevation)
            expect(Object.keys(homes).sort(), seed).toEqual([...LETTERS].sort())
            for(const letter of LETTERS)
            {
                const home = homes[letter]
                const from = Math.hypot(home.homeX - camp.x, home.homeZ - camp.z)
                // neighbours live close; everyone else within the valley's ring round camp
                expect(from, `${seed} ${letter} distance`).toBeLessThanOrEqual(HOME_MAX + 1)
                if(!NEIGHBOURS.includes(letter))
                    expect(from, `${seed} ${letter} distance`).toBeGreaterThanOrEqual(HOME_MIN - 1)
                expect(elevation(home.homeX, home.homeZ), `${seed} ${letter} lives on dry land`).toBeGreaterThan(0)

                const plan = planFavour(seed, { letter, ...home }, camp, elevation)
                const task = plan.task
                for(const target of plan.targets)
                {
                    const ground = elevation(target.x, target.z)
                    if(task.type === 'wade')
                        expect(ground, `${seed} ${letter} wade spot is water`).toBeLessThan(0)
                    else if(!(task.type === 'race' && task.target === 'camp'))
                        expect(ground, `${seed} ${letter} ${task.type} spot is dry`).toBeGreaterThan(0)
                }
                if(task.type === 'race')
                {
                    const distance = Math.hypot(plan.targets[0].x - home.homeX, plan.targets[0].z - home.homeZ)
                    expect(distance / RUN, `${seed} ${letter} race can be won at a run`).toBeLessThan(task.time)
                    expect(task.time, `${seed} ${letter} race allows walking pace plus spare`).toBeGreaterThanOrEqual(distance / RACE_SPEED)
                }
                if(task.species)
                {
                    const herds = herdsAround(seed, home.homeX, home.homeZ, SEARCH).filter((herd) => herd.species === task.species)
                    expect(herds.length, `${seed} ${letter} ${task.species} live within ${SEARCH} m`).toBeGreaterThan(0)
                    expect(SPECIES[task.species]).toBeTruthy()
                }
            }
        })
    }
})
