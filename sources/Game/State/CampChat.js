import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'
import { profile } from '@/characterProfiles.js'
import { pickChat } from './chatLogic.js'
import { unit } from './weatherTimeline.js'

/**
 * Friends at camp chatting (chatLogic.js): while the player is near camp, every so often two of
 * the friends sitting by the fire have a short conversation, a line at a time.
 *
 * `current` is the line being said ({ who, text }) or null. Events: 'line' (line), 'end'.
 */
export default class CampChat
{
    static NEAR = 45 // metres from camp: close enough to overhear
    static GAP = [14, 30] // seconds between conversations
    static LINE = 3.2 // seconds a line stays up, plus a little for longer lines

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.events = new EventsEmitter()
        this.count = 0
        this.chat = null
        this.current = null
        this.nextAt = 6 // the first one soon after arriving
        this.lineEnds = 0
    }

    /** The letters of the friends sitting by the fire now. */
    get seated()
    {
        const out = []
        for(const person of this.state.wanderers?.people.values() ?? [])
            if(person.resident && person.settled && person.character !== this.state.player.character)
                out.push(person.character)
        return out
    }

    get moment()
    {
        const festival = this.state.festival?.status
        return {
            night: this.state.sun.position.y < -0.05,
            rain: (this.state.weather?.rain ?? 0) > 0.3,
            festival: festival === 'ready' || festival === 'on',
        }
    }

    say(line, now)
    {
        this.current = line
        this.lineEnds = now + CampChat.LINE + line.text.length * 0.03
        this.events.emit('line', line)
    }

    update()
    {
        const now = this.state.time.elapsed
        const near = this.state.camp.distance < CampChat.NEAR

        if(this.chat)
        {
            if(now < this.lineEnds)
                return
            const next = this.chat.lines[this.chat.at + 1]
            if(next && near)
            {
                this.chat.at++
                this.say(next, now)
                return
            }
            this.chat = null
            this.current = null
            this.events.emit('end')
            const roll = unit(`${this.game.seed}:chat-gap`, this.count)
            this.nextAt = now + CampChat.GAP[0] + roll * (CampChat.GAP[1] - CampChat.GAP[0])
            return
        }

        if(!near || now < this.nextAt)
            return
        const chat = pickChat(this.seated, `${this.game.seed}:chat:${this.count++}`, this.moment, profile(this.state.player.character).name)
        if(!chat)
        {
            this.nextAt = now + 5
            return
        }
        this.chat = { ...chat, at: 0 }
        this.say(chat.lines[0], now)
    }
}
