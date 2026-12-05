import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { FLOWER_COLOURS } from '@/State/sceneryLogic.js'
import { MODELS, pickModel, loadNatureKit } from './natureKit.js'

/**
 * Draws the valley's scenery with one instanced mesh per part (trunks, crowns, flower heads...), so
 * hundreds of trees cost a handful of draw calls. The set near the player is rebuilt as they move.
 * Within MODEL_NEAR, trees, bushes, rocks and standing stones are KayKit's models (natureKit.js),
 * once they have loaded; further out, and until then, they are simple shapes that cost far less.
 */
export default class Scenery
{
    static REBUILD = 20 // metres walked before the nearby scenery is gathered again
    static TALL = new Set(['trunk', 'oakCrown', 'birchTrunk', 'birchCrown', 'pineLow', 'pineHigh', 'stone'])
    static CLEAR = 3.2 // metres: a tree this close to the camera's line of sight gets out of the way
    static NONE = new THREE.Matrix4().makeScale(0, 0, 0)
    static MODEL_NEAR = 140 // metres: the models are drawn this close, the simple shapes beyond
    static MODEL_MAX = { oak: 2000, birch: 1200, pine: 1600, bush: 1400, rock: 2400, stone: 300 }

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.scenery = this.state.scenery

        this.group = new THREE.Group()
        this.view.scene.add(this.group)
        this.material = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true })

        const up = (geometry, y) => geometry.translate(0, y, 0)
        // each kind is drawn as one or more parts: [geometry, colour(s), how many at most]
        this.parts = {
            trunk: this.part(up(new THREE.CylinderGeometry(0.22, 0.32, 2.8, 6), 1.3), 6000),
            oakCrown: this.part(up(new THREE.IcosahedronGeometry(1.8, 0), 3.7).scale(1, 0.85, 1), 4000),
            birchTrunk: this.part(up(new THREE.CylinderGeometry(0.14, 0.2, 3.4, 6), 1.6), 2000),
            birchCrown: this.part(up(new THREE.IcosahedronGeometry(1.25, 0), 3.9).scale(0.9, 1.15, 0.9), 2000),
            pineLow: this.part(up(new THREE.ConeGeometry(1.7, 3.2, 7), 2.6), 4000),
            pineHigh: this.part(up(new THREE.ConeGeometry(1.15, 2.6, 7), 4.6), 4000),
            bush: this.part(up(new THREE.IcosahedronGeometry(0.85, 0), 0.35).scale(1, 0.7, 1), 1400),
            stem: this.part(up(new THREE.BoxGeometry(0.035, 0.42, 0.035), 0.2), 6000),
            bloom: this.part(up(new THREE.OctahedronGeometry(0.13, 0), 0.44), 6000),
            rock: this.part(up(new THREE.DodecahedronGeometry(0.95, 0), 0.25).scale(1, 0.7, 1), 5000),
            stone: this.part(up(new THREE.BoxGeometry(0.85, 2.9, 0.55), 1.2), 800),
            log: this.part(new THREE.CylinderGeometry(0.36, 0.42, 3.4, 7).rotateZ(Math.PI / 2).translate(0, 0.32, 0), 800),
            stump: this.part(up(new THREE.CylinderGeometry(0.36, 0.44, 0.6, 7), 0.25), 300),
        }
        this.colour = new THREE.Color()
        this.dummy = new THREE.Object3D()
        this.builtAt = null
        this.tall = []

        this.kit = null
        loadNatureKit().then((kit) => this.setKit(kit)).catch((error) => console.warn('Nature models did not load; using simple shapes', error))
    }

    /** The models have loaded: one instanced mesh for each, then build again with them. */
    setKit(kit)
    {
        this.kit = kit
        for(const [kind, spec] of Object.entries(MODELS))
            for(const name of spec.names)
            {
                const mesh = new THREE.InstancedMesh(kit.geometries[name], kit.material, Scenery.MODEL_MAX[kind] ?? 1000)
                mesh.setColorAt(0, new THREE.Color())
                mesh.count = 0
                mesh.frustumCulled = false
                mesh.max = Scenery.MODEL_MAX[kind] ?? 1000
                mesh.tall = kind !== 'bush' && kind !== 'rock'
                this.group.add(mesh)
                this.parts[`kit:${name}`] = mesh
            }
        this.builtAt = null
    }

    part(geometry, max)
    {
        const mesh = new THREE.InstancedMesh(geometry, this.material, max)
        mesh.setColorAt(0, new THREE.Color())
        mesh.count = 0
        mesh.frustumCulled = false
        mesh.max = max
        this.group.add(mesh)
        return mesh
    }

    /** One instance of a part, at an item's place, turn and size, in a colour. */
    put(name, item, colour, lift = 0)
    {
        const mesh = this.parts[name]
        if(mesh.count >= mesh.max)
            return
        const d = this.dummy
        d.position.set(item.x, item.y + lift, item.z)
        d.rotation.set(item.lean ?? 0, item.turn, (item.lean ?? 0) * 0.6)
        d.scale.setScalar(item.scale)
        d.updateMatrix()
        mesh.setMatrixAt(mesh.count, d.matrix)
        mesh.setColorAt(mesh.count, this.colour.set(colour))
        // trees remember where they are drawn, so one can step out of the camera's way
        if(Scenery.TALL.has(name) || mesh.tall)
            this.tall.push({ mesh, index: mesh.count, x: item.x, z: item.z, matrix: d.matrix.clone(), hidden: false })
        mesh.count++
    }

    /** A colour between `a` and `b`, by `t`. */
    mix(a, b, t)
    {
        return new THREE.Color(a).lerp(new THREE.Color(b), t ?? 0.5)
    }

    build(x, z)
    {
        for(const mesh of Object.values(this.parts))
            mesh.count = 0
        this.tall = []
        const near = this.scenery.constructor.NEAR
        for(const item of this.scenery.around(x, z))
        {
            // the small things only close by
            if((item.kind === 'flower' || item.kind === 'bush' || item.kind === 'stump') && Math.hypot(item.x - x, item.z - z) > near)
                continue
            const t = item.colour
            // close by: the models, gently varied in colour
            if(this.kit && MODELS[item.kind] && Math.hypot(item.x - x, item.z - z) < Scenery.MODEL_NEAR)
            {
                const model = pickModel(item.kind, item)
                const tint = item.kind === 'rock' || item.kind === 'stone'
                    ? this.mix('#cfccc4', '#ffffff', (item.turn % 1))
                    : item.kind === 'birch' ? this.mix('#d2d9b2', '#ecf0d6', t) : this.mix('#bfcbb0', '#e3ead6', t)
                this.put(`kit:${model}`, item, tint, item.kind === 'stone' ? -0.3 : item.kind === 'rock' ? 0 : -0.1)
                continue
            }
            switch(item.kind)
            {
                case 'oak':
                    this.put('trunk', item, '#6b4a2f', -0.3)
                    this.put('oakCrown', item, this.mix('#4c8a38', '#86b247', t), -0.3)
                    break
                case 'birch':
                    this.put('birchTrunk', item, '#e6e1d3', -0.3)
                    this.put('birchCrown', item, this.mix('#8fbf4d', '#c4d65a', t), -0.3)
                    break
                case 'pine':
                    this.put('trunk', item, '#5a3d27', -0.6)
                    this.put('pineLow', item, this.mix('#2c6438', '#3f7e46', t), -0.3)
                    this.put('pineHigh', item, this.mix('#336d3d', '#4a8a4c', t), -0.3)
                    break
                case 'bush':
                    this.put('bush', item, this.mix('#3f7a35', '#6a9c3f', t))
                    break
                case 'flower':
                    this.put('stem', item, '#4f8a3a')
                    this.put('bloom', item, FLOWER_COLOURS[item.colour] ?? '#ffffff')
                    break
                case 'rock':
                    this.put('rock', item, this.mix('#85857d', '#a3a096', (item.turn % 1)), -0.15 * item.scale)
                    break
                case 'stone':
                    this.put('stone', item, '#9a978c', -0.4)
                    break
                case 'log':
                    this.put('log', item, '#7a5536')
                    break
                case 'stump':
                    this.put('stump', item, '#7a5536')
                    break
            }
        }
        for(const mesh of Object.values(this.parts))
        {
            mesh.visible = mesh.count > 0 // an empty part would still cost a draw call
            mesh.instanceMatrix.needsUpdate = true
            if(mesh.instanceColor)
                mesh.instanceColor.needsUpdate = true
        }
        this.builtAt = [x, z]
    }

    /**
     * A tree right by the camera, or between it and the player, would fill the view with leaves: it
     * steps out of the way (is not drawn) until the camera moves on.
     */
    clearCamera()
    {
        const camera = this.view.camera.instance.position
        const [px, , pz] = this.state.player.position.current
        const bx = px - camera.x
        const bz = pz - camera.z
        const length = Math.max(bx * bx + bz * bz, 1e-6)
        const touched = new Set()
        for(const slot of this.tall)
        {
            // how close the tree is to the line from the camera to the player, on the ground
            const t = Math.max(0, Math.min(1, ((slot.x - camera.x) * bx + (slot.z - camera.z) * bz) / length))
            const near = t < 0.85 && Math.hypot(slot.x - (camera.x + bx * t), slot.z - (camera.z + bz * t)) < Scenery.CLEAR
            if(near === slot.hidden)
                continue
            slot.hidden = near
            slot.mesh.setMatrixAt(slot.index, near ? Scenery.NONE : slot.matrix)
            touched.add(slot.mesh)
        }
        for(const mesh of touched)
            mesh.instanceMatrix.needsUpdate = true
    }

    update()
    {
        const [x, , z] = this.state.player.position.current
        if(!this.builtAt || Math.hypot(x - this.builtAt[0], z - this.builtAt[1]) > Scenery.REBUILD)
            this.build(x, z)

        this.clearCamera()

        // dim with night and bad weather like the rest of the valley
        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const weatherLight = this.view.terrains?.material?.uniforms?.uWeatherLight?.value ?? 1
        this.material.color.setScalar(daylight * weatherLight)
        this.kit?.material.color.setScalar(daylight * weatherLight)
    }
}
