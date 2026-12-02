import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { residentsFor } from './favoursLogic.js'
import { caveFor, inside } from './caveLogic.js'

/**
 * Grut's cave: where it is, its solid walls, the echoes in its den, and whether the player is
 * inside. Finding it is remembered per seed.
 *
 * Events: 'enter' (first: whether this is the first time in this valley), 'leave'.
 */
export default class Cave
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:cave:${this.game.seed}`
        this.events = new EventsEmitter()

        const elevation = terrainSampler(this.game.seed)
        const camp = this.state.camp
        const homes = residentsFor(this.game.seed, camp, elevation)
        // keep clear of the lookouts' trails
        const avoid = (this.state.lookouts?.list ?? []).flatMap((l) => [
            { ...l.foot, gap: 6 },
            ...l.stones.map((s) => ({ x: s.x, z: s.z, gap: 3 })),
            { x: l.isle.x, z: l.isle.z, gap: 6 },
        ])
        Object.assign(this, caveFor(this.game.seed, camp, elevation, homes, avoid))

        this.found = false
        try { this.found = localStorage.getItem(this.storageKey) === 'found' } catch {}
        this.in = false
    }

    update()
    {
        const [x, , z] = this.state.player.position.current
        const now = inside(this, x, z)
        if(now === this.in)
            return
        this.in = now
        if(now)
        {
            const first = !this.found
            if(first)
            {
                this.found = true
                try { localStorage.setItem(this.storageKey, 'found') } catch {}
            }
            this.events.emit('enter', first)
        }
        else
            this.events.emit('leave')
    }
}
