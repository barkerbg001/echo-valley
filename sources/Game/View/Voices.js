import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { glowSprite } from './glow.js'

/**
 * Draws the remembered voices: a pale lilac echo, bigger and slower than the others, with three
 * motes circling it and a faint thread of light rising from it so it can be spotted from afar.
 * A voice that has been heard lifts away and fades.
 */
export default class Voices
{
    static COLOUR = '#e6d9ff'

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.voices = this.state.voices

        this.group = new THREE.Group()
        this.view.scene.add(this.group)

        const core = new THREE.OctahedronGeometry(0.3, 0)
        const mote = new THREE.IcosahedronGeometry(0.06, 0)
        const thread = new THREE.CylinderGeometry(0.05, 0.16, 9, 6, 1, true).translate(0, 4.5, 0)
        this.items = this.voices.places.map((place, i) =>
        {
            const group = new THREE.Group()
            const body = new THREE.Mesh(core, new THREE.MeshBasicMaterial({ color: Voices.COLOUR, transparent: true }))
            const glow = glowSprite('#c9b3ff', 2.2, 0.55)
            const motes = Array.from({ length: 3 }, () =>
            {
                const m = new THREE.Mesh(mote, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true }))
                group.add(m)
                return m
            })
            const beam = new THREE.Mesh(thread, new THREE.MeshBasicMaterial({
                color: '#cbb8ff', transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false,
            }))
            group.add(body, glow, beam)
            group.position.set(place.x, place.y, place.z)
            this.group.add(group)
            return { place, group, body, glow, motes, beam, phase: i * 1.7, gone: this.voices.taken.has(place.slot) ? 1 : 0 }
        })
        for(const item of this.items)
            item.group.visible = item.gone < 1
    }

    update()
    {
        const t = this.state.time.elapsed
        const dt = Math.min(this.state.time.delta, 0.1)
        for(const item of this.items)
        {
            const taken = this.voices.taken.has(item.place.slot)
            if(taken && item.gone >= 1)
            {
                item.group.visible = false
                continue
            }
            if(taken)
                item.gone = Math.min(1, item.gone + dt / 1.6)
            const fade = 1 - item.gone
            const { group, body, glow, motes, beam, phase } = item
            group.visible = true
            group.position.y = item.place.y + Math.sin(t * 1.2 + phase) * 0.12 + item.gone * 2.5
            body.rotation.set(t * 0.4 + phase, t * 0.7, 0)
            body.material.opacity = fade
            glow.material.opacity = (0.45 + Math.sin(t * 2 + phase) * 0.1) * fade
            beam.material.opacity = 0.14 * fade
            for(const [k, m] of motes.entries())
            {
                const a = t * 1.3 + phase + (k / 3) * Math.PI * 2
                m.position.set(Math.sin(a) * 0.6, Math.sin(a * 1.7) * 0.18, Math.cos(a) * 0.6)
                m.material.opacity = fade
            }
        }
    }
}
