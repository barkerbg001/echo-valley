import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { foxName, newFoxFriend, followStep, PET } from './foxFriendLogic.js'

/**
 * The fox friend (foxFriendLogic.js): once you have made friends with a fox for Rowan, it trots
 * along behind you for the rest of that valley. Whether you have one is kept per seed.
 *
 * Events: 'befriend' (name), 'pet' (name, times petted before).
 * Walk up to it and press E (or the button) to give it a scratch.
 */
export default class FoxFriend
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:fox-friend:${this.game.seed}`
        this.events = new EventsEmitter()
        this.name = foxName(this.game.seed)
        this.fox = null
        this.pettedAt = -Infinity
        this.pets = 0
        let saved = false
        try { saved = localStorage.getItem(this.storageKey) === 'friend' } catch {}
        if(saved)
            this.arrive()

        this.state.favours.events.on('complete', (letter, plan) =>
        {
            if(plan.task.type !== 'befriend' || this.fox)
                return
            try { localStorage.setItem(this.storageKey, 'friend') } catch {}
            this.arrive()
            this.events.emit('befriend', this.name)
        })
    }

    /** The friend turns up beside the player. */
    arrive()
    {
        const [x, , z] = this.state.player.position.current
        this.fox = newFoxFriend(x + 2, z + 2)
    }

    /** Close enough to pet. */
    get near()
    {
        if(!this.fox)
            return false
        const [x, , z] = this.state.player.position.current
        return Math.hypot(this.fox.x - x, this.fox.z - z) < PET.reach
    }

    /** Being petted right now: it stays put, happily, facing you. */
    get petting()
    {
        return this.state.time.elapsed - this.pettedAt < PET.lasts
    }

    pet()
    {
        if(!this.near || this.petting)
            return false
        this.pettedAt = this.state.time.elapsed
        const [x, , z] = this.state.player.position.current
        this.fox.heading = Math.atan2(x - this.fox.x, z - this.fox.z)
        // and you turn to face it (the player faces away from where `rotation` points)
        this.state.player.rotation = Math.atan2(x - this.fox.x, z - this.fox.z)
        this.fox.moving = false
        this.fox.fast = false
        this.events.emit('pet', this.name, this.pets++)
        return true
    }

    update()
    {
        if(!this.fox || this.petting)
            return
        const [x, , z] = this.state.player.position.current
        followStep(this.fox, { x, z, rotation: this.state.player.rotation }, Math.min(this.state.time.delta, 0.1))
    }
}
