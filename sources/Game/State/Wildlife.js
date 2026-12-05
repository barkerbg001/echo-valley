import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { SPECIES, DESPAWN_RADIUS, herdsAround, createHerd, stepHerd, dryHome } from './wildlifeLogic.js'
import { slideAround, BODIES } from './collisionLogic.js'
import { profile } from '@/characterProfiles.js'

/**
 * The herds near the player. Herds come into being as their home cell comes within range and are
 * dropped when it falls far behind; because the seed places them, walking back finds the same
 * herd in the same place. Also keeps the list of species the player has spotted.
 */
export default class Wildlife
{
    static REFRESH = 0.5 // seconds between checks for herds coming into or out of range
    static SPOT_DISTANCE = 35 // metres: close enough to count as spotted
    static STORAGE_KEY = 'echo-valley:spotted'

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.time = this.state.time
        this.seed = `${this.game.seed}`

        this.herds = new Map()
        this.inWater = new Set() // cells whose home is a lake: never spawn there
        this.sinceRefresh = Infinity

        this.events = new EventsEmitter()
        this.spotted = new Set(this.load())

        this.elevation = (x, z) => this.state.chunks.getElevationForPosition(x, z)

        // A heavy landing (the orc's ground pound) frightens every herd within its reach
        this.state.player.events.on('land', ({ jumps }) =>
        {
            const reach = this.state.player.profile.quirks.groundPound
            if(!reach || jumps < 2)
                return
            const [px, , pz] = this.state.player.position.current
            for(const herd of this.herds.values())
                if(Math.hypot(herd.x - px, herd.z - pz) < reach)
                    herd.panic = 4
            this.events.emit('groundPound')
        })
    }

    load()
    {
        try
        {
            const list = JSON.parse(localStorage.getItem(Wildlife.STORAGE_KEY) ?? '[]')
            return Array.isArray(list) ? list.filter((name) => name in SPECIES) : []
        }
        catch
        {
            return []
        }
    }

    refresh(player)
    {
        for(const spec of herdsAround(this.seed, player.x, player.z))
        {
            if(this.herds.has(spec.id) || this.inWater.has(spec.id))
                continue
            const home = dryHome(spec, this.elevation)
            if(home === false)
                this.inWater.add(spec.id) // all water around: never a herd here
            else if(home)
                this.herds.set(spec.id, createHerd(home))
            // otherwise the ground is still loading: try again next time
        }

        for(const [id, herd] of this.herds)
            if(Math.hypot(herd.homeX - player.x, herd.homeZ - player.z) > DESPAWN_RADIUS)
                this.herds.delete(id)
    }

    /**
     * Trees and rocks are solid for animals on the ground too: the herd slides round them, and a herd
     * held up a while on its way somewhere settles to graze instead. (Birds in the air fly over.)
     */
    walkRound(herd, fromX, fromZ, dt)
    {
        if(herd.x === fromX && herd.z === fromZ || (herd.species === 'bird' && herd.moving))
            return
        // trees and rocks, and the cut into the hill at Grut's cave (they keep out of it)
        const cave = (this.state.cave?.fence ?? []).filter((b) => Math.abs(b.x - herd.x) < 4 && Math.abs(b.z - herd.z) < 4)
        const bodies = [...(this.state.scenery?.bodiesNear(herd.x, herd.z, 2) ?? []), ...cave]
        if(!bodies.length)
            return
        const step = slideAround(fromX, fromZ, herd.x, herd.z, BODIES[herd.species]?.radius ?? 0.4, bodies)
        herd.x = step.x
        herd.z = step.z
        if(step.hit && herd.mode === 'walk')
        {
            herd.blocked = (herd.blocked ?? 0) + dt
            if(herd.blocked > 2.5)
            {
                herd.mode = 'graze'
                herd.timer = 2
                herd.blocked = 0
            }
        }
        else
            herd.blocked = 0
    }

    update()
    {
        const position = this.state.player.position.current
        const quirks = profile(this.state.player.character).quirks
        // the calm leaf power-up calms animals even more than a calm character does
        const leaf = this.state.collectibles?.effects.animalCalm ?? 1
        const player = { x: position[0], z: position[2], calm: Math.min(quirks.animalCalm ?? 1, leaf), speed: this.state.player.groundSpeed }
        const spotDistance = Wildlife.SPOT_DISTANCE * (quirks.spotRange ?? 1)
        const dt = Math.min(this.time.delta, 0.1)

        this.sinceRefresh += this.time.delta
        if(this.sinceRefresh >= Wildlife.REFRESH)
        {
            this.sinceRefresh = 0
            this.refresh(player)
        }

        for(const herd of this.herds.values())
        {
            const fromX = herd.x
            const fromZ = herd.z
            stepHerd(herd, dt, player, this.elevation)
            this.walkRound(herd, fromX, fromZ, dt)

            if(!this.spotted.has(herd.species) && Math.hypot(herd.x - player.x, herd.z - player.z) < spotDistance)
            {
                this.spotted.add(herd.species)
                try { localStorage.setItem(Wildlife.STORAGE_KEY, JSON.stringify([...this.spotted])) } catch {}
                this.events.emit('spotted', herd.species)
            }
        }
    }
}
