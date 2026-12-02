import View from '@/View/View.js'
import State from '@/State/State.js'
import { RESTORE, liveliness, baseFade, patchesFor } from '@/State/restoreLogic.js'
import { damp } from '@/State/cameraLogic.js'

/**
 * Repaints the valley (restoreLogic.js): feeds the terrain and grass shaders the faded valley,
 * the lush camp, and a spreading patch of colour round each helped friend's home with a trail to
 * camp. The overall fade eases down as friends are helped, and is gone once everyone is home.
 */
export default class Restoration
{
    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.favours = this.state.favours
        this.camp = this.state.camp

        // helped before this visit: already in full colour
        this.done = this.favours.atCamp.filter((letter) => this.favours.others.includes(letter)).map((letter) => ({ letter, at: -Infinity }))
        this.favours.events.on('complete', (letter) =>
        {
            if(!this.done.some((d) => d.letter === letter))
                this.done.push({ letter, at: this.state.time.elapsed })
        })
        this.materials = [this.view.terrains.material, this.view.grass.material]
        for(const material of this.materials)
        {
            const u = material.uniforms
            u.uRestoreCamp.value.set(this.camp.x, this.camp.z, RESTORE.campRadius)
            u.uRestoreRadius.value = RESTORE.homeRadius
            u.uRestoreWidth.value = RESTORE.pathWidth
        }
        this.fade = this.target()
    }

    /** The valley's fade now: lower with every friend helped, none once the festival has been. */
    target()
    {
        const others = this.favours.others.filter((letter) => letter !== this.state.player.character)
        const helped = this.done.filter((d) => others.includes(d.letter)).length
        return this.state.festival?.status === 'done' ? 0 : baseFade(liveliness(helped, others.length))
    }

    update()
    {
        const now = this.state.time.elapsed
        // ease to the new fade over a couple of seconds, rather than all at once
        this.fade = damp(this.fade, this.target(), 1.2, Math.min(this.state.time.delta, 0.1))
        const patches = patchesFor(this.done, this.favours.residents, this.camp, now)
        for(const material of this.materials)
        {
            const u = material.uniforms
            u.uFade.value = this.fade
            for(let i = 0; i < RESTORE.slots; i++)
            {
                const p = patches[i]
                if(p)
                {
                    u.uRestoreSpots.value[i].set(p.x, p.z, 0, p.grow)
                    u.uRestoreTrails.value[i].set(p.x, p.z, p.toX, p.toZ)
                }
                else
                    u.uRestoreSpots.value[i].w = 0
            }
        }
    }
}
