import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { MAP, reveal, packSeen, unpackSeen } from './mapLogic.js'

/**
 * The valley map (mapLogic.js): the land round camp from the start, and every patch you have been
 * near since. Kept per seed, so the map of a valley grows visit by visit.
 *
 * Events: 'grow' (cells newly seen).
 */
export default class WorldMap
{
    static LOOK = 0.5 // seconds between looking round
    static SAVE = 4 // seconds between saves, while there is something new

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:map:${this.game.seed}`
        this.events = new EventsEmitter()
        this.seen = this.load()
        reveal(this.seen, this.state.camp.x, this.state.camp.z, MAP.start)
        this.since = Infinity
        this.unsaved = 0
        this.dirty = false
    }

    load()
    {
        try { return unpackSeen(JSON.parse(localStorage.getItem(this.storageKey) ?? '[]')) }
        catch { return unpackSeen([]) }
    }

    save()
    {
        this.dirty = false
        this.unsaved = 0
        try { localStorage.setItem(this.storageKey, JSON.stringify(packSeen(this.seen))) } catch {}
    }

    update()
    {
        const delta = this.state.time.delta
        this.since += delta
        if(this.since > WorldMap.LOOK)
        {
            this.since = 0
            const [x, , z] = this.state.player.position.current
            const added = reveal(this.seen, x, z)
            if(added)
            {
                this.dirty = true
                this.events.emit('grow', added)
            }
        }
        if(this.dirty && (this.unsaved += delta) > WorldMap.SAVE)
            this.save()
    }
}
