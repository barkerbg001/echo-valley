import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneModel } from 'three/examples/jsm/utils/SkeletonUtils.js'

/**
 * Animated animals close to the player, from public/animals/ (credited in docs/ASSET_CREDITS.md).
 * Animated models cost far more to draw than the instanced shapes further out, so each species has
 * a small pool of them, given each frame to the animals nearest the player: walking when the herd
 * walks, running when it flees, grazing or looking about when it stands.
 *
 * SPECIES: for each species drawn this way, its models (by kind: a file and a height in metres),
 * how many may be animated at once, how near, and which of the model's animations to play (and the
 * folder under public/ they are in, if not animals/).
 */
export const SPECIES = {
    deer: {
        // Quaternius's Deer and Stag (CC0)
        kinds: { doe: { file: 'Deer.glb', height: 1.55 }, stag: { file: 'Stag.glb', height: 2.1 } },
        pool: 24,
        near: 80,
        walk: 'Walk',
        run: 'Gallop',
        still: ['Eating', 'Idle', 'Idle_Headlow', 'Idle_2'],
        kindOf: (i) => (i % 3 === 0 ? 'stag' : 'doe'),
    },
    rabbit: {
        // Kenney's Cube Pets bunny (CC0)
        kinds: { rabbit: { file: 'animal-bunny.glb', height: 0.85 } },
        pool: 30,
        near: 60,
        walk: 'walk',
        run: 'run',
        still: ['eat', 'idle', 'eat', 'idle'],
        kindOf: () => 'rabbit',
    },
    fox: {
        // Kenney's Cube Pets fox (CC0)
        kinds: { fox: { file: 'animal-fox.glb', height: 0.85 } },
        pool: 12,
        near: 70,
        walk: 'walk',
        run: 'run',
        still: ['idle', 'eat', 'idle', 'idle'],
        extra: ['dance', 'gesture-positive'], // for a fox friend being petted
        kindOf: () => 'fox',
    },
    goat: {
        // made in Blender for Echo Valley (art/goats/build_goats.py), in public/creatures/
        folder: 'creatures/',
        kinds: { goat: { file: 'goat-white.glb', height: 1.12 }, goatBrown: { file: 'goat-brown.glb', height: 1.12 } },
        pool: 20,
        near: 75,
        walk: 'walk',
        run: 'run',
        still: ['graze', 'idle', 'graze', 'look', 'idle', 'graze'],
        kindOf: (i) => (i % 3 === 0 ? 'goatBrown' : 'goat'),
    },
}

export default class AnimalModels
{
    constructor(group, species)
    {
        this.group = group
        this.spec = SPECIES[species]
        this.near = this.spec.near
        this.ready = false
        this.slots = [] // { kind, root, mixer, actions, playing, key, used }
        this.byKey = new Map()
        this.load().catch((error) => console.warn(`${species} models did not load; drawing simple ones`, error))
    }

    async load()
    {
        const loader = new GLTFLoader()
        const base = `${import.meta.env.BASE_URL}${this.spec.folder ?? 'animals/'}`
        const sources = {}
        for(const [kind, { file }] of Object.entries(this.spec.kinds))
            sources[kind] = await loader.loadAsync(`${base}${file}`)

        for(const [kind, gltf] of Object.entries(sources))
        {
            // flat Lambert shading like the rest of the valley, and a size that matches the herd
            gltf.scene.traverse((child) =>
            {
                if(!child.isMesh)
                    return
                const old = child.material
                // glTF colours are linear and its textures sRGB; this renderer shows colours as
                // given, so turn them back to how they were painted
                const colour = (old.color?.clone() ?? new THREE.Color('#ffffff')).convertLinearToSRGB()
                if(old.map)
                    old.map.encoding = THREE.LinearEncoding
                child.material = new THREE.MeshLambertMaterial({ color: colour, map: old.map ?? null, flatShading: true })
                child.frustumCulled = false
            })
            gltf.scene.updateMatrixWorld(true)
            const box = new THREE.Box3().setFromObject(gltf.scene)
            gltf.size = this.spec.kinds[kind].height / Math.max(0.01, box.max.y - box.min.y)
            gltf.lift = -box.min.y * gltf.size
            gltf.clipsByName = Object.fromEntries(gltf.animations.map((clip) => [clip.name.replace(/^.*\|/, ''), clip]))
        }

        const wanted = [this.spec.walk, this.spec.run, ...this.spec.still, ...(this.spec.extra ?? [])]
        for(let i = 0; i < this.spec.pool; i++)
        {
            const kind = this.spec.kindOf(i)
            const source = sources[kind]
            const model = cloneModel(source.scene)
            model.scale.setScalar(source.size)
            model.position.y = source.lift
            const root = new THREE.Group()
            root.rotation.order = 'YXZ'
            root.add(model)
            root.visible = false
            this.group.add(root)
            const mixer = new THREE.AnimationMixer(model)
            const actions = {}
            for(const name of wanted)
                if(source.clipsByName[name] && !actions[name])
                    actions[name] = mixer.clipAction(source.clipsByName[name])
            this.slots.push({ kind, root, mixer, actions, playing: null, key: null, used: false })
        }
        this.ready = true
    }

    /** Before a frame: every slot is free until an animal claims it again. */
    begin()
    {
        for(const slot of this.slots)
            slot.used = false
    }

    /**
     * Draw animal `key` as a model, if a slot of its kind is free. Returns false when it must be
     * drawn the simple way instead.
     */
    show(key, kind, x, y, z, heading, pitch, size, { moving, fast, m, clock, pose = null })
    {
        if(!this.ready)
            return false
        // an animal keeps its slot while it stays near; a new one takes a slot nobody had last frame
        let slot = this.byKey.get(key)
        if(!slot || slot.used)
        {
            slot = this.slots.find((s) => !s.used && s.kind === kind && s.key === null)
            if(!slot)
                return false
            slot.key = key
            this.byKey.set(key, slot)
            slot.mixer.setTime(m * 0.37) // so a herd does not move in step
        }
        slot.used = true
        slot.root.visible = true
        slot.root.position.set(x, y, z)
        slot.root.rotation.set(pitch, heading, 0)
        slot.root.scale.setScalar(size)

        // what it is doing: running off, walking with the herd, or grazing and looking about
        const still = this.spec.still
        const want = pose && slot.actions[pose] ? pose : fast ? this.spec.run : moving ? this.spec.walk : still[Math.floor((clock * 0.07 + m * 0.61) % still.length)]
        const name = slot.actions[want] ? want : Object.keys(slot.actions)[0]
        if(name && slot.playing !== name)
        {
            const next = slot.actions[name]
            next.reset().play()
            if(slot.playing)
                slot.actions[slot.playing].crossFadeTo(next, 0.3, false)
            slot.playing = name
        }
        return true
    }

    /** After a frame: hide the slots nobody claimed, and move every animation on. */
    end(dt)
    {
        if(!this.ready)
            return
        for(const slot of this.slots)
        {
            if(!slot.used)
            {
                slot.root.visible = false
                if(slot.key)
                    this.byKey.delete(slot.key)
                slot.key = null
                continue
            }
            slot.mixer.update(dt)
        }
    }
}
