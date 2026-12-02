import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { campFor, terrainSampler, campBodies, TENT_RADIUS, TENT_HEIGHT } from './campLogic.js'

/**
 * The camp: this seed's home, a campfire with a tall tree and log seats. The player starts beside
 * it, and its smoke can be seen from far away. It knows how far away the player is, and says when
 * they come back to it.
 */
export default class Camp
{
    static HOME = 14 // metres: this close counts as being at camp
    static AWAY = 60 // metres: this far counts as having left it

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()

        const height = terrainSampler(this.game.seed)
        Object.assign(this, campFor(this.game.seed, height))
        this.y = height(this.x, this.z)
        this.spawn.y = height(this.spawn.x, this.spawn.z)
        this.bodies = campBodies(this)

        this.events = new EventsEmitter() // 'arrive', 'leave'
        this.distance = 0
        this.away = false
    }

    /** Everything at camp the player cannot walk through: the fire, the tree and the tents pitched so far. */
    get solid()
    {
        const favours = this.state.favours
        if(!favours)
            return this.bodies
        const out = [...this.bodies]
        favours.atCamp.forEach((letter, i) =>
        {
            const tent = this.tents[i]
            if(tent && favours.arrived.has(letter))
                out.push({ x: tent.x, z: tent.z, radius: TENT_RADIUS, height: TENT_HEIGHT, who: 'tent' })
        })
        return out
    }

    /** Which way the camp is from the player, in the player's heading convention. */
    get bearing()
    {
        const [px, , pz] = this.state.player.position.current
        return Math.atan2(-(this.x - px), -(this.z - pz))
    }

    update()
    {
        const [px, , pz] = this.state.player.position.current
        this.distance = Math.hypot(this.x - px, this.z - pz)

        if(!this.away && this.distance > Camp.AWAY)
        {
            this.away = true
            this.events.emit('leave')
        }
        else if(this.away && this.distance < Camp.HOME)
        {
            this.away = false
            this.events.emit('arrive')
        }
    }
}
