import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { BIGFOOT, homeFor, createBigfoot, stepBigfoot } from './bigfootLogic.js'

/**
 * Bigfoot (bigfootLogic.js): a shy giant living in one wooded patch of the valley. He wanders
 * while the player is anywhere near his woods, leaving footprints (`prints`); meeting him (he waves
 * at someone who crept up) is worth echoes, and he leaves a little gift of found things at camp.
 * Whether he has been met, and the gift, are kept per seed.
 *
 * Events: 'notice', 'wave', 'met' (the first time), 'flee' (running), 'step' (print), 'gift'.
 */
export default class Bigfoot
{
    static AWAKE = 260 // metres from his home: he wanders while the player is this close
    static PRINTS = 90 // footprints kept at most
    static FADE = 300 // seconds a footprint lasts
    static REWARD = 10 // echoes for meeting him

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:bigfoot:${this.game.seed}`
        this.events = new EventsEmitter()
        this.prints = [] // { x, z, heading, foot, at }
        this.saved = { met: false, gift: null }
        try
        {
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null')
            if(saved && typeof saved === 'object')
                this.saved = { met: saved.met === true, gift: saved.gift === 'pending' || saved.gift === 'given' ? saved.gift : null }
        }
        catch {}

        const seed = `${this.game.seed}`
        const scenery = this.state.scenery
        const trees = (x, z) => (scenery?.around(x, z, 25) ?? []).filter((item) => item.kind === 'oak' || item.kind === 'pine' || item.kind === 'birch').length
        let home = null
        try { home = homeFor(seed, this.state.camp, terrainSampler(seed), trees) }
        catch {}
        this.bigfoot = home ? createBigfoot(home, seed) : null

        // the gift: waiting at camp the next time the player comes home after meeting him
        this.state.camp.events?.on('arrive', () => this.leaveGift())
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify(this.saved)) }
        catch {}
    }

    /** His body, for bumping into. */
    get solid()
    {
        const b = this.bigfoot
        return b ? [{ x: b.x, z: b.z, radius: BIGFOOT.radius, height: BIGFOOT.height, who: 'bigfoot' }] : []
    }

    get awake()
    {
        const b = this.bigfoot
        if(!b)
            return false
        const [x, , z] = this.state.player.position.current
        return Math.hypot(b.home.x - x, b.home.z - z) < Bigfoot.AWAKE
    }

    leaveGift()
    {
        if(this.saved.gift !== 'pending')
            return
        const camp = this.state.camp
        const corners = this.state.corners
        // a neat little pile by the fire: mushrooms and logs from his woods, and footprints leading off
        const pile = [['mushroom', 0, 0], ['mushroom', 0.7, 0.3], ['mushroom', -0.5, 0.5], ['log', 0.4, -0.8], ['log', -0.6, -0.6]]
        const a = 2.2
        const cx = camp.x + Math.sin(a) * 6
        const cz = camp.z + Math.cos(a) * 6
        for(const [i, [kind, dx, dz]] of pile.entries())
            corners.placed.push({ id: `bigfoot-gift-${i}`, kind, x: cx + dx, z: cz + dz, turn: i * 1.3 })
        corners.save()
        corners.recount(false)
        const now = this.state.time.elapsed
        for(let i = 0; i < 10; i++)
            this.prints.push({ x: cx + Math.sin(a) * (2 + i * 1.25) + (i % 2 ? 0.3 : -0.3), z: cz + Math.cos(a) * (2 + i * 1.25), heading: a, foot: i % 2, at: now })
        this.saved.gift = 'given'
        this.save()
        this.events.emit('gift')
    }

    update()
    {
        const b = this.bigfoot
        if(!b || this.state.time.paused || !this.awake)
            return
        const now = this.state.time.elapsed
        const player = this.state.player
        const [x, , z] = player.position.current
        const sneaking = !!this.state.controls.keys.down.crouch && !player.swimming
        const events = stepBigfoot(b, Math.min(this.state.time.delta, 0.1), { x, z, speed: player.groundSpeed, sneaking }, (px, pz) => this.state.chunks.getElevationForPosition(px, pz))
        for(const event of events)
        {
            if(event.type === 'step')
            {
                this.prints.push({ x: event.x, z: event.z, heading: event.heading, foot: event.foot, at: now })
                this.events.emit('step', event)
            }
            else if(event.type === 'wave')
            {
                this.events.emit('wave')
                if(!this.saved.met)
                {
                    this.saved.met = true
                    this.saved.gift = 'pending'
                    this.save()
                    const collectibles = this.state.collectibles
                    for(let i = 0; i < Bigfoot.REWARD; i++)
                        collectibles.collected.add(`bigfoot:${i}`)
                    collectibles.save()
                    collectibles.events.emit('bundle', collectibles.count, Bigfoot.REWARD)
                    this.events.emit('met')
                }
            }
            else
                this.events.emit(event.type, event)
        }
        // old footprints fade away
        while(this.prints.length > Bigfoot.PRINTS || (this.prints.length && now - this.prints[0].at > Bigfoot.FADE))
            this.prints.shift()
    }
}
