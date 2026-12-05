import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { flocksAround, createFlock, stepFlock } from './duckLogic.js'

/**
 * The duck flocks on the water near the player (duckLogic.js). Like the herds, they come into being
 * as their cell comes within range and are dropped when it falls far behind; the seed places them,
 * so a lake has the same ducks every visit.
 *
 * Events: 'spook' (flock), 'land' (flock), 'quack', 'peep' and 'scurry' ({ x, z }; the last two from a brood).
 */
export default class Ducks
{
    static NEAR = 240 // metres: flocks this close are about
    static FAR = 320 // metres: flocks this far are let go
    static REFRESH = 1 // seconds between looking for flocks

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.seed = `${this.game.seed}`
        this.flocks = new Map()
        this.events = new EventsEmitter()
        this.since = Infinity
        this.elevation = (x, z) => this.state.chunks.getElevationForPosition(x, z)
    }

    refresh(x, z)
    {
        for(const spec of flocksAround(this.seed, x, z, Ducks.NEAR, this.elevation))
            if(!this.flocks.has(spec.id))
                this.flocks.set(spec.id, createFlock(spec, this.seed))
        for(const [id, flock] of this.flocks)
            if(Math.hypot(flock.home.x - x, flock.home.z - z) > Ducks.FAR)
                this.flocks.delete(id)
    }

    update()
    {
        if(this.state.time.paused)
            return
        const player = this.state.player
        const [x, , z] = player.position.current
        this.since += this.state.time.delta
        if(this.since > Ducks.REFRESH)
        {
            this.since = 0
            this.refresh(x, z)
        }
        const dt = Math.min(this.state.time.delta, 0.1)
        const who = { x, z, speed: player.groundSpeed, swimming: !!player.swimming }
        for(const flock of this.flocks.values())
            for(const event of stepFlock(flock, dt, who, this.elevation))
                this.events.emit(event.type, event.type === 'spook' || event.type === 'land' ? flock : event)
    }
}
