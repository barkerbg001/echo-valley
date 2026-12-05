import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { glowSprite } from './glow.js'

/** A soft four-point star token (no sharp edges here), `size` metres across, lying in x and y. */
function starGeometry(size = 0.5)
{
    const shape = new THREE.Shape()
    const points = 8
    for(let i = 0; i <= points; i++)
    {
        const a = (i / points) * Math.PI * 2
        const r = (i % 2 ? 0.2 : 0.5) * size
        const x = Math.sin(a) * r
        const y = Math.cos(a) * r
        if(i === 0)
            shape.moveTo(x, y)
        else
            shape.lineTo(x, y)
    }
    const hole = new THREE.Path()
    hole.absarc(0, 0, size * 0.07, 0, Math.PI * 2, true)
    shape.holes.push(hole)
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: size * 0.12, bevelEnabled: false })
    geometry.translate(0, 0, -size * 0.06)
    return geometry
}

/**
 * Kage and Sensei Moo's rivalry, drawn (State/Kage.js): the folded note pinned beside the dojo gate
 * while one is waiting, and the star tokens: one marking where a race starts (and then where it
 * ends), five hidden round the hideout for the stars challenge, and one in the tea cellar for tea.
 */
export default class Kage
{
    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.kage = this.state.kage
        this.elevation = (x, z) => this.state.chunks.getElevationForPosition(x, z)

        const geometry = starGeometry(0.55)
        const metal = new THREE.MeshLambertMaterial({ color: '#5d6672', emissive: '#2a2f38', flatShading: true })
        const gold = new THREE.MeshLambertMaterial({ color: '#e3b84d', emissive: '#5a4210', flatShading: true })
        const make = (material) =>
        {
            const group = new THREE.Group()
            group.add(new THREE.Mesh(geometry, material))
            const glow = glowSprite('#ffe7a0', 1.6, 0.5)
            group.add(glow)
            group.visible = false
            this.view.scene.add(group)
            return group
        }
        this.stars = this.state.hideout.stars.map(() => make(metal))
        this.marker = make(gold)

        // the note: a little post with a folded paper and a star pin
        this.note = new THREE.Group()
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.3, 0.14), new THREE.MeshLambertMaterial({ color: '#4a3426' }))
        post.position.y = 0.65
        const paper = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.03), new THREE.MeshLambertMaterial({ color: '#f4eedd', emissive: '#3a3528' }))
        paper.position.set(0, 1.05, 0.09)
        paper.rotation.z = 0.12
        const pin = new THREE.Mesh(starGeometry(0.16), gold)
        pin.position.set(0.02, 1.24, 0.12)
        this.note.add(post, paper, pin)
        this.noteGlow = glowSprite('#fff2c0', 1.4, 0.4)
        this.noteGlow.position.set(0, 1.05, 0.2)
        this.note.add(this.noteGlow)
        const dojo = this.state.dojo
        this.note.position.set(this.kage.note.x, 0, this.kage.note.z)
        this.note.rotation.y = dojo.facing
        this.note.visible = false
        this.view.scene.add(this.note)
    }

    /** Sit a token at (x, z), at height y or on the ground, bobbing and turning. */
    place(token, spot, t, i = 0)
    {
        const ground = spot.y ?? this.elevation(spot.x, spot.z)
        token.position.set(spot.x, (typeof ground === 'number' ? ground : 0) + 0.9 + Math.sin(t * 2 + i) * 0.08, spot.z)
        token.children[0].rotation.y = t * 1.6 + i
        token.visible = true
    }

    update()
    {
        const t = this.state.time.elapsed
        const kage = this.kage
        const [px, , pz] = this.state.player.position.current

        // the note, while one waits (on the ground by the gate)
        const waiting = kage.waiting >= 0
        this.note.visible = waiting && Math.hypot(px - kage.note.x, pz - kage.note.z) < 220
        if(this.note.visible)
        {
            const ground = this.elevation(kage.note.x, kage.note.z)
            this.note.position.y = typeof ground === 'number' ? ground : 0
            this.noteGlow.material.opacity = 0.3 + Math.sin(t * 3) * 0.12
        }

        for(const star of this.stars)
            star.visible = false
        this.marker.visible = false
        const challenge = kage.challenge
        const progress = kage.progress
        if(!challenge || !progress)
            return
        if(challenge.type === 'stars')
            this.state.hideout.stars.forEach((spot, i) =>
            {
                if(!progress.got[i])
                    this.place(this.stars[i], spot, t, i)
            })
        else if(challenge.type === 'race')
        {
            const spot = kage.target()
            if(spot)
                this.place(this.marker, spot, t)
        }
        else if(challenge.type === 'tea')
        {
            const hideout = this.state.hideout
            const tea = hideout.plan.solid.find((s) => s.what === 'tea table')
            const s = Math.sin(hideout.facing)
            const c = Math.cos(hideout.facing)
            this.place(this.marker, { x: hideout.x + tea.x * c + tea.z * s, z: hideout.z - tea.x * s + tea.z * c, y: hideout.cellar + 0.3 }, t)
        }
    }
}
