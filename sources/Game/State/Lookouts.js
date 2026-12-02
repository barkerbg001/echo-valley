import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { POWER_LIFT } from './collectiblesLogic.js'
import { speeds } from '@/characterProfiles.js'
import { upgradeJump } from './upgradesLogic.js'
import { lookoutsFor, surfacesOf, groundAt, pushOut, onIsle, climb, REWARD } from './lookoutsLogic.js'

/**
 * The sky lookouts: four floating islands round the camp, each at the top of a trail of floating
 * stones. The stones are solid ground to the player; reaching an island for the first time earns
 * its echoes. Which have been reached is remembered per seed.
 *
 * Events: 'foot' (lookout, can: whether the player can climb it now), 'reach' (lookout, echoes).
 */
export default class Lookouts
{
    static FOOT = 7 // metres from the foot of a trail that counts as arriving at it
    static LEAVE = 16

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:lookouts:${this.game.seed}`
        this.events = new EventsEmitter()

        this.list = lookoutsFor(this.game.seed, this.state.camp, terrainSampler(this.game.seed))
        this.surfaces = surfacesOf(this.list)
        this.reached = new Set(this.load())
        this.atFoot = new Set()
        // the Feather waiting at the foot of the trail that needs one, as a power-up to grab
        this.powers = this.list.filter((lookout) => lookout.feather).map((lookout) => ({
            id: `lookout-feather:${lookout.index}`, kind: 'feather', x: lookout.feather.x, z: lookout.feather.z, lift: POWER_LIFT,
        }))
    }

    load()
    {
        try
        {
            const list = JSON.parse(localStorage.getItem(this.storageKey) ?? '[]')
            return Array.isArray(list) ? list.filter((i) => Number.isInteger(i) && i >= 0 && i < this.list.length) : []
        }
        catch
        {
            return []
        }
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify([...this.reached])) } catch {}
    }

    get count()
    {
        return this.reached.size
    }

    /** The height to stand at over (x, z) for feet at `y`, given the terrain's height there. */
    groundAt(x, z, y, terrain)
    {
        return groundAt(this.surfaces, x, z, y, terrain)
    }

    pushOut(x, z, y, radius)
    {
        return pushOut(this.surfaces, x, z, y, radius)
    }

    /**
     * Whether the player, as they are now (upgrades and power-ups included), can climb this
     * lookout's trail; `extra` asks what if: { jump: level, spring, feather }.
     */
    canClimb(lookout, extra = {})
    {
        const player = this.state.player
        let settings = player.jumpNow()
        if(extra.jump > (this.state.upgrades.levels.jump ?? 0))
        {
            const levels = { ...this.state.upgrades.levels, jump: extra.jump }
            const effects = this.state.collectibles.effects
            const upgraded = upgradeJump(player.jumpSettings, levels)
            settings = { ...upgraded, gravity: upgraded.gravity * effects.gravity, max: upgraded.max + effects.extraJumps }
        }
        const active = this.state.collectibles.active
        if(extra.spring && !active.spring)
            settings = { ...settings, max: settings.max + 1 }
        if(extra.feather && !active.feather)
            settings = { ...settings, gravity: settings.gravity * 0.5 }
        if(extra.leap)
            settings = { ...settings, max: settings.max + 1 }
        const reach = climb(settings, speeds(player.character).walk, player.airDash)
        return reach.canLand(lookout.tier.rise)
    }

    update()
    {
        const [x, y, z] = this.state.player.position.current
        for(const lookout of this.list)
        {
            const fromFoot = Math.hypot(x - lookout.foot.x, z - lookout.foot.z)
            if(fromFoot < Lookouts.FOOT && !this.atFoot.has(lookout.index))
            {
                this.atFoot.add(lookout.index)
                if(!this.reached.has(lookout.index))
                    this.events.emit('foot', lookout, this.canClimb(lookout))
            }
            else if(fromFoot > Lookouts.LEAVE)
                this.atFoot.delete(lookout.index)

            if(!this.reached.has(lookout.index) && !this.state.player.jump.airborne && onIsle(lookout, x, y, z))
            {
                this.reached.add(lookout.index)
                this.save()
                const collectibles = this.state.collectibles
                for(let k = 0; k < REWARD; k++)
                    collectibles.collected.add(`l:${lookout.index}:${k}`)
                collectibles.save()
                collectibles.events.emit('bundle', collectibles.count, REWARD)
                this.events.emit('reach', lookout, REWARD)
            }
        }
    }
}
