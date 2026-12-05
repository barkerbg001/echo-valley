import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { dryHome } from './wildlifeLogic.js'
import { SPAWN_RADIUS, DESPAWN_RADIUS, wanderersAround, createWanderer, stepWanderer, sendTo } from './wanderersLogic.js'
import { campSpot } from './favoursLogic.js'
import { hash } from './weatherTimeline.js'
import { profile } from '@/characterProfiles.js'
import { slideAround, BODIES } from './collisionLogic.js'

/**
 * The other people out walking near the player. Like the herds, they appear as their home cell
 * comes within range and are dropped when it falls far behind; the seed places them, so walking
 * back finds the same people in the same places.
 *
 * Near camp the people are the valley's residents: one of each character (except the one being
 * played), each at their own home with a favour to ask, or at camp once it is done. Further out,
 * travellers walk the valley as before.
 */
export default class Wanderers
{
    static REFRESH = 0.5 // seconds between checks for people coming into or out of range
    static RESIDENTS_REACH = 650 // metres from camp: within this, travellers give way to residents

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.time = this.state.time
        this.seed = `${this.game.seed}`

        this.people = new Map()
        this.inWater = new Set()
        this.sinceRefresh = Infinity
        this.events = new EventsEmitter() // 'greet' (person) when someone waves at the player
        this.elevation = (x, z) => this.state.chunks.getElevationForPosition(x, z)
    }

    /** Where a resident is now: their home, or their spot at camp. */
    residentSpec(letter)
    {
        const favours = this.state.favours
        const index = favours.atCamp.indexOf(letter)
        const spot = index >= 0 ? campSpot(this.state.camp, index) : null
        const home = favours.residents[letter]
        return {
            id: `res:${letter}`,
            character: letter,
            resident: true,
            homeX: spot ? spot.x : home.homeX,
            homeZ: spot ? spot.z : home.homeZ,
            settled: !!spot,
            face: spot?.face,
            height: 1.8,
            rngSeed: hash(`${this.seed}:resident:${letter}`, 1),
        }
    }

    /** A resident who has just finished a favour sets off for camp. */
    sendToCamp(letter)
    {
        const person = this.people.get(`res:${letter}`)
        if(person)
            sendTo(person, campSpot(this.state.camp, this.state.favours.atCamp.indexOf(letter)))
    }

    refresh(player)
    {
        const camp = this.state.camp
        const playing = this.state.player.character
        for(const letter of Object.keys(this.state.favours.residents))
        {
            const id = `res:${letter}`
            if(letter === playing)
            {
                this.people.delete(id) // you cannot meet yourself
                continue
            }
            if(this.people.has(id))
                continue
            const spec = this.residentSpec(letter)
            if(Math.hypot(spec.homeX - player.x, spec.homeZ - player.z) <= SPAWN_RADIUS)
            {
                const person = createWanderer(spec)
                if(spec.settled)
                {
                    person.heading = spec.face
                    this.state.favours.arrive(letter) // got there while the player was away
                }
                this.people.set(id, person)
            }
        }

        for(const spec of wanderersAround(this.seed, player.x, player.z))
        {
            if(this.people.has(spec.id) || this.inWater.has(spec.id))
                continue
            if(Math.hypot(spec.homeX - camp.x, spec.homeZ - camp.z) < Wanderers.RESIDENTS_REACH)
                continue // near camp, the people are the residents
            const home = dryHome(spec, this.elevation)
            if(home === false)
                this.inWater.add(spec.id)
            else if(home)
                this.people.set(spec.id, createWanderer(home))
        }

        for(const [id, person] of this.people)
            if(Math.hypot(person.homeX - player.x, person.homeZ - player.z) > DESPAWN_RADIUS)
                this.people.delete(id)
    }

    /**
     * Trees and rocks are solid for people too: a step that would go into a trunk slides round it
     * instead. Someone stuck a while (their stroll's end is behind a tree) picks somewhere else.
     */
    walkRound(person, fromX, fromZ, dt)
    {
        if(person.x === fromX && person.z === fromZ)
            return
        // trees and rocks, and the cut into the hill at Grut's cave (they keep out of it)
        const cave = (this.state.cave?.fence ?? []).filter((b) => Math.abs(b.x - person.x) < 4 && Math.abs(b.z - person.z) < 4)
        const hideout = this.state.hideout?.bodiesNear(person.x, person.z, -Infinity, 3) ?? [] // Kage's hideout from outside
        const bodies = [...(this.state.scenery?.bodiesNear(person.x, person.z, 2) ?? []), ...cave, ...hideout]
        if(!bodies.length)
            return
        const step = slideAround(fromX, fromZ, person.x, person.z, BODIES.person.radius, bodies)
        person.x = step.x
        person.z = step.z
        if(step.hit && person.mode === 'walk')
        {
            person.blocked = (person.blocked ?? 0) + dt
            if(person.blocked > 2.5)
            {
                person.mode = 'idle'
                person.timer = 1
                person.blocked = 0
            }
        }
        else
            person.blocked = 0
    }

    update()
    {
        const position = this.state.player.position.current
        const player = { x: position[0], z: position[2], greetRange: profile(this.state.player.character).quirks.greetRange ?? 1 }
        const dt = Math.min(this.time.delta, 0.1)

        this.sinceRefresh += this.time.delta
        if(this.sinceRefresh >= Wanderers.REFRESH)
        {
            this.sinceRefresh = 0
            this.refresh(player)
        }

        for(const person of this.people.values())
        {
            const was = person.mode
            const travelling = !!person.goal
            const fromX = person.x
            const fromZ = person.z
            stepWanderer(person, dt, player, this.elevation)
            this.walkRound(person, fromX, fromZ, dt)
            if(person.mode === 'greet' && was !== 'greet')
                this.events.emit('greet', person)
            if(travelling && person.settled)
                this.state.favours.arrive(person.character)
        }
    }
}
