import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { canReach } from './collectiblesLogic.js'
import { voicePlaces, voice, journal, stillWaiting } from './voicesLogic.js'

/**
 * Remembered voices (voicesLogic.js): pale echoes holding a line from the valley's first campers.
 * Walk into one to hear it. Which this valley still holds is kept per seed; every voice ever heard
 * is kept for every valley, in the journal.
 *
 * Events: 'hear' (place, voice, first: never heard before in any valley).
 */
export default class Voices
{
    static HEARD_KEY = 'echo-valley:heard'

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:voices:${this.game.seed}`
        this.events = new EventsEmitter()

        const elevation = terrainSampler(this.game.seed)
        this.places = voicePlaces(this.game.seed, this.state.camp, elevation, { cave: this.state.cave, lookouts: this.state.lookouts?.list ?? [] })
            .map((place) => ({ ...place, y: place.y ?? Math.max(elevation(place.x, place.z), 0) + place.lift }))
        this.taken = new Set(this.read(this.storageKey).filter((slot) => this.places.some((p) => p.slot === slot)))
        this.heard = new Set(this.read(Voices.HEARD_KEY).filter((id) => voice(id)))
    }

    read(key)
    {
        try
        {
            const list = JSON.parse(localStorage.getItem(key) ?? '[]')
            return Array.isArray(list) ? list.filter((item) => typeof item === 'string') : []
        }
        catch
        {
            return []
        }
    }

    save()
    {
        try
        {
            localStorage.setItem(this.storageKey, JSON.stringify([...this.taken]))
            localStorage.setItem(Voices.HEARD_KEY, JSON.stringify([...this.heard]))
        }
        catch {}
    }

    /** The voices still waiting in this valley. */
    get waiting()
    {
        return this.places.filter((place) => !this.taken.has(place.slot))
    }

    get journal()
    {
        return journal([...this.heard])
    }

    get left()
    {
        return stillWaiting(this.places, this.taken)
    }

    update()
    {
        const [px, py, pz] = this.state.player.position.current
        for(const place of this.places)
        {
            if(this.taken.has(place.slot) || !canReach(px, py, pz, place.x, place.y, place.z))
                continue
            this.taken.add(place.slot)
            const first = !this.heard.has(place.id)
            this.heard.add(place.id)
            this.save()
            this.events.emit('hear', place, voice(place.id), first)
        }
    }
}
