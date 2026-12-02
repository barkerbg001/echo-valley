import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { TRAIL, trailsFor } from './trailLogic.js'

/**
 * This valley's mountain trails (trailLogic.js): from camp up to a few of the peaks round it,
 * worked out once from the seed. `list` is [{ to, points }]; `near(x, z, pad)` says whether a spot
 * is on (or just beside) a trail, quickly, so scenery can keep off them.
 */
export default class Trails
{
    static CELL = 10 // metres: the grid the trail points are filed under, for quick lookups

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.list = []
        try { this.list = trailsFor(terrainSampler(`${this.game.seed}`), this.state.camp) }
        catch {}
        this.cells = new Map()
        for(const trail of this.list)
            for(const p of trail.points)
            {
                const key = `${Math.floor(p.x / Trails.CELL)},${Math.floor(p.z / Trails.CELL)}`
                if(!this.cells.has(key))
                    this.cells.set(key, [])
                this.cells.get(key).push(p)
            }
    }

    /** Is (x, z) within `pad` metres of a trail's edge? */
    near(x, z, pad = 0)
    {
        const reach = TRAIL.width / 2 + TRAIL.step / 2 + pad
        const cx = Math.floor(x / Trails.CELL)
        const cz = Math.floor(z / Trails.CELL)
        const span = Math.ceil(reach / Trails.CELL)
        for(let i = -span; i <= span; i++)
            for(let j = -span; j <= span; j++)
                for(const p of this.cells.get(`${cx + i},${cz + j}`) ?? [])
                    if(Math.hypot(p.x - x, p.z - z) < reach)
                        return true
        return false
    }
}
