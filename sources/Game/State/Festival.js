import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { FESTIVAL_REACH, newFestival, stepFestival, festivalProgress, nextSeed } from './festivalLogic.js'
import { FINALE } from './finaleLogic.js'

/**
 * The night festival at camp, the end of this valley's story: once every friend has reached camp,
 * the next night spent at camp brings it. Whether it has happened is remembered per seed.
 *
 * Events: 'ready' (everyone is home: come back after dark), 'start', 'dance' (the friends get up
 * to dance round the fire), 'release' (each lets a sky lantern go), 'end'.
 */
export default class Festival
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:festival:${this.game.seed}`
        this.events = new EventsEmitter()
        let done = false
        try { done = localStorage.getItem(this.storageKey) === 'done' } catch {}
        this.festival = newFestival(done)
        this.next = nextSeed(this.game.seed)
        this.danced = false
        this.releasedAt = null // when the sky lanterns went up
    }

    /** Seconds since the festival began, or -1 when it is not on. */
    get since()
    {
        return this.festival.status === 'on' ? this.state.time.elapsed - this.festival.startedAt : -1
    }

    get status()
    {
        return this.festival.status
    }

    get progress()
    {
        return festivalProgress(this.festival, this.state.time.elapsed)
    }

    get night()
    {
        return this.state.sun.position.y < -0.05
    }

    /** Every friend (everyone but the character being played) has reached their seat at camp. */
    get allHome()
    {
        const favours = this.state.favours
        return favours.others.every((letter) => favours.arrived.has(letter))
    }

    update()
    {
        if(this.festival.status === 'done')
            return
        const events = stepFestival(this.festival, {
            now: this.state.time.elapsed,
            allHome: this.allHome,
            night: this.night,
            near: this.state.camp.distance < FESTIVAL_REACH,
        })
        // the finale: the dance, then the lanterns
        const since = this.since
        if(since >= FINALE.danceFrom && !this.danced)
        {
            this.danced = true
            events.unshift('dance')
        }
        if(since >= FINALE.release && this.releasedAt === null)
        {
            this.releasedAt = this.state.time.elapsed
            events.unshift('release')
        }
        for(const event of events)
        {
            if(event === 'end')
                try { localStorage.setItem(this.storageKey, 'done') } catch {}
            this.events.emit(event)
        }
    }
}
