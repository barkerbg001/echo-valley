// Phase 3: herds are placed by the seed, keep to land, wander near home and run from the player.
import { describe, it, expect } from 'vitest'
import { SPECIES, CELL, HOME_RANGE, MIN_ELEVATION, herdInCell, herdsAround, createHerd, stepHerd, memberOffset, memberSpot, dryHome } from '../sources/Game/State/wildlifeLogic.js'
import { MODEL, put } from '../sources/Game/View/wildlifeModels.js'

const flat = () => 5 // rolling land everywhere
const far = { x: 1e6, z: 1e6 } // a player nowhere near

const run = (herd, seconds, player = far, elevation = flat, dt = 1 / 30) =>
{
    for(let t = 0; t < seconds; t += dt)
        stepHerd(herd, dt, player, elevation)
    return herd
}

describe('where herds live', () =>
{
    it('the seed decides every herd: same seed, same herds', () =>
    {
        expect(herdsAround('p', 0, 0)).toEqual(herdsAround('p', 0, 0))
        const a = herdsAround('p', 0, 0).map((h) => h.id + h.species).join()
        const b = herdsAround('hello', 0, 0).map((h) => h.id + h.species).join()
        expect(a).not.toBe(b)
    })

    it('there are herds around every start, of every species across the valley', () =>
    {
        expect(herdsAround('p', 10, 1).length).toBeGreaterThanOrEqual(2)
        const seen = new Set()
        for(let cx = -40; cx < 40; cx++)
            for(let cz = -40; cz < 40; cz++)
            {
                const herd = herdInCell('p', cx, cz)
                if(herd)
                {
                    seen.add(herd.species)
                    const [lo, hi] = SPECIES[herd.species].size
                    expect(herd.size).toBeGreaterThanOrEqual(lo)
                    expect(herd.size).toBeLessThanOrEqual(hi)
                    // home stays inside its own cell
                    expect(Math.floor(herd.homeX / CELL)).toBe(cx)
                    expect(Math.floor(herd.homeZ / CELL)).toBe(cz)
                }
            }
        expect([...seen].sort()).toEqual(Object.keys(SPECIES).sort())
    })

    it('every herd member has its own place in the group', () =>
    {
        const herd = createHerd(herdInCell('p', 3, 3) ?? herdsAround('p', 0, 0)[0])
        const spots = new Set(Array.from({ length: 9 }, (_, m) => JSON.stringify(memberOffset(herd, m))))
        expect(spots.size).toBe(9)
    })
})

describe('how herds behave', () =>
{
    const deer = () => createHerd({ id: 't', species: 'deer', size: 4, homeX: 0, homeZ: 0, rngSeed: 7 })

    it('grazes, then wanders, but stays near home', () =>
    {
        const herd = deer()
        let walked = false
        for(let t = 0; t < 600; t += 1)
        {
            run(herd, 1)
            walked ||= herd.mode === 'walk'
            expect(Math.hypot(herd.x, herd.z)).toBeLessThan(HOME_RANGE)
        }
        expect(walked).toBe(true)
    })

    it('runs from the player and calms down once safe', () =>
    {
        const herd = deer()
        const player = { x: 0, z: -10 } // 10 m south of the herd
        stepHerd(herd, 1 / 30, player, flat)
        expect(herd.mode).toBe('flee')
        run(herd, 3, player)
        expect(herd.z).toBeGreaterThan(10) // ran north, away from the player
        run(herd, 6, player)
        expect(herd.mode).toBe('graze') // stopped running once a safe distance away
        expect(Math.hypot(herd.x - player.x, herd.z - player.z)).toBeGreaterThan(SPECIES.deer.safe)
    })

    it('never walks into a lake', () =>
    {
        const lakeToTheEast = (x) => (x > 6 ? -3 : 5)
        const herd = deer()
        for(let t = 0; t < 300; t += 1)
        {
            run(herd, 1, { x: -12, z: 0 }, lakeToTheEast) // the player chases it toward the water
            expect(lakeToTheEast(herd.x)).toBeGreaterThan(MIN_ELEVATION)
        }
    })

    it('waits where the ground is not loaded yet', () =>
    {
        const herd = deer()
        run(herd, 120, far, () => false)
        expect(herd.x).toBe(0)
        expect(herd.z).toBe(0)
    })

    it('birds take off when the player comes near', () =>
    {
        const flock = createHerd({ id: 'b', species: 'bird', size: 6, homeX: 0, homeZ: 0, rngSeed: 3 })
        run(flock, 5)
        expect(flock.moving).toBe(false)
        stepHerd(flock, 1 / 30, { x: 5, z: 0 }, flat)
        expect(flock.moving).toBe(true)
    })

    it('birds that flee over a lake fly on to land before they settle', () =>
    {
        // a lake from x = 10 to x = 120, land beyond it
        const lake = (x) => (x > 10 && x < 120 ? -4 : 3)
        const flock = createHerd({ id: 'b', species: 'bird', size: 6, homeX: 0, homeZ: 0, rngSeed: 3 })
        flock.heading = Math.PI / 2 // facing east, over the lake
        const player = { x: -5, z: 0 }
        for(let i = 0; i < 30 * 30 && !(flock.mode === 'graze' && flock.x > 20); i++)
            stepHerd(flock, 1 / 30, player, lake)
        expect(flock.mode).toBe('graze')
        expect(lake(flock.x)).toBeGreaterThan(MIN_ELEVATION)
        expect(flock.x).toBeGreaterThanOrEqual(120)
    })
})

describe('models', () =>
{
    it('every animal model is built and stands on the ground', () =>
    {
        for(const key of ['stag', 'doe', 'goat', 'rabbit', 'bird', 'birdFly'])
        {
            const geometry = MODEL[key]
            expect(geometry.attributes.position.count).toBeGreaterThan(50)
            expect(geometry.attributes.color).toBeTruthy()
            geometry.computeBoundingBox()
            expect(geometry.boundingBox.min.y).toBeGreaterThanOrEqual(-0.05)
        }
    })

    it('put writes a plain translation for an unrotated, unscaled instance', () =>
    {
        const mesh = { instanceMatrix: { array: new Float32Array(16) } }
        put(mesh, 0, 1, 2, 3, 0, 0, 0, 0, 0, 0, 1, 1, 1)
        const identityAt123 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1]
        Array.from(mesh.instanceMatrix.array).forEach((v, i) => expect(v).toBeCloseTo(identityAt123[i]))
    })
})

describe('dry homes', () =>
{
    const spec = { id: 'w', species: 'deer', size: 3, homeX: 0, homeZ: 0, rngSeed: 1 }

    it('keeps a home that is already on land', () =>
    {
        expect(dryHome(spec, () => 5)).toMatchObject({ homeX: 0, homeZ: 0 })
    })

    it('moves a herd out of a lake to the nearest dry ground', () =>
    {
        const lakeInTheWest = (x) => (x < 20 ? -4 : 6)
        const home = dryHome(spec, lakeInTheWest)
        expect(lakeInTheWest(home.homeX)).toBeGreaterThan(MIN_ELEVATION)
        expect(Math.hypot(home.homeX, home.homeZ)).toBeLessThanOrEqual(45.01)
    })

    it('gives up only when everything around is water, and waits while the ground loads', () =>
    {
        expect(dryHome(spec, () => -10)).toBe(false)
        expect(dryHome(spec, () => false)).toBe(null)
        // birds too: a flock never nests out on a lake
        expect(dryHome({ ...spec, species: 'bird' }, () => -10)).toBe(false)
    })
})

describe('herd members near water', () =>
{
    it('step in towards the herd rather than stand out over a lake', () =>
    {
        const herd = createHerd({ id: 'w', species: 'deer', size: 6, homeX: 0, homeZ: 0, rngSeed: 3 })
        const lake = (x) => (x > 1 ? -4 : 3) // the shore runs just east of the herd
        for(let m = 0; m < 6; m++)
        {
            const spot = memberSpot(herd, m, lake)
            expect(lake(spot.x, spot.z)).toBeGreaterThan(0.3)
        }
        // on dry land they keep their usual places
        const land = () => 5
        for(let m = 0; m < 6; m++)
        {
            const spot = memberSpot(herd, m, land)
            const offset = memberOffset(herd, m)
            expect(spot).toEqual({ x: offset.x, z: offset.z })
        }
    })
})

