import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { glowSprite } from './glow.js'

/**
 * Draws Kage's hideout (State/Hideout.js), made in Blender (art/hideout/build_hideout.py →
 * public/buildings/hideout.glb). Like the dojo it opens up when you go in, so the camera above can
 * see: the roof lifts away and the high walls turn see-through; down in the tea cellar the whole
 * house above goes too, and the stone base turns see-through. The trapdoor swings open under your
 * feet, the spinning plank turns when you go through it, the straw mat rolls up once you have found
 * the ladder behind it, the waterfall falls, and the stone lanterns glow after dark.
 */
export default class Hideout
{
    static GLASS = 0.16

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.hideout = this.state.hideout
        this.lit = []
        this.open = 0 // 0 closed up, 1 roof off
        this.down = 0 // 0 upstairs, 1 down in the cellar
        this.hatchOpen = 0
        this.spin = 0 // seconds left of the plank's turn
        this.group = new THREE.Group()
        this.group.position.set(this.hideout.x, this.hideout.base, this.hideout.z)
        this.group.rotation.y = this.hideout.facing
        this.view.scene.add(this.group)

        // no grass through the cellar's floor, nor on the steps and the path
        const s = Math.sin(this.hideout.facing)
        const c = Math.cos(this.hideout.facing)
        const [x0, x1, z0, z1] = [this.hideout.plan.house[0], this.hideout.plan.house[1], this.hideout.plan.house[2], 12]
        const mx = (x0 + x1) / 2
        const mz = (z0 + z1) / 2
        const uniforms = this.view.grass.material.uniforms
        uniforms.uClearingRectB?.value.set(this.hideout.x + mx * c + mz * s, this.hideout.z - mx * s + mz * c, (x1 - x0) / 2 + 0.6, (z1 - z0) / 2)
        if(uniforms.uClearingAngleB)
            uniforms.uClearingAngleB.value = this.hideout.facing

        this.setLanterns()
        this.setWaterfall()
        this.load()
        this.hideout.events.on('use', (id) =>
        {
            if(id === 'spin')
                this.spin = 0.6
        })
    }

    async load()
    {
        try
        {
            const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}buildings/hideout.glb`)
            const fading = new Set(['hideout-high', 'hideout-plinth'])
            gltf.scene.traverse((child) =>
            {
                if(!child.isMesh)
                    return
                // (a part with several materials is a group of meshes named part_1, part_2, ...)
                const part = [child.name, child.parent?.name].map((n) => /^hideout-[a-z]+/.exec(n ?? '')?.[0]).find(Boolean) ?? ''
                const fade = fading.has(part)
                const swap = (from) =>
                {
                    if(from.map)
                        from.map.encoding = THREE.LinearEncoding
                    const material = new THREE.MeshLambertMaterial({ map: from.map ?? null, color: from.map ? '#ffffff' : from.color.clone().convertLinearToSRGB(), flatShading: true, transparent: fade, side: fade ? THREE.DoubleSide : THREE.FrontSide })
                    this.lit.push({ material, colour: material.color.clone(), part })
                    return material
                }
                child.material = Array.isArray(child.material) ? child.material.map(swap) : swap(child.material)
            })
            this.model = gltf.scene
            const get = (name) => this.model.getObjectByName(name)
            this.parts = Object.fromEntries(['roof', 'high', 'loft', 'floor', 'plinth', 'cellar', 'hatch', 'panel', 'mat'].map((n) => [n, get(`hideout-${n}`)]))
            this.group.add(this.model)
            // the trapdoor swings on a hinge along its far edge
            const hatch = this.parts.hatch
            if(hatch)
            {
                const [x0, , z0, z1] = this.hideout.plan.hatch
                this.hinge = new THREE.Group()
                this.hinge.position.set(x0, this.hideout.plan.floor, (z0 + z1) / 2)
                this.model.add(this.hinge)
                this.hinge.attach(hatch)
            }
        }
        catch {} // no model: the walls are still there, just not drawn
    }

    setLanterns()
    {
        this.glows = []
        for(const s of this.hideout.plan.solid.filter((s) => s.what === 'lantern'))
        {
            const glow = glowSprite('#ffd58a', 2.0)
            glow.position.set(s.x, 1.35, s.z)
            this.group.add(glow)
            this.glows.push(glow)
        }
        // the paper lantern in the tea cellar
        const plan = this.hideout.plan
        this.cellarGlow = glowSprite('#ffcf7a', 2.4)
        this.cellarGlow.position.set(plan.cellar[1] - 0.4, plan.cellarFloor + 0.4, plan.cellar[2] + 0.4)
        this.group.add(this.cellarGlow)
    }

    /** A sheet of falling water from the rock's lip to the pool, and a little spray. */
    setWaterfall()
    {
        const falls = this.hideout.plan.falls
        const canvas = document.createElement('canvas')
        canvas.width = 16
        canvas.height = 64
        const context = canvas.getContext('2d')
        context.fillStyle = '#7cc0d6'
        context.fillRect(0, 0, 16, 64)
        for(let i = 0; i < 40; i++)
        {
            context.fillStyle = Math.random() < 0.5 ? '#e9f7fb' : '#a8dcea'
            context.fillRect(Math.floor(Math.random() * 16), Math.floor(Math.random() * 64), 1, 4 + Math.floor(Math.random() * 8))
        }
        this.waterTexture = new THREE.CanvasTexture(canvas)
        this.waterTexture.wrapS = this.waterTexture.wrapT = THREE.RepeatWrapping
        this.waterTexture.magFilter = THREE.NearestFilter
        this.waterTexture.repeat.set(1, 2)
        const height = falls.top - 0.1
        const sheet = new THREE.Mesh(
            new THREE.PlaneGeometry(0.9, height),
            new THREE.MeshBasicMaterial({ map: this.waterTexture, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
        )
        sheet.position.set(falls.x, height / 2 + 0.1, falls.z - 1.32)
        this.group.add(sheet)
        this.sheet = sheet
        this.spray = glowSprite('#ffffff', 2.2, 0.35)
        this.spray.position.set(falls.x, 0.4, falls.z - 1.1)
        this.group.add(this.spray)
    }

    update()
    {
        const t = this.state.time.elapsed
        const dt = Math.min(this.state.time.delta, 0.1)
        const [px, , pz] = this.state.player.position.current
        const near = Math.hypot(px - this.hideout.x, pz - this.hideout.z) < 220
        this.group.visible = near
        if(!near)
            return

        this.waterTexture.offset.y = (this.waterTexture.offset.y + dt * 1.6) % 1
        this.spray.material.opacity = 0.3 + Math.sin(t * 7) * 0.06

        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const weatherLight = this.view.terrains?.material?.uniforms?.uWeatherLight?.value ?? 1
        const light = daylight * weatherLight
        this.sheet.material.color.setScalar(Math.min(1, light + 0.15)) // the falling water dims at night too
        const dark = 1 - Math.min(1, Math.max(0, sunHeight * 3 + 0.3))
        for(const [i, glow] of this.glows.entries())
            glow.material.opacity = dark * 0.75 * (1 + Math.sin(t * 1.7 + i * 2.1) * 0.08)

        const state = this.hideout
        const level = state.in || state.level === 'cellar' ? state.level : 'ground'
        this.open += ((state.in ? 1 : 0) - this.open) * Math.min(1, dt * 6)
        this.down += ((level === 'cellar' ? 1 : 0) - this.down) * Math.min(1, dt * 6)
        this.cellarGlow.material.opacity = level === 'cellar' ? 0.7 + Math.sin(t * 2.3) * 0.06 : 0

        // the trapdoor: open while you stand on it or are below it
        const [x0, x1, z0, z1] = state.plan.hatch
        const p = { x: px, z: pz }
        const local = (() =>
        {
            const dx = p.x - state.x
            const dz = p.z - state.z
            const s = Math.sin(state.facing)
            const c = Math.cos(state.facing)
            return { x: dx * c - dz * s, z: dx * s + dz * c }
        })()
        const over = local.x > x0 - 0.4 && local.x < x1 + 0.4 && local.z > z0 - 0.4 && local.z < z1 + 0.4
        this.hatchOpen += (((over && level !== 'loft') ? 1 : 0) - this.hatchOpen) * Math.min(1, dt * 10)
        if(this.hinge)
            this.hinge.rotation.z = this.hatchOpen * 1.9

        if(!this.parts)
            return
        const { roof, high, loft, floor, plinth, hatch, panel, mat } = this.parts
        const cellar = this.down > 0.5
        if(roof)
            roof.visible = this.open < 0.5
        for(const part of [floor, hatch, panel, mat])
            if(part)
                part.visible = !cellar
        if(high)
            high.visible = !cellar
        // the loft hides while you are under it in the back room, so you can see in
        if(loft)
            loft.visible = !cellar && !(level === 'house' && state.room?.id === 'back')
        if(panel)
        {
            if(this.spin > 0)
                this.spin = Math.max(0, this.spin - dt)
            panel.rotation.y = (1 - this.spin / 0.6) * Math.PI * (this.spin > 0 ? 1 : 0)
        }
        if(mat && state.tricks.has('ladder'))
        {
            // rolled up, out of the way of the ladder
            mat.scale.y += (0.25 - mat.scale.y) * Math.min(1, dt * 4)
            mat.position.y = state.plan.floor + 1.25 + (1 - mat.scale.y) * 0.95
        }
        for(const part of this.lit)
        {
            part.material.color.copy(part.colour).multiplyScalar(light)
            if(part.part === 'hideout-high')
            {
                part.material.opacity = 1 - this.open * (1 - Hideout.GLASS)
                part.material.depthWrite = this.open < 0.5
            }
            else if(part.part === 'hideout-plinth')
            {
                part.material.opacity = 1 - this.down * (1 - Hideout.GLASS)
                part.material.depthWrite = this.down < 0.5
            }
        }
    }
}
