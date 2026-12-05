import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { residentsFor } from './favoursLogic.js'
import { PLAYER_RADIUS, resolve } from './collisionLogic.js'
import { caveFor, cellAt, groundIn, step, ROOMS } from './caveLogic.js'

/**
 * Grut's cave (caveLogic.js): dug into a mountainside near his home, different in every valley.
 * Keeps track of which cell the player is in (`at`), walks them through its open sides and stops
 * them at its walls, and gives the floor under their feet. Finding it is remembered per valley.
 *
 * Events: 'enter' (first: whether this is the first time in this valley), 'leave',
 * 'room' (room, level), 'level' (level, levels).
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
        this.at = null // the cell you are in, or null outside
        this.in = false // in the cave proper (past the trench)
        this.inRoom = null // the kind of room you are in (this.room is the rooms' height)
        this.level = 0
    }

    /** The props you bump into in a cell. */
    solidIn(cell)
    {
        return this.props.filter((p) => p.cell === cell.id && p.radius > 0).map((p) => ({ x: p.x, z: p.z, radius: p.radius, height: 10 }))
    }

    /**
     * The player's step from `from` to `to` ([x, y, z], `to` changed in place): through the cave's
     * open sides, stopped by its walls and props. Walking into the mouth from outside starts it.
     */
    walk(from, to)
    {
        if(!this.at)
        {
            const cell = cellAt(this, to[0], to[2], to[1])
            if(!cell)
                return
            // only through the mouth: from outside you come in to the first cell
            if(cell.kind !== 'trench' && !cellAt(this, from[0], from[2], from[1]))
                return
            this.at = cell
            return
        }
        const result = step(this, this.at, to[0], to[2])
        this.at = result.cell
        let { x, z } = result
        if(this.at)
            ({ x, z } = resolve(x, z, PLAYER_RADIUS, this.solidIn(this.at), 0))
        to[0] = x
        to[2] = z
    }

    /** The floor under you in the cave, or `elevation` outside it. */
    groundAt(x, z, elevation)
    {
        if(!this.at)
            return elevation
        return groundIn(this, this.at, x, z)
    }

    /** The roof over you, or Infinity outside (and in the open trench). */
    get ceiling()
    {
        return this.at && this.at.kind !== 'trench' ? this.at.ceiling : Infinity
    }

    /** Put the player just inside the mouth (for the Dev room). */
    get doorstep()
    {
        return this.entrance
    }

    update()
    {
        // a teleport or a fall: let go of a cell you are no longer anywhere near
        if(this.at)
        {
            const [x, y, z] = this.state.player.position.current
            const here = cellAt(this, x, z, y)
            if(!here && Math.abs(groundIn(this, this.at, x, z) - y) > 6)
                this.at = null
        }
        const now = !!this.at && this.at.kind !== 'trench'
        if(now !== this.in)
        {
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
        const room = now && this.at.kind !== 'ramp' && this.at.kind !== 'hall' ? this.at.kind : this.inRoom && now ? this.inRoom : null
        if(now && this.at.level !== this.level)
        {
            this.level = this.at.level
            this.events.emit('level', this.level, this.levels)
        }
        if(room !== this.inRoom)
        {
            this.inRoom = room
            if(room)
                this.events.emit('room', ROOMS[room], this.level)
        }
        if(!now)
            this.level = 0
    }
}
