import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { pose, calfPose } from '@/State/karateCowLogic.js'

/**
 * Draws the karate cow (State/KarateCow.js), built from boxes in the valley's blocky style: an upright
 * brown-and-white cow in a white gi with a black belt and a red headband, about 1.75 m tall. She runs on her
 * hind legs with her arms pumping, bows, and chops with her right arm; a "HI-YAH!" pops up over her
 * head on the last chop. Her four calves are the same build, small, with big heads, their tongues
 * out and yellow belts; they copy her moves a beat late.
 */
export default class KarateCow
{
    // the palette, from the design sheet
    static BROWN = '#6b4f2b'
    static DARK = '#4a3520' // hooves, nostrils, tail tuft
    static WHITE = '#ffffff'
    static SHADE = '#e5e5e5' // the gi's folds
    static BLACK = '#111111'
    static PINK = '#f7a1a8'
    static RED = '#d32f2f'
    static DEEP_RED = '#8b1c1c'
    static HORN = '#f0c49a'
    static YELLOW = '#fbc02d' // the calves' belts
    static GOLD = '#ffe082'
    static TONGUE = '#ef7f8e'

    /** How the two sizes differ. */
    static MOTHER = { belt: '#111111', knot: '#2a2a2a', scale: 0.88, head: 1, tongue: false }
    static CALF = { belt: '#fbc02d', knot: '#ffe082', scale: 0.48, head: 1.3, tongue: true }

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.lit = []
        this.materials = new Map()
        this.shout = 0
        this.mother = this.build(KarateCow.MOTHER)
        this.calves = Array.from({ length: 4 }, () => this.build(KarateCow.CALF))
        this.makeShout()
    }

    material(colour)
    {
        if(!this.materials.has(colour))
        {
            const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
            this.lit.push({ material, colour: new THREE.Color(colour) })
            this.materials.set(colour, material)
        }
        return this.materials.get(colour)
    }

    /**
     * One karate cow, mother or calf, out of boxes. Returns her parts, for posing. In the valley she
     * shares the lit materials and goes into the scene; for the model showcase (`apart`) she gets
     * her own, at full colour, and is left for the caller to place.
     */
    build(style, apart = false)
    {
        const own = new Map()
        const paint = apart
            ? (colour) => own.get(colour) ?? own.set(colour, new THREE.MeshLambertMaterial({ color: colour, flatShading: true })).get(colour)
            : (colour) => this.material(colour)
        const box = (parent, w, h, d, colour, x = 0, y = 0, z = 0) =>
        {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(colour))
            mesh.position.set(x, y, z)
            parent.add(mesh)
            return mesh
        }
        const C = KarateCow
        const root = new THREE.Group()
        const body = new THREE.Group() // above the hips: bows and leans
        body.position.y = 0.78
        root.add(body)

        // legs: white gi trousers down to big brown hooves, pivoting at the hip
        const leg = (side) =>
        {
            const hip = new THREE.Group()
            hip.position.set(0.18 * side, 0.78, 0)
            box(hip, 0.29, 0.62, 0.31, C.WHITE, 0, -0.3, 0)
            box(hip, 0.03, 0.5, 0.32, C.SHADE, 0.1 * side, -0.32, 0) // a fold down the side
            box(hip, 0.31, 0.17, 0.34, C.BROWN, 0, -0.69, 0.02)
            box(hip, 0.31, 0.05, 0.08, C.DARK, 0, -0.75, 0.16) // the split of the hoof
            root.add(hip)
            return hip
        }
        const legs = [leg(-1), leg(1)]

        // the gi: white, crossed at the chest with a brown V of cow showing, and the black belt and knot
        box(body, 0.68, 0.62, 0.42, C.WHITE, 0, 0.31, 0)
        box(body, 0.07, 0.42, 0.02, C.SHADE, 0.05, 0.38, 0.215).rotation.z = 0.55 // the lapel
        box(body, 0.18, 0.12, 0.02, C.BROWN, -0.02, 0.56, 0.215)
        box(body, 0.72, 0.1, 0.46, style.belt, 0, 0.14, 0)
        box(body, 0.13, 0.11, 0.05, style.knot, 0, 0.14, 0.24)
        box(body, 0.07, 0.24, 0.03, style.belt, -0.05, 0.01, 0.245).rotation.z = -0.25
        box(body, 0.07, 0.24, 0.03, style.belt, 0.05, 0.01, 0.245).rotation.z = 0.25
        // the tail, out the back with a dark tuft
        const tail = new THREE.Group()
        tail.position.set(0, 0.12, -0.21)
        box(tail, 0.06, 0.06, 0.36, C.BROWN, 0, 0, -0.18)
        box(tail, 0.11, 0.13, 0.11, C.DARK, 0, -0.02, -0.38)
        tail.rotation.x = 0.6
        body.add(tail)

        // arms in wide white sleeves, with brown hooves for fists, pivoting at the shoulder
        const arm = (side) =>
        {
            const shoulder = new THREE.Group()
            shoulder.position.set(0.44 * side, 0.55, 0)
            box(shoulder, 0.22, 0.42, 0.24, C.WHITE, 0, -0.18, 0)
            box(shoulder, 0.23, 0.04, 0.25, C.SHADE, 0, -0.38, 0) // the cuff
            box(shoulder, 0.2, 0.17, 0.22, C.BROWN, 0, -0.48, 0)
            body.add(shoulder)
            return shoulder
        }
        const arms = [arm(-1), arm(1)]

        // the head: a big brown block with a white blaze, a wide pink muzzle, pink-lined ears,
        // tan horns and the red headband, its tails flying out behind
        const head = new THREE.Group()
        head.position.set(0, 0.62, 0.02)
        head.scale.setScalar(style.head) // a calf is mostly head
        box(head, 0.6, 0.56, 0.56, C.BROWN, 0, 0.28, 0)
        box(head, 0.3, 0.32, 0.02, C.WHITE, 0.02, 0.27, 0.285) // the blaze
        box(head, 0.16, 0.08, 0.02, C.WHITE, -0.02, 0.5, 0.285)
        box(head, 0.12, 0.16, 0.02, C.WHITE, -0.23, 0.1, 0.285) // cheek patches
        box(head, 0.12, 0.12, 0.02, C.WHITE, 0.24, 0.08, 0.285)
        box(head, 0.02, 0.2, 0.2, C.WHITE, 0.305, 0.12, -0.08) // and a patch on each side
        box(head, 0.02, 0.16, 0.22, C.WHITE, -0.305, 0.2, 0.06)
        box(head, 0.38, 0.2, 0.12, C.PINK, 0, 0.1, 0.33) // muzzle
        box(head, 0.06, 0.06, 0.02, C.DARK, -0.08, 0.1, 0.395) // nostrils
        box(head, 0.06, 0.06, 0.02, C.DARK, 0.08, 0.1, 0.395)
        for(const side of [-1, 1])
        {
            box(head, 0.09, 0.11, 0.02, C.BLACK, 0.12 * side, 0.3, 0.292) // eyes, with a glint
            box(head, 0.04, 0.04, 0.02, C.WHITE, 0.12 * side - 0.02, 0.33, 0.302)
            box(head, 0.11, 0.03, 0.02, C.BLACK, 0.12 * side, 0.39, 0.292).rotation.z = 0.35 * side // determined brows
            box(head, 0.16, 0.12, 0.09, C.BROWN, 0.37 * side, 0.38, 0) // ears
            box(head, 0.1, 0.07, 0.02, C.PINK, 0.38 * side, 0.38, 0.05)
            box(head, 0.1, 0.14, 0.1, C.HORN, 0.2 * side, 0.62, -0.02) // horns
        }
        box(head, 0.62, 0.08, 0.58, C.RED, 0, 0.46, 0) // the headband
        box(head, 0.06, 0.1, 0.1, C.DEEP_RED, 0.32, 0.46, -0.18) // its knot
        const band = new THREE.Group() // its tails, flapping out behind
        band.position.set(0.3, 0.46, -0.24)
        box(band, 0.05, 0.07, 0.32, C.RED, 0.03, 0, -0.16).rotation.y = 0.35
        box(band, 0.05, 0.06, 0.26, C.DEEP_RED, 0.02, -0.05, -0.12).rotation.y = 0.15
        head.add(band)
        if(style.tongue)
            box(head, 0.1, 0.12, 0.04, C.TONGUE, 0.03, -0.02, 0.37).rotation.z = 0.15 // a cheeky tongue out
        body.add(head)

        root.scale.setScalar(style.scale) // the mother about 1.75 m to the tips of her horns, a calf just under 1 m
        if(!apart)
        {
            root.visible = false
            this.view.scene.add(root)
        }
        return { root, body, head, legs, arms, tail, band }
    }

    /** "HI-YAH!" over her head: a sprite drawn once on a canvas. */
    makeShout()
    {
        const canvas = document.createElement('canvas')
        canvas.width = 256
        canvas.height = 96
        const c = canvas.getContext('2d')
        c.font = '900 54px system-ui, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.lineJoin = 'round'
        c.lineWidth = 12
        c.strokeStyle = '#2a1a12'
        c.strokeText('HI-YAH!', 128, 50)
        c.fillStyle = '#ffd23f'
        c.fillText('HI-YAH!', 128, 50)
        const texture = new THREE.CanvasTexture(canvas)
        this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }))
        this.sprite.scale.set(1.6, 0.6, 1)
        this.sprite.renderOrder = 10
        this.sprite.visible = false
        this.view.scene.add(this.sprite)
        this.state.karateCow.events.on('hiyah', () => { this.shout = 1.1 })
    }

    /** A mother or a calf for the model showcase, by `kind`. */
    make(kind)
    {
        return this.build(kind === 'calf' ? KarateCow.CALF : KarateCow.MOTHER, true)
    }

    /** Pose one of them: running, bowing or chopping. */
    animate(parts, actor, mode, { bow, chop }, t)
    {
        const { body, head, legs, arms, tail, band } = parts
        // running: a high-kneed sprint, arms pumping, leaning in
        const moving = actor.speed > 0.1
        const swing = moving ? Math.sin(actor.gait) * 0.9 : 0
        legs[0].rotation.set(swing, 0, 0)
        legs[1].rotation.set(-swing, 0, 0)
        arms[0].rotation.set(-swing * 1.2, 0, -0.1)
        arms[1].rotation.set(swing * 1.2, 0, 0.1)
        body.position.y = 0.78 + (moving ? Math.abs(Math.sin(actor.gait)) * 0.08 : Math.sin(t * 2) * 0.01)
        body.rotation.set(moving ? 0.22 : 0, 0, moving ? Math.sin(actor.gait) * 0.05 : 0)
        head.rotation.set(moving ? -0.18 : 0, 0, 0)
        tail.rotation.set(0.6 + (moving ? Math.sin(actor.gait * 2) * 0.3 : Math.sin(t * 3) * 0.15), 0, 0)
        band.rotation.set(moving ? -0.2 + Math.sin(t * 22) * 0.15 : 0.5 + Math.sin(t * 4) * 0.05, 0, 0)
        if(moving)
            return

        if(mode === 'bow' || mode === 'bowOut')
        {
            // a polite bow, hooves at the sides
            body.rotation.x = bow * 0.7
            arms[0].rotation.set(0, 0, -0.05)
            arms[1].rotation.set(0, 0, 0.05)
        }
        if(mode === 'chop')
        {
            // feet planted wide; the left hoof guarding, the right raised high, then chopping down
            legs[0].rotation.set(-0.35, 0, -0.25)
            legs[1].rotation.set(0.35, 0, 0.25)
            body.position.y = 0.72
            arms[0].rotation.set(-1.3, 0, 0.4)
            arms[1].rotation.set(-0.9 - chop * 1.9, 0, 0.15 - chop * 0.2)
            body.rotation.set(0.1 + (1 - chop) * 0.15, -0.2 + chop * 0.3, 0)
        }
    }

    update()
    {
        const cow = this.state.karateCow.cow
        const calves = this.state.karateCow.calves
        const dt = Math.min(this.state.time.delta, 0.1)
        const t = this.state.time.elapsed
        // the ground, or her dojo's raised floor and steps as she comes out of it or goes home
        const dojo = this.state.dojo
        const elevation = (x, z) =>
        {
            const terrain = this.state.chunks.getElevationForPosition(x, z)
            return dojo ? dojo.groundAt(x, z, terrain) : terrain
        }
        const ground = cow ? elevation(cow.x, cow.z) : null
        const shown = !!cow && typeof ground === 'number'
        this.mother.root.visible = shown
        this.shout = Math.max(0, this.shout - dt)
        this.sprite.visible = shown && this.shout > 0
        for(const [i, parts] of this.calves.entries())
            parts.root.visible = shown && !!calves[i]
        // (her lit materials are shared with Sensei and the calves at the dojo, so always kept up)
        const daylight = 0.35 + 0.65 * Math.min(1, Math.max(0, this.state.sun.position.y * 2 + 0.4))
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(daylight)
        if(!shown)
            return

        this.mother.root.position.set(cow.x, ground, cow.z)
        this.mother.root.rotation.y = cow.heading
        this.animate(this.mother, cow, cow.mode, pose(cow), t)

        for(const [i, calf] of calves.entries())
        {
            const parts = this.calves[i]
            if(!parts)
                continue
            const h = elevation(calf.x, calf.z)
            parts.root.position.set(calf.x, typeof h === 'number' ? h : ground, calf.z)
            parts.root.rotation.y = calf.heading
            const copied = calfPose(cow, calf)
            this.animate(parts, calf, copied.mode, copied, t + i)
        }

        this.sprite.position.set(cow.x, ground + 2.3 + (1.1 - this.shout) * 0.4, cow.z)
        this.sprite.material.opacity = Math.min(1, this.shout * 3)
    }
}
