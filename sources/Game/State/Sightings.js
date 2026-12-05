import EventsEmitter from 'events'

import State from '@/State/State.js'

import { MET_KEY, readMet, metNear } from './sightingsLogic.js'

/**
 * Who and what the player has met, in any valley (sightingsLogic.js): every half second it looks
 * round for herds, ducks, blobs, people and Bigfoot close by. The model showcase shows the ones
 * met and keeps the rest as silhouettes.
 *
 * Events: 'met' (showcase id), the first time.
 */
export default class Sightings
{
    static LOOK = 0.5 // seconds between looking round

    constructor()
    {
        this.state = State.getInstance()
        this.events = new EventsEmitter()
        this.since = Infinity
        let keys = []
        try { keys = Object.keys(localStorage) }
        catch {}
        this.met = readMet((key) => { try { return localStorage.getItem(key) } catch { return null } }, keys)
    }

    save()
    {
        try { localStorage.setItem(MET_KEY, JSON.stringify([...this.met])) }
        catch {}
    }

    update()
    {
        const state = this.state
        if(state.time.paused)
            return
        this.since += state.time.delta
        if(this.since < Sightings.LOOK)
            return
        this.since = 0
        const [x, , z] = state.player.position.current
        const near = metNear({
            herds: state.wildlife.herds.values(),
            flocks: state.ducks.flocks.values(),
            groups: state.blobs.groups.values(),
            people: state.wanderers.people.values(),
            bigfoot: state.bigfoot.awake ? state.bigfoot.bigfoot : null,
            cow: state.karateCow?.cow ?? (state.dojo?.senseiHome ? state.dojo.sensei : null),
        }, x, z)
        let fresh = false
        for(const id of near)
        {
            if(this.met.has(id))
                continue
            this.met.add(id)
            fresh = true
            this.events.emit('met', id)
        }
        if(fresh)
            this.save()
    }
}
