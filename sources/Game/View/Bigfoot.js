import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { BIGFOOT } from '@/State/bigfootLogic.js'

/**
 * Draws Bigfoot (State/Bigfoot.js). His model was made in Blender (art/bigfoot/build_bigfoot.py →
 * public/creatures/bigfoot.glb): a chunky, textured, shaggy giant about 2.6 m tall, rigged, with
 * eleven animations (idle, walk, run, notice, wave, scratch, sniff, yawn, chest_beat, peek, sit).
 * He picks them by what he is doing, and fills the quiet moments with a scratch, a sniff, a yawn,
 * a chest-beat or a sit. Until the model has loaded he is drawn from simple boxes. His footprints
 * lie on the ground behind him.
 */
export default class Bigfoot
{
    static FUR = '#6b4a32'
    static DARK = '#533827'
    static SKIN = '#c49a74'

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.lit = []
        this.phase = 0
        this.wave = 0
        this.makeModel()
        this.makePrints()
        this.loadModel()
    }

    /** The Blender-made model: load it, size it, and get its animations ready. */
    async loadModel()
    {
        try
        {
            const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}creatures/bigfoot.glb`)
            const model = gltf.scene
            model.traverse((child) =>
            {
                if(child.isMesh)
                {
                    child.frustumCulled = false
                    // lit the same way as the game's other props (Blender's standard material comes out
                    // too bright here), keeping his textures; painted in sRGB, shown as painted
                    const from = child.material
                    if(from.map)
                        from.map.encoding = THREE.LinearEncoding
                    const material = new THREE.MeshLambertMaterial({ map: from.map ?? null, color: from.map ? '#ffffff' : from.color.clone().convertLinearToSRGB(), flatShading: true })
                    material.name = from.name
                    child.material = material
                    this.lit.push({ material, colour: material.color.clone() })
                }
            })
            const box = new THREE.Box3().setFromObject(model)
            model.scale.setScalar(BIGFOOT.height / Math.max(0.1, box.max.y - box.min.y))
            this.mixer = new THREE.AnimationMixer(model)
            this.actions = Object.fromEntries(gltf.animations.map((clip) => [clip.name, this.mixer.clipAction(clip)]))
            for(const name of ['notice', 'yawn'])
                if(this.actions[name])
                {
                    this.actions[name].setLoop(THREE.LoopOnce, 1)
                    this.actions[name].clampWhenFinished = true
                }
            this.model = model
            this.view.scene.add(model)
            this.root.visible = false
        }
        catch {} // the boxes will do
    }

    /** Cross-fade to an animation (once: it plays through, then `after` takes over). */
    play(name, { fade = 0.35, speed = 1 } = {})
    {
        const next = this.actions?.[name]
        if(!next)
            return
        next.timeScale = speed
        if(this.current === name)
            return
        next.reset().play()
        if(this.current && this.actions[this.current])
            this.actions[this.current].crossFadeTo(next, fade, false)
        this.current = name
    }

    /** Which animation suits what he is doing now. */
    choose(b, dt)
    {
        const was = this.mode
        this.mode = b.mode
        this.since = was === b.mode ? (this.since ?? 0) + dt : 0
        switch(b.mode)
        {
            case 'walk':
                return this.play('walk', { speed: 0.95 })
            case 'leave':
                // slipping away from someone who walked up: a shy peek through his fingers first
                return this.since < 1.4 && this.lastMode === 'notice' ? this.play('peek') : this.play('walk', { speed: 1.25 })
            case 'flee':
                return this.play('run', { speed: 1.1 })
            case 'notice':
                this.lastMode = 'notice'
                return this.play('notice', { fade: 0.2 })
            case 'wave':
                return this.play('wave')
            default:
                // standing about: now and then something to do: a scratch, a sniff, a yawn, a sit
                if(this.since === 0 || !this.busy)
                {
                    const roll = Math.random()
                    this.busy = roll < 0.18 ? 'sit' : roll < 0.36 ? 'scratch' : roll < 0.52 ? 'sniff' : roll < 0.64 ? 'yawn' : roll < 0.72 ? 'chest_beat' : 'idle'
                    this.busyFor = this.busy === 'sit' ? 8 : this.busy === 'yawn' ? 2.6 : this.busy === 'idle' ? 4 : 2.2
                    this.busySince = 0
                    this.lastMode = null
                }
                this.busySince += dt
                if(this.busySince > this.busyFor)
                    this.busy = null
                return this.play(this.busy ?? 'idle')
        }
    }

    material(colour)
    {
        const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
        this.lit.push({ material, colour: new THREE.Color(colour) })
        return material
    }

    makeModel()
    {
        const box = (w, h, d, colour, x = 0, y = 0, z = 0) =>
        {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.material(colour))
            mesh.position.set(x, y, z)
            return mesh
        }
        const root = new THREE.Group()
        const body = new THREE.Group() // everything above the hips: leans and bobs
        root.add(body)

        // legs: short and stout, with big feet, pivoting at the hip (0.85 m up)
        const leg = (side) =>
        {
            const hip = new THREE.Group()
            hip.position.set(0.27 * side, 0.85, 0)
            hip.add(box(0.4, 0.72, 0.44, Bigfoot.FUR, 0, -0.38, 0))
            hip.add(box(0.48, 0.17, 0.8, Bigfoot.DARK, 0, -0.77, 0.13)) // the famous big foot
            hip.add(box(0.4, 0.06, 0.1, Bigfoot.SKIN, 0, -0.83, 0.52)) // toes
            root.add(hip)
            return hip
        }
        this.legs = [leg(-1), leg(1)]

        // the body: a big shaggy barrel, lighter on the chest
        body.add(box(1.1, 1.05, 0.72, Bigfoot.FUR, 0, 1.35, 0))
        body.add(box(0.62, 0.6, 0.06, Bigfoot.SKIN, 0, 1.42, 0.37))
        body.add(box(1.2, 0.2, 0.8, Bigfoot.DARK, 0, 1.82, -0.02)) // hunched shoulders

        // arms: long, hanging near the knees, pivoting at the shoulder
        const arm = (side) =>
        {
            const shoulder = new THREE.Group()
            shoulder.position.set(0.7 * side, 1.78, 0)
            shoulder.add(box(0.32, 1.12, 0.34, Bigfoot.FUR, 0, -0.56, 0))
            shoulder.add(box(0.3, 0.22, 0.32, Bigfoot.SKIN, 0, -1.2, 0.02)) // hand
            body.add(shoulder)
            return shoulder
        }
        this.arms = [arm(-1), arm(1)]

        // the head, pivoting at the neck, set a little forward
        const head = new THREE.Group()
        head.position.set(0, 1.9, 0.08)
        head.add(box(0.62, 0.6, 0.6, Bigfoot.FUR, 0, 0.3, 0))
        head.add(box(0.46, 0.34, 0.06, Bigfoot.SKIN, 0, 0.24, 0.3)) // face
        head.add(box(0.5, 0.08, 0.1, Bigfoot.DARK, 0, 0.42, 0.31)) // heavy brow
        head.add(box(0.07, 0.07, 0.04, '#1b1410', -0.11, 0.33, 0.34)) // eyes
        head.add(box(0.07, 0.07, 0.04, '#1b1410', 0.11, 0.33, 0.34))
        head.add(box(0.16, 0.1, 0.06, '#8f6a4c', 0, 0.2, 0.35)) // nose
        head.add(box(0.22, 0.04, 0.04, '#5b3f2c', 0, 0.11, 0.34)) // a small smile
        head.add(box(0.3, 0.14, 0.3, Bigfoot.DARK, 0, 0.64, -0.04)) // a tuft on top
        body.add(head)
        this.head = head
        this.body = body
        this.root = root
        root.scale.setScalar(BIGFOOT.height / 2.65)
        root.visible = false
        this.view.scene.add(root)
    }

    makePrints()
    {
        // a footprint: a big oval-ish sole and five toe dents, pressed dark into the ground
        const shape = new THREE.Shape()
        shape.ellipse(0, 0, 0.2, 0.36, 0, Math.PI * 2)
        const sole = new THREE.ShapeGeometry(shape, 10)
        const toes = [-0.14, -0.07, 0, 0.07, 0.14].map((x, i) => new THREE.CircleGeometry(0.045 - Math.abs(i - 2) * 0.005, 6).translate(x, 0.43 - Math.abs(i - 2) * 0.03, 0))
        const parts = [sole, ...toes].map((g) => g.toNonIndexed())
        const merged = new THREE.BufferGeometry()
        const positions = parts.flatMap((g) => [...g.attributes.position.array])
        merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        merged.rotateX(-Math.PI / 2)
        this.prints = new THREE.InstancedMesh(merged, new THREE.MeshBasicMaterial({
            color: '#3b2b1d',
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
        }), 100)
        this.prints.count = 0
        this.prints.frustumCulled = false
        this.view.scene.add(this.prints)
        this.matrix = new THREE.Matrix4()
        this.quaternion = new THREE.Quaternion()
        this.scale = new THREE.Vector3(1, 1, 1)
        this.position = new THREE.Vector3()
        this.up = new THREE.Vector3(0, 1, 0)
        this.printsDrawn = -1
    }

    ground(x, z)
    {
        const h = this.state.chunks.getElevationForPosition(x, z)
        return typeof h === 'number' ? h : null
    }

    update()
    {
        const state = this.state.bigfoot
        const b = state?.bigfoot
        const dt = Math.min(this.state.time.delta, 0.1)
        const t = this.state.time.elapsed
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, this.state.sun.position.y * 2 + 0.4))
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(daylight)

        // footprints (redrawn as they come and go)
        const prints = state?.prints ?? []
        const key = prints.length && `${prints.length}:${prints[prints.length - 1].at}:${prints[0].at}`
        if(key !== this.printsDrawn)
        {
            this.printsDrawn = key
            // each new footprint treads the grass down round it, so the trail can be followed
            const latest = this.stampedUpTo ?? -Infinity
            for(const print of prints)
                if(print.at > latest || !this.stamped?.has(print))
                {
                    this.view.trails?.stamp(print.x, print.z)
                    ;(this.stamped ??= new WeakSet()).add(print)
                }
            this.stampedUpTo = prints.length ? prints[prints.length - 1].at : latest
            let n = 0
            for(const print of prints)
            {
                const h = this.ground(print.x, print.z)
                if(h === null || n >= 100)
                    continue
                this.position.set(print.x, h + 0.04, print.z)
                this.quaternion.setFromAxisAngle(this.up, print.heading)
                this.scale.set(print.foot ? -1 : 1, 1, 1) // left and right
                this.matrix.compose(this.position, this.quaternion, this.scale)
                this.prints.setMatrixAt(n++, this.matrix)
            }
            this.prints.count = n
            this.prints.instanceMatrix.needsUpdate = true
        }

        const h = b ? this.ground(b.x, b.z) : null
        const shown = !!b && state.awake && h !== null
        // the Blender model, once it has loaded
        if(this.model)
        {
            this.model.visible = shown
            this.root.visible = false
            if(!shown)
                return
            this.model.position.set(b.x, h, b.z)
            this.model.rotation.y = b.heading
            this.choose(b, dt)
            this.mixer.update(dt)
            return
        }
        this.root.visible = shown
        if(!shown)
            return
        this.root.position.set(b.x, h, b.z)
        this.root.rotation.y = b.heading

        // the stride: a heavy, rolling walk; a lumbering, leaning run
        const running = b.mode === 'flee'
        const moving = b.speed > 0.1
        this.phase += moving ? dt * b.speed * (running ? 1.5 : 2.6) : 0
        const swing = moving ? Math.sin(this.phase) * (running ? 0.75 : 0.45) : 0
        this.legs[0].rotation.x = swing
        this.legs[1].rotation.x = -swing
        this.arms[0].rotation.x = -swing * 1.1
        this.arms[1].rotation.x = swing * 1.1
        this.arms[0].rotation.z = -0.12
        this.arms[1].rotation.z = 0.12
        this.body.position.y = moving ? Math.abs(Math.sin(this.phase)) * 0.07 : Math.sin(t * 1.4) * 0.015 // bob, or breathe
        this.body.rotation.x = running ? 0.28 : moving ? 0.08 : 0.04
        this.body.rotation.z = moving ? Math.sin(this.phase) * 0.06 : 0
        this.head.rotation.set(running ? -0.25 : 0, 0, 0)

        // standing about: now and then a good scratch of the head
        if(b.mode === 'idle' && (t % 9) < 2.2)
        {
            this.arms[1].rotation.x = -2.6
            this.arms[1].rotation.z = 0.5 + Math.sin(t * 14) * 0.12
            this.head.rotation.z = -0.15
        }
        // he's heard you: stock still, head cocked
        if(b.mode === 'notice')
        {
            this.head.rotation.z = 0.2
            this.head.rotation.x = -0.1
        }
        // a big, slow wave
        if(b.mode === 'wave')
        {
            this.wave += dt
            this.arms[1].rotation.x = -2.9
            this.arms[1].rotation.z = 0.35 + Math.sin(this.wave * 7) * 0.45
            this.head.rotation.z = -0.12
        }
        else
            this.wave = 0
    }
}
