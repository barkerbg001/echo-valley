// The fox friend: foxes let a gentle walker come close, Rowan sometimes asks for a friend, standing
// quietly beside a fox earns one, and the friend keeps up with you.
import { describe, it, expect } from 'vitest'
import { SPECIES, CREEP_SPEED, createHerd, stepHerd } from '../sources/Game/State/wildlifeLogic.js'
import { FAVOURS, planFavour, startProgress, stepProgress, progressText } from '../sources/Game/State/favoursLogic.js'
import { FOX_FAVOUR, FOX_NAMES, FOLLOW, PET, petWords, wantsFox, foxName, newFoxFriend, followStep } from '../sources/Game/State/foxFriendLogic.js'

const flat = () => 5
const fox = () => createHerd({ id: 'f', species: 'fox', size: 1, homeX: 0, homeZ: 0, rngSeed: 7 })

describe('curious foxes', () =>
{
    it('bolt if you come running, but let a walker come close', () =>
    {
        const runAt = fox()
        stepHerd(runAt, 0.1, { x: 10, z: 0, speed: 9 }, flat)
        expect(runAt.mode).toBe('flee')

        const walkUp = fox()
        stepHerd(walkUp, 0.1, { x: 10, z: 0, speed: CREEP_SPEED - 1 }, flat)
        expect(walkUp.mode).not.toBe('flee')
        stepHerd(walkUp, 0.1, { x: 4, z: 0, speed: 0 }, flat)
        expect(walkUp.mode).not.toBe('flee')

        const tooClose = fox()
        stepHerd(tooClose, 0.1, { x: SPECIES.fox.curious - 1, z: 0, speed: 0 }, flat)
        expect(tooClose.mode).toBe('flee')
    })

    it('other animals are no more curious than before', () =>
    {
        const deer = createHerd({ id: 'd', species: 'deer', size: 3, homeX: 0, homeZ: 0, rngSeed: 1 })
        stepHerd(deer, 0.1, { x: 10, z: 0, speed: 0 }, flat)
        expect(deer.mode).toBe('flee')
    })
})

describe('the favour', () =>
{
    it('about half the valleys ask for a fox friend, the same every visit', () =>
    {
        let yes = 0
        for(let i = 0; i < 200; i++)
        {
            expect(wantsFox(`fox-${i}`)).toBe(wantsFox(`fox-${i}`))
            yes += wantsFox(`fox-${i}`) ? 1 : 0
        }
        expect(yes).toBeGreaterThan(70)
        expect(yes).toBeLessThan(130)
        const seed = Array.from({ length: 50 }, (_, i) => `fox-${i}`).find(wantsFox)
        const other = Array.from({ length: 50 }, (_, i) => `fox-${i}`).find((s) => !wantsFox(s))
        const rowan = { letter: 'm', homeX: 200, homeZ: 0 }
        expect(planFavour(seed, rowan, { x: 0, z: 0 }, flat).title).toBe(FOX_FAVOUR.title)
        expect(planFavour(other, rowan, { x: 0, z: 0 }, flat).title).toBe(FAVOURS.m.title)
        expect(planFavour(seed, { letter: 'i', homeX: 200, homeZ: 0 }, { x: 0, z: 0 }, flat).title).toBe(FAVOURS.i.title)
    })

    it('is done after standing still beside a fox long enough, and starts over if you leave', () =>
    {
        const plan = { ...FOX_FAVOUR, letter: 'm', targets: [] }
        const progress = startProgress(plan, 0)
        const tick = (still, distance, dt = 0.5) => stepProgress(progress, plan, { type: 'tick', now: 0, dt, still, calmNear: distance === null ? {} : { fox: distance } })
        expect(progressText(progress, plan, 0)).toBe('Walk up gently, then stand still')
        tick(true, 4)
        tick(true, 4)
        expect(progress.seconds).toBeCloseTo(1, 5)
        tick(false, 4) // shuffling about beside it: no further, no lost ground
        expect(progress.seconds).toBeCloseTo(1, 5)
        tick(true, 9) // too far
        expect(progress.seconds).toBe(0)
        for(let i = 0; i < 7; i++)
            tick(true, 3)
        expect(progress.done).toBe(false)
        tick(true, 3)
        expect(progress.done).toBe(true)
        expect(progressText(progress, plan, 0)).toBe('Done!')
    })
})

describe('the friend', () =>
{
    it('has a name from the valley', () =>
    {
        expect(FOX_NAMES).toContain(foxName('p'))
        expect(foxName('p')).toBe(foxName('p'))
    })

    it('trots to just behind you and sits; runs to catch up; never gets lost', () =>
    {
        const friend = newFoxFriend(0, 0)
        const player = { x: 20, z: 0, rotation: Math.PI / 2 } // facing -x: behind is +x
        followStep(friend, player, 0.1)
        expect(friend.moving).toBe(true)
        expect(friend.fast).toBe(true)
        for(let i = 0; i < 200; i++)
            followStep(friend, player, 0.1)
        expect(friend.moving).toBe(false)
        expect(friend.x).toBeGreaterThan(player.x) // behind the player
        expect(Math.hypot(friend.x - player.x, friend.z - player.z)).toBeLessThan(FOLLOW.behind + FOLLOW.aside + FOLLOW.near)
        followStep(friend, { x: 500, z: 500, rotation: 0 }, 0.1)
        expect(Math.hypot(friend.x - 500, friend.z - 500)).toBeLessThan(5)
    })
})

describe('petting', () =>
{
    it('you can reach the fox where it sits behind you', () =>
    {
        // where it settles: behind and a little aside
        expect(Math.hypot(FOLLOW.behind, FOLLOW.aside)).toBeLessThan(PET.reach)
    })

    it('says something different each time, and comes round again', () =>
    {
        const lines = Array.from({ length: 6 }, (_, i) => petWords('Pip', i))
        expect(new Set(lines).size).toBe(6)
        expect(lines.every((line) => line.startsWith('Pip'))).toBe(true)
        expect(petWords('Pip', 6)).toBe(lines[0])
    })
})
