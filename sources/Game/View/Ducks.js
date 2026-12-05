import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneModel } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { WATER } from '@/State/waterLogic.js'

/**
 * Draws the ducks (State/Ducks.js). The models were made in Blender (art/ducks/build_ducks.py →
 * public/creatures/duck-drake.glb and duck-hen.glb): a drake with a green head, white collar,
 * chestnut chest and grey flanks, and a scalloped brown hen, each with eight animations (idle,
 * swim, dabble, fly, quack, preen, flap, waddle). Their waterline is the model's origin.
 *
 * Paddling they swim; flying their wings beat; feeding they tip tail-up; floating about they now
 * and then preen, stretch and flap, or quack (when the flock quacks, the duck that called does).
 * Until the models have loaded, simple blocks stand in.
 *
 * A mother hen's ducklings (art/ducks/build_duckling.py → duck-duckling.glb) paddle after her: they
 * swim, scoot flat out when she hurries them away, and now and then peep or flap their wing nubs.
 */
export default class Ducks
{
    static MAX = 48 // ducks drawn at once
    static SIZE = 1.45 // the Blender duck is a little small next to the valley's people
    static ONCE = ['quack', 'preen', 'flap'] // played through once, then back to bobbing about
    static LITTLE = 24 // ducklings drawn at once
    static PEEPS = ['peep', 'flap'] // a duckling's once-through moves

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.lit = []
        this.materials = {}
        this.pool = []
        this.little = []
        this.group = new THREE.Group()
        this.view.scene.add(this.group)
        this.sinceRing = 0
        this.sources = null
        this.load()
        this.state.ducks?.events?.on('quack', (at) => { this.quacked = at })
        this.state.ducks?.events?.on('peep', (at) => { this.peeped = at })
    }

    async load()
    {
        try
        {
            const loader = new GLTFLoader()
            const base = `${import.meta.env.BASE_URL}creatures/`
            const [drake, hen, duckling] = await Promise.all(['duck-drake.glb', 'duck-hen.glb', 'duck-duckling.glb'].map((file) => loader.loadAsync(base + file)))
            for(const gltf of [drake, hen, duckling])
            {
                if(!this.merge(gltf.scene))
                    gltf.scene.traverse((child) =>
                    {
                        if(!child.isMesh)
                            return
                        // lit like the game's other props; textures painted in sRGB, shown as painted
                        const from = child.material
                        if(from.map)
                            from.map.encoding = THREE.LinearEncoding
                        const material = new THREE.MeshLambertMaterial({ map: from.map ?? null, color: from.map ? '#ffffff' : from.color.clone().convertLinearToSRGB(), flatShading: true })
                        this.lit.push({ material, colour: material.color.clone() })
                        child.material = material
                    })
                gltf.scene.traverse((child) =>
                {
                    if(!child.isMesh)
                        return
                    // not drawn when out of sight: the bounds of the resting pose, made roomy enough
                    // for a flap or a dabble (clones share the geometry, so this is done once)
                    child.geometry.computeBoundingSphere()
                    child.geometry.boundingSphere.radius *= 2
                })
            }
            this.sources = { drake, hen, duckling }
            // the blocks were standing in: from now on, the models
            for(const duck of [...this.pool, ...this.little])
                this.group.remove(duck)
            this.pool = []
            this.little = []
        }
        catch(error)
        {
            console.warn('Duck models did not load; drawing simple ones', error)
        }
    }

    /**
     * A duck model is some twenty pieces on one skeleton, each its own draw call: a flock in view
     * cost hundreds. The pieces are merged into one skinned mesh for each texture (plain colours go
     * into the vertices), lit like the game's other props. False if the model is not made that way.
     */
    merge(scene)
    {
        const meshes = []
        scene.traverse((child) => child.isMesh && meshes.push(child))
        const first = meshes[0]
        const same = first?.isSkinnedMesh && meshes.every((mesh) => mesh.isSkinnedMesh && mesh.skeleton === first.skeleton && mesh.parent === first.parent
            && mesh.matrix.equals(first.matrix) && mesh.bindMatrix.equals(first.bindMatrix) && !Array.isArray(mesh.material) && !mesh.geometry.morphAttributes.position)
        if(!same)
            return false
        const sets = new Map() // texture (or none) -> geometries
        for(const mesh of meshes)
        {
            const from = mesh.material
            const geometry = mesh.geometry.clone()
            if(from.map)
            {
                from.map.encoding = THREE.LinearEncoding // painted in sRGB, shown as painted
                if(geometry.attributes.color)
                    geometry.deleteAttribute('color') // a textured piece shows its texture alone, as before
            }
            else
            {
                const colour = from.color.clone().convertLinearToSRGB()
                const colours = new Float32Array(geometry.attributes.position.count * 3)
                for(let i = 0; i < colours.length; i += 3)
                    colour.toArray(colours, i)
                geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
            }
            const key = from.map ?? 'painted'
            if(!sets.has(key))
                sets.set(key, [])
            sets.get(key).push(geometry)
        }
        const merged = [...sets.entries()].map(([map, geometries]) => [map, mergeBufferGeometries(geometries)])
        if(merged.some(([, geometry]) => !geometry))
            return false
        const parent = first.parent
        for(const mesh of meshes)
            mesh.removeFromParent()
        for(const [map, geometry] of merged)
        {
            const painted = map === 'painted'
            const material = new THREE.MeshLambertMaterial({ map: painted ? null : map, vertexColors: painted, color: '#ffffff', flatShading: true })
            this.lit.push({ material, colour: material.color.clone() })
            const mesh = new THREE.SkinnedMesh(geometry, material)
            mesh.name = `${first.name}-${painted ? 'painted' : 'textured'}`
            mesh.matrix.copy(first.matrix)
            mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale)
            parent.add(mesh)
            mesh.bind(first.skeleton, first.bindMatrix)
        }
        return true
    }

    /** One duck from the Blender models, with its own animations. */
    model(drake)
    {
        const source = drake ? this.sources.drake : this.sources.hen
        const duck = new THREE.Group()
        const body = cloneModel(source.scene) // shares the materials, so daylight dims them all
        body.scale.setScalar(Ducks.SIZE)
        duck.add(body)
        const mixer = new THREE.AnimationMixer(body)
        const actions = {}
        for(const clip of source.animations)
        {
            const action = mixer.clipAction(clip)
            if(Ducks.ONCE.includes(clip.name) || clip.name === 'dabble')
            {
                action.setLoop(THREE.LoopOnce, 1)
                action.clampWhenFinished = true
            }
            actions[clip.name] = action
        }
        duck.userData = { drake, mixer, actions, playing: null, since: 0, next: 2 + Math.random() * 6 }
        return duck
    }

    /** A duckling from its Blender model, with its own animations (or a few blocks until it loads). */
    duckling()
    {
        const duck = new THREE.Group()
        if(!this.sources)
        {
            const box = (w, h, d, colour, x, y, z) =>
            {
                const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.material(colour))
                mesh.position.set(x, y, z)
                return mesh
            }
            duck.add(box(0.19, 0.13, 0.24, '#5a4128', 0, 0.05, 0))
            duck.add(box(0.15, 0.13, 0.15, '#f6d257', 0, 0.2, 0.12))
            duck.add(box(0.06, 0.03, 0.07, '#3a3430', 0, 0.18, 0.22))
            duck.userData = { little: true }
            return duck
        }
        const body = cloneModel(this.sources.duckling.scene)
        body.scale.setScalar(Ducks.SIZE)
        duck.add(body)
        const mixer = new THREE.AnimationMixer(body)
        const actions = {}
        for(const clip of this.sources.duckling.animations)
        {
            const action = mixer.clipAction(clip)
            if(Ducks.PEEPS.includes(clip.name))
            {
                action.setLoop(THREE.LoopOnce, 1)
                action.clampWhenFinished = true
            }
            actions[clip.name] = action
        }
        duck.userData = { little: true, mixer, actions, playing: null, since: 0, next: 1 + Math.random() * 5 }
        return duck
    }

    /** What a duckling is doing, as an animation. */
    chooseLittle(duck, d, dt, peeped)
    {
        const data = duck.userData
        data.since += dt
        if(peeped)
            return this.play(duck, 'peep', 0.1, true)
        const once = Ducks.PEEPS.includes(data.playing)
        if(once && data.actions[data.playing].isRunning())
            return
        if(d.speed > 1.4)
            return this.play(duck, 'scoot', 0.15)
        if(d.speed > 0.12)
            return this.play(duck, 'swim', 0.25)
        data.next -= dt
        if(data.next <= 0)
        {
            data.next = 3 + Math.random() * 6
            return this.play(duck, Math.random() < 0.6 ? 'peep' : 'flap')
        }
        this.play(duck, 'idle')
    }

    /** Cross-fade a duck to an animation (or, with `again`, start the one it is playing over). */
    play(duck, name, fade = 0.3, again = false)
    {
        const data = duck.userData
        const next = data.actions[name]
        if(!next || (data.playing === name && !again))
            return
        const was = data.playing === name ? null : data.actions[data.playing]
        next.reset().play()
        if(was)
            was.crossFadeTo(next, fade, false)
        data.playing = name
        data.since = 0
    }

    /** What a duck is doing, as an animation. */
    choose(duck, d, flying, moving, dt)
    {
        const data = duck.userData
        data.since += dt
        if(flying)
            return this.play(duck, 'fly', 0.2)
        if(d.dabble > 0)
        {
            // tip up, feed, and come back up; again if it is still feeding
            if(data.playing !== 'dabble' || !data.actions.dabble.isRunning())
                this.play(duck, 'dabble', 0.2, true)
            return
        }
        const once = Ducks.ONCE.includes(data.playing)
        if(once && data.actions[data.playing].isRunning())
            return
        if(moving)
            return this.play(duck, 'swim')
        // floating about: now and then a preen, a stretch and a flap, or a quack
        data.next -= dt
        if(data.next <= 0 && !once)
        {
            data.next = 5 + Math.random() * 9
            const roll = Math.random()
            return this.play(duck, roll < 0.45 ? 'preen' : roll < 0.7 ? 'flap' : 'quack')
        }
        this.play(duck, 'idle')
    }

    material(colour)
    {
        if(!this.materials[colour])
        {
            const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
            this.lit.push({ material, colour: new THREE.Color(colour) })
            this.materials[colour] = material
        }
        return this.materials[colour]
    }

    /** A stand-in of blocks while the models load (or if they cannot). */
    blocks(drake)
    {
        const colours = drake
            ? { body: '#9a9a92', chest: '#7a4a32', head: '#2f6b46' }
            : { body: '#9b7650', chest: '#8a6644', head: '#8a6644' }
        const box = (w, h, d, colour, x, y, z) =>
        {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.material(colour))
            mesh.position.set(x, y, z)
            return mesh
        }
        const duck = new THREE.Group()
        duck.add(box(0.4, 0.25, 0.62, colours.body, 0, 0.1, 0))
        duck.add(box(0.37, 0.22, 0.18, colours.chest, 0, 0.12, 0.3))
        duck.add(box(0.2, 0.2, 0.22, colours.head, 0, 0.4, 0.33))
        duck.add(box(0.12, 0.05, 0.15, '#e2b23c', 0, 0.37, 0.5))
        duck.userData = { drake }
        return duck
    }

    update()
    {
        const t = this.state.time.elapsed
        const dt = Math.min(this.state.time.delta, 0.1)
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, this.state.sun.position.y * 2 + 0.4))
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(daylight)

        let n = 0
        this.sinceRing += dt
        const ring = this.sinceRing > 0.9
        if(ring)
            this.sinceRing = 0
        const quacked = this.quacked
        this.quacked = null
        for(const flock of this.state.ducks?.flocks.values() ?? [])
            for(const [i, d] of flock.ducks.entries())
            {
                if(n >= Ducks.MAX)
                    break
                let duck = this.pool[n]
                if(!duck || duck.userData.drake !== d.drake)
                {
                    if(duck)
                        this.group.remove(duck)
                    duck = this.sources ? this.model(d.drake) : this.blocks(d.drake)
                    this.pool[n] = duck
                    this.group.add(duck)
                }
                duck.visible = true
                n++
                const flying = d.height > 0.05
                const bob = flying ? 0 : Math.sin(t * 2.2 + i * 1.7) * 0.02
                // paddling along, or just floating: how far it went since the last frame
                const data = duck.userData
                const moved = data.x === undefined ? 0 : Math.hypot(d.x - data.x, d.z - data.z)
                data.speed = (data.speed ?? 0) * 0.85 + (dt > 0 ? moved / dt : 0) * 0.15
                data.x = d.x
                data.z = d.z
                duck.position.set(d.x, WATER.level - 0.02 + d.height + bob, d.z)
                duck.rotation.set(flying ? -0.12 : Math.sin(t * 1.3 + i) * 0.03, d.heading, 0)
                if(data.mixer)
                {
                    if(quacked && Math.hypot(quacked.x - d.x, quacked.z - d.z) < 1.5 && !flying && !(d.dabble > 0))
                        this.play(duck, 'quack', 0.15, true)
                    this.choose(duck, d, flying, data.speed > 0.15, dt)
                    data.mixer.update(dt)
                }
                // a small ring on the water now and then round a paddling duck near the player
                if(ring && !flying && i === 0 && this.view.water?.ring)
                {
                    const [px, , pz] = this.state.player.position.current
                    if(Math.hypot(d.x - px, d.z - pz) < 40)
                        this.view.water.ring(d.x, d.z)
                }
            }
        for(let i = n; i < this.pool.length; i++)
            this.pool[i].visible = false

        // the ducklings, in a line behind their mothers
        const peeped = this.peeped
        this.peeped = null
        let m = 0
        for(const flock of this.state.ducks?.flocks.values() ?? [])
            for(const [i, d] of (flock.brood?.ducklings ?? []).entries())
            {
                if(m >= Ducks.LITTLE)
                    break
                let duck = this.little[m]
                if(!duck || (this.sources && !duck.userData.mixer))
                {
                    if(duck)
                        this.group.remove(duck)
                    duck = this.duckling()
                    this.little[m] = duck
                    this.group.add(duck)
                }
                duck.visible = true
                m++
                const bob = Math.sin(t * 3.1 + i * 1.3) * 0.012
                duck.position.set(d.x, WATER.level - 0.01 + bob, d.z)
                duck.rotation.set(Math.sin(t * 2.3 + i) * 0.04, d.heading, Math.sin(t * 2.9 + i * 2) * 0.05)
                if(duck.userData.mixer)
                {
                    this.chooseLittle(duck, d, dt, peeped && Math.hypot(peeped.x - d.x, peeped.z - d.z) < 0.3)
                    duck.userData.mixer.update(dt)
                }
            }
        for(let i = m; i < this.little.length; i++)
            this.little[i].visible = false
    }
}
