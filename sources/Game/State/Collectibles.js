import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { echoesAround, powerUpsAround, powerEffects, canReach, POWER_UPS, POWER_RESPAWN, BODY_MIDDLE } from './collectiblesLogic.js'
import { powerDuration } from './upgradesLogic.js'
import { moonEchoesAround, moonOut } from './moodLogic.js'

/**
 * The echoes and power-ups near the player: which are still waiting, picking them up, the
 * power-ups now active, and the magnet's pull. Collected echoes are remembered per seed in this
 * browser, so they stay collected; taken power-ups come back after a while.
 */
export default class Collectibles
{
    static REFRESH = 0.5 // seconds between checks for items coming into or out of range
    static ECHO_RANGE = 110 // metres: echoes this close exist
    static POWER_RANGE = 240
    static MAGNET_SPEED = 14 // metres per second an echo flies toward the player

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.time = this.state.time
        this.seed = `${this.game.seed}`
        this.storageKey = `echo-valley:echoes:${this.seed}`

        this.events = new EventsEmitter() // 'echo' (count), 'bundle' (count, added), 'power' (kind), 'expire' (kind)
        this.collected = new Set(this.load())
        this.echoes = new Map() // id -> echo waiting near the player, with its height
        this.powers = new Map() // id -> power-up waiting near the player
        this.taken = new Map() // power-up id -> time it was taken
        this.active = {} // kind -> time it wears off
        this.sinceRefresh = Infinity
        this.elevation = (x, z) => this.state.chunks.getElevationForPosition(x, z)
    }

    get count()
    {
        return this.collected.size
    }

    load()
    {
        try
        {
            const list = JSON.parse(localStorage.getItem(this.storageKey) ?? '[]')
            return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
        }
        catch
        {
            return []
        }
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify([...this.collected])) } catch {}
    }

    /** The combined effect of every power-up active now. */
    get effects()
    {
        const out = powerEffects(this.active, this.time.elapsed)
        // knacks taught by friends last all the time: echo sense pulls echoes in, quiet steps calm animals
        const knacks = this.state.knacks?.effects
        if(knacks)
        {
            out.magnet = Math.max(out.magnet, knacks.magnet)
            out.animalCalm = Math.min(out.animalCalm, knacks.animalCalm)
        }
        return out
    }

    /** How long a power-up lasts now, in seconds (longer with the echo stone's upgrade). */
    get duration()
    {
        return powerDuration(this.state.upgrades?.levels ?? {})
    }

    /** Seconds left on a power-up, or 0. */
    remaining(kind)
    {
        return Math.max(0, (this.active[kind] ?? 0) - this.time.elapsed)
    }

    refresh(px, pz)
    {
        const now = this.time.elapsed

        const nearEchoes = new Set()
        // and the echoes in Grut's cave, on every level
        const caveEchoes = (this.state.cave?.echoes ?? []).filter((echo) => Math.hypot(echo.x - px, echo.z - pz) <= Collectibles.ECHO_RANGE)
        // and the moon echoes, out after dark (or by day with the lantern from the echo stone)
        const moon = moonOut(this.state.sun.position.y, this.state.upgrades?.levels.lantern ?? 0)
        const moonEchoes = moon ? moonEchoesAround(this.seed, px, pz, Collectibles.ECHO_RANGE) : []
        for(const echo of [...echoesAround(this.seed, px, pz, Collectibles.ECHO_RANGE), ...caveEchoes, ...moonEchoes])
        {
            nearEchoes.add(echo.id)
            if(this.collected.has(echo.id) || this.echoes.has(echo.id))
                continue
            if(typeof echo.y === 'number') // placed at a height already (down in Grut's cave)
            {
                this.echoes.set(echo.id, { ...echo })
                continue
            }
            const ground = this.elevation(echo.x, echo.z)
            if(typeof ground !== 'number')
                continue // not loaded yet
            this.echoes.set(echo.id, { ...echo, y: Math.max(ground, 0) + echo.lift })
        }
        for(const id of this.echoes.keys())
            if(!nearEchoes.has(id))
                this.echoes.delete(id)

        const nearPowers = new Set()
        // and the Feather waiting at the foot of the lookout trail that needs one
        const lookoutPowers = (this.state.lookouts?.powers ?? []).filter((power) => Math.hypot(power.x - px, power.z - pz) <= Collectibles.POWER_RANGE)
        for(const power of [...powerUpsAround(this.seed, px, pz, Collectibles.POWER_RANGE), ...lookoutPowers])
        {
            nearPowers.add(power.id)
            const takenAt = this.taken.get(power.id)
            if(takenAt !== undefined && now - takenAt < POWER_RESPAWN)
                continue
            this.taken.delete(power.id)
            if(this.powers.has(power.id))
                continue
            const ground = this.elevation(power.x, power.z)
            if(typeof ground !== 'number')
                continue
            this.powers.set(power.id, { ...power, y: Math.max(ground, 0) + power.lift })
        }
        for(const id of this.powers.keys())
            if(!nearPowers.has(id))
                this.powers.delete(id)
    }

    update()
    {
        const now = this.time.elapsed
        const dt = Math.min(this.time.delta, 0.1)
        const [px, py, pz] = this.state.player.position.current

        this.sinceRefresh += this.time.delta
        if(this.sinceRefresh >= Collectibles.REFRESH)
        {
            this.sinceRefresh = 0
            this.refresh(px, pz)
        }

        // Power-ups wearing off
        for(const [kind, until] of Object.entries(this.active))
            if(until <= now)
            {
                delete this.active[kind]
                this.events.emit('expire', kind)
            }

        // The magnet pulls nearby echoes in
        const magnet = this.effects.magnet
        for(const [id, echo] of this.echoes)
        {
            if(magnet > 0)
            {
                const dx = px - echo.x
                const dy = py + BODY_MIDDLE - echo.y
                const dz = pz - echo.z
                const distance = Math.hypot(dx, dy, dz)
                if(distance < magnet && distance > 0.01)
                {
                    const step = Math.min(distance, Collectibles.MAGNET_SPEED * dt) / distance
                    echo.x += dx * step
                    echo.y += dy * step
                    echo.z += dz * step
                }
            }
            if(canReach(px, py, pz, echo.x, echo.y, echo.z))
            {
                this.echoes.delete(id)
                this.collected.add(id)
                this.save()
                this.events.emit('echo', this.collected.size, echo)
            }
        }

        for(const [id, power] of this.powers)
            if(canReach(px, py, pz, power.x, power.y, power.z))
            {
                this.powers.delete(id)
                this.taken.set(id, now)
                this.active[power.kind] = now + this.duration // taking one again resets its timer
                this.events.emit('power', power.kind, POWER_UPS[power.kind])
            }
    }
}
