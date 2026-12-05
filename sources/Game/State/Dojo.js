import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { residentsFor } from './favoursLogic.js'
import { DOJO, dojoFor, groundAt, inside, roomAt, beltFor } from './dojoLogic.js'

/**
 * The karate cow's dojo (dojoLogic.js): where it stands, its walls, its floor, which room you are
 * in, and the belts. Sensei Moo and her four calves train there, unless she is out chasing someone.
 * Finding it is remembered per valley; your lessons and belt go with you to every valley.
 *
 * Events: 'enter' (first), 'leave', 'room' (room), 'strike' (count), 'lesson' (how), 'promote' (belt).
 */
export default class Dojo
{
    static BELT_KEY = 'echo-valley:belt'
    static TALK = 2.6 // metres from Sensei to talk
    static STRIKE = 1.4 // metres from a makiwara to strike it

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:dojo:${this.game.seed}`
        this.events = new EventsEmitter()

        const elevation = terrainSampler(this.game.seed)
        const camp = this.state.camp
        const homes = Object.values(residentsFor(this.game.seed, camp, elevation)).map((h) => ({ x: h.homeX, z: h.homeZ, gap: 8 }))
        const cave = this.state.cave
        const avoid = [
            ...homes,
            ...(cave ? [{ x: cave.x, z: cave.z, gap: 14 }, { ...cave.middle, gap: 14 }] : []),
            ...(this.state.lookouts?.list ?? []).flatMap((l) => [{ ...l.foot, gap: 6 }, ...l.stones.map((s) => ({ x: s.x, z: s.z, gap: 4 }))]),
        ]
        Object.assign(this, dojoFor(this.game.seed, camp, elevation, avoid))

        this.found = false
        this.metSensei = false
        try
        {
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null')
            this.found = !!saved?.found
            this.metSensei = !!saved?.metSensei
        }
        catch {}
        this.lessons = 0
        try { this.lessons = Math.max(0, Number(JSON.parse(localStorage.getItem(Dojo.BELT_KEY) ?? '{}').lessons) || 0) }
        catch {}
        this.in = false
        this.room = null
        this.strikes = 0 // on the makiwara this visit
        this.struck = false // whether this visit's strikes have made a lesson yet
    }

    /** Lessons out in the valley: taking her chop, or getting away. (Once the karate cow is made.) */
    listen()
    {
        const cow = this.state.karateCow
        cow.events.on('hiyah', () => this.lesson('chop'))
        cow.events.on('gone', (event) => event.escaped && this.lesson('escape'))
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify({ found: this.found, metSensei: this.metSensei })) }
        catch {}
    }

    /** The belt you wear now. */
    get belt()
    {
        return beltFor(this.lessons)
    }

    /** A lesson learned: one closer to the next belt. */
    lesson(how)
    {
        const before = this.belt.index
        this.lessons++
        try { localStorage.setItem(Dojo.BELT_KEY, JSON.stringify({ lessons: this.lessons })) }
        catch {}
        this.events.emit('lesson', how)
        if(this.belt.index > before)
            this.events.emit('promote', this.belt.belt)
    }

    /** Whether Sensei is at home (not out chasing anyone). */
    get senseiHome()
    {
        return !this.state.karateCow?.cow
    }

    /** Close enough to talk to Sensei. */
    nearSensei()
    {
        if(!this.senseiHome)
            return false
        const [x, , z] = this.state.player.position.current
        return Math.hypot(this.sensei.x - x, this.sensei.z - z) < Dojo.TALK
    }

    /** The makiwara close enough to strike, or null. */
    nearMakiwara()
    {
        const [x, , z] = this.state.player.position.current
        return this.makiwara.find((m) => Math.hypot(m.x - x, m.z - z) < Dojo.STRIKE) ?? null
    }

    /** A strike on the makiwara: every few in a visit make a lesson (one a visit). */
    strike()
    {
        this.strikes++
        this.events.emit('strike', this.strikes)
        if(!this.struck && this.strikes >= DOJO.strikes)
        {
            this.struck = true
            this.lesson('makiwara')
        }
    }

    /** Sensei has been talked to. */
    greet()
    {
        const first = !this.metSensei
        this.metSensei = true
        this.save()
        return first
    }

    /** The ground with the dojo on it (for the player's feet). */
    groundAt(x, z, terrain)
    {
        return groundAt(this, x, z, terrain)
    }

    update()
    {
        const [x, , z] = this.state.player.position.current
        // close by: a visit; far off, the next visit starts afresh
        const distance = Math.hypot(this.x - x, this.z - z)
        if(distance > 60 && (this.strikes || this.struck))
        {
            this.strikes = 0
            this.struck = false
        }
        if(distance > 30)
        {
            if(this.in)
            {
                this.in = false
                this.events.emit('leave')
            }
            return
        }
        const now = inside(this, x, z)
        if(now !== this.in)
        {
            this.in = now
            if(now)
            {
                const first = !this.found
                if(first)
                {
                    this.found = true
                    this.save()
                    const collectibles = this.state.collectibles
                    for(let i = 0; i < DOJO.reward; i++)
                        collectibles.collected.add(`dojo:${i}`)
                    collectibles.save()
                    collectibles.events.emit('bundle', collectibles.count, DOJO.reward)
                }
                this.events.emit('enter', first)
            }
            else
                this.events.emit('leave')
        }
        const room = now ? roomAt(this, x, z) : null
        if(room?.id !== this.room?.id)
        {
            this.room = room
            if(room)
                this.events.emit('room', room)
        }
    }
}
