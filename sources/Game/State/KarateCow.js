import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { COW, nextVisit, arrivalSpot, createCow, stepCow, createCalves, stepCalves } from './karateCowLogic.js'
import { toWorld } from './dojoLogic.js'
import { WATER } from './waterLogic.js'

/**
 * The karate cow (karateCowLogic.js): every so often, counted in play time, she comes out of her
 * dojo with her four little yellow-belt students, crosses the valley and charges up behind you, and
 * afterwards gallops home again. Only while you are on dry land within reach of her dojo, and never
 * while you swim or are up a lookout. (In a valley with no dojo she turns up from behind, as before.)
 *
 * Events: 'moo', 'bow', 'chop' ({ count }), 'hiyah', 'bump', 'gone' (as karateCowLogic.js).
 */
export default class KarateCow
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.events = new EventsEmitter()
        this.cow = null
        this.calves = [] // her four little students
        this.due = nextVisit(true)
        this.elevation = (x, z) => this.state.chunks.getElevationForPosition(x, z)
    }

    /** Send her now, if you are somewhere she can reach. Returns whether she set off. */
    summon()
    {
        if(this.cow)
            return false
        const player = this.state.player
        if(player.swimming || player.aloft)
            return false
        const [x, , z] = player.position.current
        const dojo = this.state.dojo
        if(dojo)
        {
            // not on her own doorstep (there she is at home, teaching), and not miles off
            const far = Math.hypot(dojo.x - x, dojo.z - z)
            if(far < COW.range[0] || far > COW.range[1])
                return false
            // from where she teaches, through the genkan, out of the door, down the steps, to the gate
            const plan = dojo.plan
            const way = [[plan.sensei.x, plan.sensei.z], [0, 2.5], [0, 7], [0, 10], [0, 15]].map(([lx, lz]) => toWorld(dojo, lx, lz))
            this.cow = createCow(way[0].x, way[0].z, way[1], way)
            this.calves = createCalves(this.cow)
            return true
        }
        // straight behind, or off to one side if that is under water
        for(const turn of [0, 0.6, -0.6, 1.2, -1.2])
        {
            const spot = arrivalSpot(x, z, player.rotation + turn)
            const ground = this.elevation(spot.x, spot.z)
            if(typeof ground === 'number' && ground > WATER.level + 0.3)
            {
                this.cow = createCow(spot.x, spot.z, { x, z })
                this.calves = createCalves(this.cow)
                return true
            }
        }
        return false
    }

    update()
    {
        const time = this.state.time
        if(time.paused)
            return
        const dt = Math.min(time.delta, 0.1)
        this.push()
        if(!this.cow)
        {
            this.due -= dt
            if(this.due <= 0)
                this.due = this.summon() ? nextVisit(false) : 20 // not now: try again shortly
            return
        }
        const player = this.state.player
        const [x, , z] = player.position.current
        const events = stepCow(this.cow, dt, { x, z })
        stepCalves(this.calves, this.cow, dt)
        for(const event of events)
        {
            if(event.type === 'bump')
                this.bump(event)
            this.events.emit(event.type, event)
            if(event.type === 'gone')
            {
                this.cow = null
                this.calves = []
            }
        }
    }

    /** The last chop knocks the player into a little hop, and a step backwards. */
    bump({ dx, dz })
    {
        const player = this.state.player
        if(!player.jump.airborne && !player.swimming)
        {
            player.jump.airborne = true
            player.jump.velocity = 5.5
            player.jump.jumps = Math.max(player.jump.jumps, 1)
        }
        this.shove = { dx, dz, left: 0.35 }
    }

    /** The shove carries on for a moment after the chop. */
    push()
    {
        const shove = this.shove
        if(!shove || this.state.time.paused)
            return
        const dt = Math.min(this.state.time.delta, shove.left)
        shove.left -= dt
        const position = this.state.player.position.current
        position[0] += shove.dx * COW.reach * 2 * dt
        position[2] += shove.dz * COW.reach * 2 * dt
        if(shove.left <= 0)
            this.shove = null
    }
}
