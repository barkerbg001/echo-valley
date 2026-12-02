import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { FLOWER_COLOURS } from '@/State/sceneryLogic.js'
import { glowSprite } from './glow.js'

/**
 * Draws the camper jobs at camp: the echo basket by the stone (with the echoes in it), a flower
 * bed for each gardener, lantern posts for the lamplighters (lit at night), and Suki's kite.
 * The bigger fire for the fire tenders is drawn by the camp itself.
 */
export default class CampJobs
{
    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.jobs = this.state.campJobs
        this.camp = this.state.camp
        this.places = this.jobs.places
        this.lit = []

        this.group = new THREE.Group()
        this.view.scene.add(this.group)
        this.setBasket()
        this.setBeds()
        this.setPosts()
        this.setKite()
    }

    material(colour)
    {
        const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
        this.lit.push({ material, colour: new THREE.Color(colour) })
        return material
    }

    ground(x, z)
    {
        const h = this.state.chunks.getElevationForPosition(x, z)
        return typeof h === 'number' ? h : this.camp.y
    }

    setBasket()
    {
        const { x, z } = this.places.basket
        const basket = new THREE.Group()
        const weave = this.material('#b0844d')
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.4, 10, 1, true), weave)
        body.material.side = THREE.DoubleSide
        body.position.y = 0.2
        const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.32, 10).rotateX(-Math.PI / 2), weave)
        bottom.position.y = 0.02
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 5, 14).rotateX(Math.PI / 2), this.material('#8a6236'))
        rim.position.y = 0.4
        basket.add(body, bottom, rim)
        // the echoes in it: up to eight shown, heaped
        this.orbs = []
        const orb = new THREE.IcosahedronGeometry(0.1, 0)
        for(let i = 0; i < 8; i++)
        {
            const mesh = new THREE.Mesh(orb, new THREE.MeshBasicMaterial({ color: '#bff1ff' }))
            const a = i * 2.4
            const r = i === 0 ? 0 : 0.18
            mesh.position.set(Math.sin(a) * r, 0.36 + Math.floor(i / 4) * 0.12, Math.cos(a) * r)
            basket.add(mesh)
            this.orbs.push(mesh)
        }
        this.basketGlow = glowSprite('#9fe8ff', 1.3)
        this.basketGlow.position.y = 0.5
        basket.add(this.basketGlow)
        basket.position.set(x, this.ground(x, z), z)
        this.basket = basket
        this.group.add(basket)
    }

    setBeds()
    {
        const soil = this.material('#5a3d29')
        const stem = new THREE.BoxGeometry(0.04, 0.4, 0.04).translate(0, 0.2, 0)
        const bloom = new THREE.OctahedronGeometry(0.12, 0).translate(0, 0.42, 0)
        const stemMaterial = this.material('#4f8a3a')
        this.beds = this.places.beds.map((place, b) =>
        {
            const bed = new THREE.Group()
            const patch = new THREE.Mesh(new THREE.CircleGeometry(1.1, 9).rotateX(-Math.PI / 2), soil)
            patch.position.y = 0.04
            bed.add(patch)
            for(let i = 0; i < 14; i++)
            {
                const a = i * 2.39996
                const r = 0.25 + Math.sqrt(i / 14) * 0.75
                const colour = FLOWER_COLOURS[(b * 2 + i) % FLOWER_COLOURS.length]
                const s = new THREE.Mesh(stem, stemMaterial)
                const h = new THREE.Mesh(bloom, new THREE.MeshBasicMaterial({ color: colour }))
                for(const m of [s, h])
                {
                    m.position.set(Math.sin(a) * r, 0, Math.cos(a) * r)
                    bed.add(m)
                }
            }
            bed.position.set(place.x, this.ground(place.x, place.z), place.z)
            bed.visible = false
            this.group.add(bed)
            return bed
        })
    }

    setPosts()
    {
        const wood = this.material('#6b4a2f')
        const pole = new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6).translate(0, 1.1, 0)
        const box = new THREE.BoxGeometry(0.26, 0.32, 0.26)
        this.posts = this.places.posts.map((place) =>
        {
            const post = new THREE.Group()
            post.add(new THREE.Mesh(pole, wood))
            const lamp = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: '#ffd76a' }))
            lamp.position.y = 2.3
            const glow = glowSprite('#ffc86a', 2.2)
            glow.position.y = 2.3
            post.add(lamp, glow)
            post.position.set(place.x, this.ground(place.x, place.z), place.z)
            post.visible = false
            this.group.add(post)
            return { post, lamp, glow }
        })
    }

    /** Where Suki's left hand is now (the end of her arm in her drawn model), or null. */
    kiteHand(kiter)
    {
        const root = kiter && this.view.wanderers?.drawn.get(kiter.id)?.root
        const arm = root?.getObjectByName('arm-left')
        if(!arm)
            return null
        root.updateMatrixWorld(true)
        const hand = arm.localToWorld(new THREE.Vector3(0.2, -1, 0))
        return [hand.x, hand.y, hand.z]
    }

    setKite()
    {
        const kite = new THREE.Group()
        const shape = new THREE.Shape()
        shape.moveTo(0, 0.7)
        shape.lineTo(0.45, 0)
        shape.lineTo(0, -0.9)
        shape.lineTo(-0.45, 0)
        shape.closePath()
        const sail = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: '#ff8fb1', side: THREE.DoubleSide }))
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.4, 0.05).translate(0, -1.6, 0), new THREE.MeshBasicMaterial({ color: '#ffd84d' }))
        kite.add(sail, tail)
        this.kite = kite
        this.kite.visible = false
        this.group.add(kite)
        this.stringGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
        this.string = new THREE.Line(this.stringGeometry, new THREE.LineBasicMaterial({ color: '#f4f1ff', transparent: true, opacity: 0.6 }))
        this.string.frustumCulled = false
        this.string.visible = false
        this.group.add(this.string)
    }

    update()
    {
        const t = this.state.time.elapsed
        const count = this.jobs.workers
        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const dark = 1 - Math.min(1, Math.max(0, sunHeight * 3 + 0.3))
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(daylight)

        // the basket: shown once someone gathers, with what is in it
        this.basket.visible = count.gather > 0 || this.jobs.basket.echoes > 0
        const inside = this.jobs.basket.echoes
        for(const [i, orb] of this.orbs.entries())
            orb.visible = i < inside
        this.basketGlow.material.opacity = inside > 0 ? 0.35 + Math.sin(t * 3) * 0.1 : 0

        // a flower bed for each gardener
        for(const [i, bed] of this.beds.entries())
            bed.visible = i < count.garden

        // two lantern posts for each lamplighter, lit at night
        for(const [i, { post, lamp, glow }] of this.posts.entries())
        {
            post.visible = i < count.lamps * 2
            lamp.material.color.set(dark > 0.2 ? '#ffd76a' : '#8a7a55')
            glow.material.opacity = dark > 0.2 ? (0.25 + dark * 0.45) * (1 + Math.sin(t * 6 + i) * 0.05) : 0
        }

        // Suki's kite, tugging on its string over camp
        const flying = count.kite > 0
        this.kite.visible = flying
        this.string.visible = flying
        if(flying)
        {
            const kiter = [...this.state.wanderers.people.values()].find((p) => p.resident && p.settled && p.character === 'n')
            // the string runs from Suki's raised hand (the tip of her arm), not her middle
            const from = this.kiteHand(kiter) ?? (kiter ? [kiter.x, this.ground(kiter.x, kiter.z) + 1.3, kiter.z] : [this.camp.x, this.camp.y + 1.3, this.camp.z])
            const x = this.camp.x + Math.sin(t * 0.21) * 6 + 4
            const z = this.camp.z + Math.cos(t * 0.17) * 5 - 3
            const y = this.camp.y + 17 + Math.sin(t * 0.6) * 1.5
            this.kite.position.set(x, y, z)
            this.kite.rotation.set(Math.sin(t * 1.1) * 0.25, t * 0.15, Math.sin(t * 0.9) * 0.4)
            const p = this.stringGeometry.attributes.position
            p.setXYZ(0, ...from)
            p.setXYZ(1, x, y - 0.8, z)
            p.needsUpdate = true
        }
    }
}
