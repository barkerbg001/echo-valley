import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { KINDS, emptyLevels, canBuy } from './upgradesLogic.js'

/**
 * The echo stone at camp, and the upgrades bought there with echoes. Both what was bought and how
 * many echoes were spent are remembered per seed; the echoes you can spend are those collected in
 * this valley minus those already spent.
 *
 * Events: 'buy' (kind, level, price).
 */
export default class Upgrades
{
    static REACH = 3.2 // metres from the stone's centre: close enough to use it

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:upgrades:${this.game.seed}`
        this.events = new EventsEmitter()
        this.levels = emptyLevels()
        this.spent = 0
        this.load()
    }

    load()
    {
        try
        {
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}')
            for(const kind of KINDS)
                this.levels[kind] = Math.max(0, Math.floor(Number(saved.levels?.[kind]) || 0))
            this.spent = Math.max(0, Math.floor(Number(saved.spent) || 0))
        }
        catch {}
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify({ levels: this.levels, spent: this.spent })) } catch {}
    }

    /** Echoes there are to spend. */
    get balance()
    {
        return Math.max(0, this.state.collectibles.count - this.spent)
    }

    check(kind)
    {
        return canBuy(this.levels, kind, this.balance)
    }

    buy(kind)
    {
        const check = this.check(kind)
        if(!check.ok)
            return false
        this.spent += check.price
        this.levels = { ...this.levels, [kind]: this.levels[kind] + 1 }
        this.save()
        this.events.emit('buy', kind, this.levels[kind], check.price)
        return true
    }

    /** Whether the player stands close enough to the stone to use it. */
    nearStone()
    {
        const stone = this.state.camp.stone
        const [px, , pz] = this.state.player.position.current
        return !!stone && Math.hypot(stone.x - px, stone.z - pz) < Upgrades.REACH
    }
}
