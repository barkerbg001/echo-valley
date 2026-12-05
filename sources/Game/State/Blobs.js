import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { groupsAround, createGroup, stepGroup } from './blobLogic.js'

/**
 * The elemental blobs near the player (blobLogic.js): water, moss, breeze and ember blobs hopping
 * about in little groups. Like the herds and the ducks, a group comes into being as its cell comes
 * within range and is dropped when it falls far behind; the seed places them.
 *
 * Events: 'curious' (group), 'shy' (group), 'land' ({ x, z, kind, big }).
 */
export default class Blobs
{
    static NEAR = 200 // metres: groups this close are about
    static FAR = 280 // metres: groups this far are let go
    static REFRESH = 1 // seconds between looking for groups

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.seed = `${this.game.seed}`
        this.groups = new Map()
        this.events = new EventsEmitter()
        this.since = Infinity
        this.elevation = (x, z) => this.state.chunks.getElevationForPosition(x, z)
    }

    refresh(x, z)
    {
        for(const spec of groupsAround(this.seed, x, z, Blobs.NEAR, this.elevation))
            if(!this.groups.has(spec.id))
                this.groups.set(spec.id, createGroup(spec, this.seed))
        for(const [id, group] of this.groups)
            if(Math.hypot(group.home.x - x, group.home.z - z) > Blobs.FAR)
                this.groups.delete(id)
    }

    update()
    {
        if(this.state.time.paused)
            return
        const player = this.state.player
        const [x, , z] = player.position.current
        this.since += this.state.time.delta
        if(this.since > Blobs.REFRESH)
        {
            this.since = 0
            this.refresh(x, z)
        }
        const dt = Math.min(this.state.time.delta, 0.1)
        const who = { x, z, speed: player.groundSpeed }
        for(const group of this.groups.values())
            for(const event of stepGroup(group, dt, who, this.elevation))
                this.events.emit(event.type, event.type === 'land' ? event : group)
    }
}
