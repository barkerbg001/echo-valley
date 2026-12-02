import EventsEmitter from 'events'

import State from '@/State/State.js'
import { knacksFor, knackEffects, KNACKS } from './knacksLogic.js'

/**
 * The knacks learned in this valley: friends helped teach you their way of getting about
 * (knacksLogic.js). Worked out from who has been helped, so nothing more needs saving.
 *
 * Events: 'learn' (knack).
 */
export default class Knacks
{
    constructor()
    {
        this.state = State.getInstance()
        this.events = new EventsEmitter()
        this.refresh()
        this.state.favours.events.on('complete', (letter) =>
        {
            const before = this.list.length
            this.refresh()
            if(this.list.length > before && KNACKS[letter])
                this.events.emit('learn', this.list.find((knack) => knack.letter === letter))
        })
    }

    refresh()
    {
        this.list = knacksFor(this.state.favours.atCamp, this.state.player.character)
        this.effects = knackEffects(this.list)
    }

    /** Whether helping `letter` would teach a knack the player does not have yet. */
    wouldTeach(letter)
    {
        return !!KNACKS[letter] && letter !== this.state.player.character && !this.list.some((knack) => knack.letter === letter)
    }
}
