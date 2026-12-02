import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'
import Debug from '@/Debug/Debug.js'

import { KINDS, ORDER, SPELL, weatherAt, lightningAt, mixWeather } from './weatherTimeline.js'
import { MOODS, moodFor, moodStage, withMood } from './moodLogic.js'

/**
 * The current weather. It follows the seed's timeline (weatherTimeline.js) unless the player
 * presses N, which turns to the next kind of weather for two spells and then hands back. Over it
 * lies the valley's mood (moodLogic.js), which lifts as friends come home.
 *
 * Events: 'mood' (stage) when the mood lifts a stage.
 */
export default class Weather
{
    static FORCE_FOR = SPELL * 2 // seconds a chosen weather lasts
    static FORCE_BLEND = 6 // seconds to turn into, and back out of, a chosen weather

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.debug = Debug.getInstance()
        this.time = this.state.time
        this.seed = `${this.game.seed}`

        this.kind = 'clear'
        this.overcast = 0
        this.rain = 0
        this.fog = 0
        this.storm = 0
        this.lightning = 0

        this.forced = null // { kind, at, from }
        this.events = new EventsEmitter()
        this.mood = moodFor(this.seed)
        this.moodStage = null // set on the first update, so a valley opened half done says nothing
        this.moodStrength = 1
        this.lastPress = -1

        this.state.controls.events.on('weatherDown', () => this.next())
        this.setDebug()
    }

    get label()
    {
        return this.moodStrength > 0 ? `${KINDS[this.kind].label} · ${MOODS[this.mood].label}` : KINDS[this.kind].label
    }

    /** How far the valley's mood has lifted, from the friends at camp and the festival. */
    updateMood()
    {
        const favours = this.state.favours
        const festival = this.state.festival?.status
        const { stage, strength } = moodStage(favours?.campCount ?? 0, favours?.others.length ?? 17, festival === 'on' || festival === 'done')
        this.moodStrength = strength
        if(this.moodStage !== null && stage > this.moodStage)
            this.events.emit('mood', stage)
        this.moodStage = stage
    }

    /** Turn to the next kind of weather after the one showing now. */
    next()
    {
        const t = this.time.elapsed
        if(t - this.lastPress < 0.3) // a held key repeats; one press is one step
            return
        this.lastPress = t
        const kind = ORDER[(ORDER.indexOf(this.kind) + 1) % ORDER.length]
        this.forced = { kind, at: t, from: this.values() }
        this.update()
    }

    values()
    {
        return { overcast: this.overcast, rain: this.rain, fog: this.fog, storm: this.storm }
    }

    update()
    {
        const t = this.time.elapsed
        let now = weatherAt(this.seed, t)

        if(this.forced)
        {
            const since = t - this.forced.at
            const chosen = KINDS[this.forced.kind]
            if(since >= Weather.FORCE_FOR + Weather.FORCE_BLEND)
            {
                this.forced = null
            }
            else if(since >= Weather.FORCE_FOR)
            {
                // hand back to the timeline
                const a = (since - Weather.FORCE_FOR) / Weather.FORCE_BLEND
                now = { kind: a < 0.5 ? this.forced.kind : now.kind, ...mixWeather(chosen, now, a) }
            }
            else
            {
                const a = Math.min(1, since / Weather.FORCE_BLEND)
                now = { kind: this.forced.kind, ...mixWeather(this.forced.from, chosen, a) }
            }
        }

        this.updateMood()
        now = { ...now, ...withMood(now, this.mood, this.moodStrength) }

        this.kind = now.kind
        this.overcast = now.overcast
        this.rain = now.rain
        this.fog = now.fog
        this.storm = now.storm
        this.lightning = lightningAt(this.seed, t, this.storm)
    }

    setDebug()
    {
        if(!this.debug.active)
            return

        const folder = this.debug.ui.getFolder('state/weather')
        folder.add(this, 'kind').listen().disable()
        folder.add(this, 'overcast').min(0).max(1).listen().disable()
        folder.add(this, 'rain').min(0).max(1).listen().disable()
        folder.add(this, 'storm').min(0).max(1).listen().disable()
        folder.add(this, 'next').name('next weather (N)')
    }
}
