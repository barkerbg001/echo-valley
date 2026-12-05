import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { HIDEOUT, hideoutFor, groundAt, levelAt, bodiesAt, inside, roomAt, trickAt, onHatch } from './hideoutLogic.js'

/**
 * Kage the ninja's hideout (hideoutLogic.js): where it stands, its walls and floors at each level,
 * which room you are in, and its three secrets (the trapdoor, the spinning wall and the hidden
 * ladder). Finding it, and each secret, is remembered per valley and gives echoes.
 *
 * Events: 'enter' (first), 'leave', 'room' (room), 'trick' (trick, first), 'use' (id: spin, ladder or climb).
 */
export default class Hideout
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:hideout:${this.game.seed}`
        this.events = new EventsEmitter()

        const elevation = terrainSampler(this.game.seed)
        const camp = this.state.camp
        const homes = this.state.favours.residents
        const dojo = this.state.dojo
        const cave = this.state.cave
        const avoid = [
            ...(dojo ? [{ x: dojo.x, z: dojo.z, gap: 16 }] : []),
            ...(cave && Number.isFinite(cave.x) ? [{ x: cave.x, z: cave.z, gap: 14 }, ...(cave.middle ? [{ ...cave.middle, gap: 14 }] : [])] : []),
            ...(this.state.lookouts?.list ?? []).flatMap((l) => [{ ...l.foot, gap: 6 }, ...l.stones.map((s) => ({ x: s.x, z: s.z, gap: 4 }))]),
        ]
        Object.assign(this, hideoutFor(this.game.seed, camp, elevation, homes, avoid))

        this.found = false
        this.tricks = new Set()
        try
        {
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null')
            this.found = !!saved?.found
            for(const id of saved?.tricks ?? [])
                if(this.plan.tricks.some((t) => t.id === id))
                    this.tricks.add(id)
        }
        catch {}
        this.in = false
        this.room = null
        this.level = 'ground'
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify({ found: this.found, tricks: [...this.tricks] })) }
        catch {}
    }

    /** Some echoes for the collection, under their own keys. */
    reward(key, count)
    {
        const collectibles = this.state.collectibles
        for(let i = 0; i < count; i++)
            collectibles.collected.add(`${key}:${i}`)
        collectibles.save()
        collectibles.events.emit('bundle', collectibles.count, count)
    }

    /** A secret found (the first time: echoes). */
    discover(id)
    {
        const trick = this.plan.tricks.find((t) => t.id === id)
        const first = !this.tricks.has(id)
        if(first)
        {
            this.tricks.add(id)
            this.save()
            this.reward(`hideout-${id}`, HIDEOUT.trickReward)
        }
        this.events.emit('trick', trick, first)
    }

    /** The player's feet. */
    get feet()
    {
        const [x, y, z] = this.state.player.position.current
        return { x, y, z }
    }

    /** The secret close enough to use, or null. */
    nearTrick()
    {
        const { x, y, z } = this.feet
        if(Math.hypot(this.x - x, this.z - z) > 12)
            return null
        return trickAt(this, x, z, y)
    }

    /** Use the secret at hand: through the spinning wall, up the ladder or out of the cellar. */
    use()
    {
        const trick = this.nearTrick()
        if(!trick)
            return null
        const player = this.state.player
        const { x, z } = this.feet
        const p = player.position
        p.current[0] = p.previous[0] = trick.to.x
        p.current[1] = p.previous[1] = trick.to.y
        p.current[2] = p.previous[2] = trick.to.z
        // face the way you went (forward is -sin, -cos)
        const dx = trick.to.x - x
        const dz = trick.to.z - z
        if(trick.id === 'spin' && Math.hypot(dx, dz) > 0.1)
        {
            player.rotation = Math.atan2(-dx, -dz)
            if(player.camera?.thirdPerson)
                player.camera.thirdPerson.theta = player.rotation
        }
        if(player.jump)
        {
            player.jump.airborne = false
            player.jump.velocity = 0
        }
        this.events.emit('use', trick.id)
        if(trick.id === 'spin' || trick.id === 'ladder')
            this.discover(trick.id)
        return trick
    }

    /** The ground with the hideout on it (for the player's feet, at height y). */
    groundAt(x, z, y, terrain)
    {
        return groundAt(this, x, z, y, terrain)
    }

    /** The walls and things near (x, z) at height y that someone there could bump into. */
    bodiesNear(x, z, y, range = 2.5)
    {
        if(Math.abs(this.x - x) > 20 || Math.abs(this.z - z) > 20)
            return []
        return bodiesAt(this, x, z, y, range)
    }

    /** Which level (x, z, y) is on: 'cellar', 'house', 'loft' or 'ground'. */
    levelAt(x, z, y)
    {
        return levelAt(this, x, z, y)
    }

    update()
    {
        const { x, y, z } = this.feet
        const distance = Math.hypot(this.x - x, this.z - z)
        if(distance > 30)
        {
            if(this.in)
            {
                this.in = false
                this.room = null
                this.level = 'ground'
                this.events.emit('leave')
            }
            return
        }
        const was = this.level
        this.level = levelAt(this, x, z, y)
        // down through the trapdoor
        if(this.level === 'cellar' && was !== 'cellar' && onHatch(this, x, z))
            this.discover('trapdoor')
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
                    this.reward('hideout', HIDEOUT.reward)
                }
                this.events.emit('enter', first)
            }
            else
                this.events.emit('leave')
        }
        const room = now ? roomAt(this, x, z, y) : null
        if(room?.id !== this.room?.id)
        {
            this.room = room
            if(room)
                this.events.emit('room', room)
        }
    }
}
