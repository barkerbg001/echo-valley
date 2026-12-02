import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'
import { workers, fillBasket, jobPlaces } from './jobsLogic.js'

/**
 * Camper jobs (jobsLogic.js): what the friends at camp do, and the echo basket the gatherers fill.
 * The basket is kept per seed; walking up to it empties it into your echoes.
 *
 * Events: 'collect' (echoes taken).
 */
export default class CampJobs
{
    static REACH = 1.8 // metres from the basket to take what is in it

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:basket:${this.game.seed}`
        this.events = new EventsEmitter()
        this.places = jobPlaces(this.state.camp)
        this.basket = { echoes: 0, progress: 0, taken: 0 }
        try
        {
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null')
            if(saved && Number.isFinite(saved.echoes) && Number.isFinite(saved.taken))
                this.basket = { echoes: Math.max(0, Math.floor(saved.echoes)), progress: Math.min(0.999, Math.max(0, saved.progress || 0)), taken: Math.max(0, Math.floor(saved.taken)) }
        }
        catch {}
        this.sinceSave = 0
    }

    /** The friends at camp now (arrived by the fire), and how many do each job. */
    get crew()
    {
        const favours = this.state.favours
        return [...favours.arrived].filter((letter) => letter !== this.state.player.character)
    }

    get workers()
    {
        return workers(this.crew)
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify(this.basket)) } catch {}
    }

    update()
    {
        const dt = Math.min(this.state.time.delta, 0.1)
        const before = this.basket.echoes
        const filled = fillBasket(this.basket, this.workers.gather, dt)
        this.basket.echoes = filled.echoes
        this.basket.progress = filled.progress
        this.sinceSave += dt
        if(this.basket.echoes !== before || this.sinceSave > 5)
        {
            this.sinceSave = 0
            this.save()
        }

        // walk up to the basket to take what is in it
        const [x, , z] = this.state.player.position.current
        if(this.basket.echoes > 0 && Math.hypot(x - this.places.basket.x, z - this.places.basket.z) < CampJobs.REACH)
        {
            const n = this.basket.echoes
            const collectibles = this.state.collectibles
            for(let i = 0; i < n; i++)
                collectibles.collected.add(`basket:${this.basket.taken + i}`)
            collectibles.save()
            this.basket.taken += n
            this.basket.echoes = 0
            this.save()
            collectibles.events.emit('bundle', collectibles.count, n)
            this.events.emit('collect', n)
        }
    }
}
