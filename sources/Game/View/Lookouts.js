import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { glowSprite } from './glow.js'

/**
 * Draws the sky lookouts: mossy stepping stones floating in a trail up to a floating island, with a
 * standing stone and a glowing orb on top. Until a lookout is reached, a faint beam of light rises
 * from its orb, so it can be picked out from across the valley.
 */
export default class Lookouts
{
    static ROCK = '#8a8f86'
    static MOSS = '#6fa548'
    static PILLAR = '#a7ab9f'
    static ORB = new THREE.Color('#9fe8ff')
    static ORB_DONE = new THREE.Color('#ffd76a')

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.lookouts = this.state.lookouts

        this.group = new THREE.Group()
        this.view.scene.add(this.group)
        this.lit = [] // { material, colour }: dimmed with the daylight and the weather

        const material = (colour) =>
        {
            const out = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
            this.lit.push({ material: out, colour: new THREE.Color(colour) })
            return out
        }
        const rock = material(Lookouts.ROCK)
        const moss = material(Lookouts.MOSS)
        const pillar = material(Lookouts.PILLAR)

        this.tops = []
        for(const lookout of this.lookouts.list)
        {
            for(const [i, stone] of lookout.stones.entries())
            {
                const slab = new THREE.Mesh(new THREE.CylinderGeometry(stone.radius, stone.radius * 0.85, stone.thickness, 7), rock)
                slab.position.set(stone.x, stone.top - stone.thickness / 2 - 0.03, stone.z)
                slab.rotation.y = i * 1.3
                const cap = new THREE.Mesh(new THREE.CylinderGeometry(stone.radius * 0.96, stone.radius, 0.08, 7), moss)
                cap.position.set(stone.x, stone.top - 0.04, stone.z)
                cap.rotation.y = slab.rotation.y
                const under = new THREE.Mesh(new THREE.ConeGeometry(stone.radius * 0.7, 0.9, 6), rock)
                under.rotation.x = Math.PI
                under.position.set(stone.x, stone.top - stone.thickness - 0.45, stone.z)
                this.group.add(slab, cap, under)
            }

            const { isle } = lookout
            const below = Math.max(1.5, Math.min(5, isle.top - lookout.foot.y - 1))
            const grass = new THREE.Mesh(new THREE.CylinderGeometry(isle.radius, isle.radius * 0.92, 0.5, 11), moss)
            grass.position.set(isle.x, isle.top - 0.25, isle.z)
            const body = new THREE.Mesh(new THREE.CylinderGeometry(isle.radius * 0.92, isle.radius * 0.75, isle.thickness - 0.5, 11), rock)
            body.position.set(isle.x, isle.top - 0.5 - (isle.thickness - 0.5) / 2, isle.z)
            const root = new THREE.Mesh(new THREE.ConeGeometry(isle.radius * 0.75, below, 9), rock)
            root.rotation.x = Math.PI
            root.position.set(isle.x, isle.top - isle.thickness - below / 2, isle.z)
            this.group.add(grass, body, root)

            // the lookout stone, off centre so there is room to stand, with its orb and beam
            const sx = isle.x + isle.radius * 0.45
            const sz = isle.z
            const stand = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.7, 0.45), pillar)
            stand.position.set(sx, isle.top + 0.85, sz)
            stand.rotation.y = lookout.index
            const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), new THREE.MeshBasicMaterial({ color: Lookouts.ORB.clone() }))
            orb.position.set(sx, isle.top + 2.1, sz)
            const halo = glowSprite(Lookouts.ORB, 2.2, 0.25)
            halo.position.copy(orb.position)
            const beam = new THREE.Mesh(
                new THREE.CylinderGeometry(0.3, 0.3, 70, 8, 1, true).translate(0, 35, 0),
                new THREE.MeshBasicMaterial({ color: Lookouts.ORB.clone(), transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }),
            )
            beam.position.copy(orb.position)
            this.group.add(stand, orb, halo, beam)
            this.tops.push({ lookout, orb, halo, beam, y: orb.position.y })
        }
    }

    update()
    {
        const t = this.state.time.elapsed
        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const weatherLight = this.view.terrains?.material?.uniforms?.uWeatherLight?.value ?? 1
        const light = daylight * weatherLight
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(light)

        const dark = 1 - Math.min(1, Math.max(0, sunHeight * 3 + 0.3))
        for(const [i, top] of this.tops.entries())
        {
            const reached = this.lookouts.reached.has(top.lookout.index)
            const colour = reached ? Lookouts.ORB_DONE : Lookouts.ORB
            top.orb.material.color.copy(colour)
            top.halo.material.color.copy(colour)
            top.orb.position.y = top.y + Math.sin(t * 1.5 + i) * 0.12
            top.orb.rotation.y = t * 0.8
            top.halo.position.y = top.orb.position.y
            top.halo.material.opacity = (0.4 + dark * 0.4) * (1 + Math.sin(t * 2 + i) * 0.15)
            top.beam.visible = !reached
            top.beam.material.opacity = 0.07 + dark * 0.1
        }
    }
}
