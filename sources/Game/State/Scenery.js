import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { toWorld as caveToWorld } from './caveLogic.js'
import { toWorld } from './dojoLogic.js'
import { SCENERY_CELL, sceneryAround, bodiesOf } from './sceneryLogic.js'

/**
 * The valley's scenery (sceneryLogic.js): groves, meadows, rocks, logs and standing stones, placed
 * by the seed cell by cell and kept clear of camp, homes, the cave and the lookouts. Trees, rocks
 * and stones are solid.
 */
export default class Scenery
{
    static REACH = 450 // metres: trees and rocks this close are drawn, so valleys seen from hilltops are filled in too
    static NEAR = 150 // flowers, bushes and stumps: too small to see further off

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.seed = `${this.game.seed}`
        this.elevation = terrainSampler(this.seed)
        this.cache = new Map()

        const camp = this.state.camp
        const avoid = [{ x: camp.x, z: camp.z, r: 30 }]
        for(const home of Object.values(this.state.favours.residents))
            avoid.push({ x: home.homeX, z: home.homeZ, r: 7 })
        const cave = this.state.cave
        if(cave)
        {
            // the cut into the hill and the ground before the mouth
            avoid.push({ x: cave.x, z: cave.z, r: 6 })
            for(let j = 0; j < cave.trench; j++)
            {
                const p = caveToWorld(cave, 0, -(j + 0.5) * cave.cell)
                avoid.push({ x: p.x, z: p.z, r: cave.cell / 2 + 3 })
            }
        }
        for(const lookout of this.state.lookouts?.list ?? [])
        {
            avoid.push({ x: lookout.foot.x, z: lookout.foot.z, r: 4 })
            for(const stone of lookout.stones)
                avoid.push({ x: stone.x, z: stone.z, r: 3 })
            avoid.push({ x: lookout.isle.x, z: lookout.isle.z, r: lookout.isle.radius + 3 })
            if(lookout.feather)
                avoid.push({ x: lookout.feather.x, z: lookout.feather.z, r: 2 })
        }
        // the mountain trails: no trees or rocks on them
        const trails = this.state.trails
        if(trails?.list.length)
            avoid.push({ near: (x, z, pad) => trails.near(x, z, pad) })
        const dojo = this.state.dojo
        if(dojo)
            for(const [lx, lz, r] of [[0, -1, 12.5], [-6, 11, 6], [6, 11, 6], [0, 13, 4.5]])
            {
                const at = toWorld(dojo, lx, lz)
                avoid.push({ x: at.x, z: at.z, r })
            }
        const hideout = this.state.hideout // Kage's woodshed, its bamboo and its waterfall
        if(hideout)
            avoid.push({ x: hideout.x, z: hideout.z, r: 14 })
        this.avoid = avoid
    }

    /** All the scenery within `radius` of (x, z). */
    around(x, z, radius = Scenery.REACH)
    {
        // forget far-off cells after a long trip; they are worked out again if you come back
        if(this.cache.size > 5000)
            this.cache.clear()
        return sceneryAround(this.seed, x, z, radius, this.elevation, this.avoid, this.cache)
    }

    /** The solid scenery near (x, z), for the player to bump into. */
    bodiesNear(x, z, range = 4)
    {
        const items = sceneryAround(this.seed, x, z, SCENERY_CELL * 0.5, this.elevation, this.avoid, this.cache)
        return bodiesOf(items).filter((b) => Math.abs(b.x - x) < range + b.radius && Math.abs(b.z - z) < range + b.radius)
    }
}
