import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'

import { MODEL, SPECIES as LOOK, put } from './wildlifeModels.js'
import { memberOffset, memberSpot } from '@/State/wildlifeLogic.js'
import { resolve, BODIES } from '@/State/collisionLogic.js'
import AnimalModels from './AnimalModels.js'

/**
 * Draws every herd with one instanced mesh per model (stag, doe, goat, rabbit, bird on the ground,
 * bird in flight) and one for all the swinging legs, so hundreds of animals cost a handful of
 * draw calls.
 */
export default class Wildlife
{
    static MAX = { stag: 120, doe: 240, goat: 200, rabbit: 160, fox: 80, bird: 200, birdFly: 200 }
    static MAX_LEGS = 2400

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.scene = this.view.scene

        this.group = new THREE.Group()
        this.scene.add(this.group)

        // flat-shaded and tinted per animal; lit by the scene's lights like the player
        this.material = new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true, flatShading: true })
        this.legMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true })

        this.meshes = {}
        for(const [key, max] of Object.entries(Wildlife.MAX))
            this.meshes[key] = this.instanced(MODEL[key], this.material, max)
        this.legs = this.instanced(MODEL.limb, this.legMaterial, Wildlife.MAX_LEGS)

        this.color = new THREE.Color()
        // animated deer, rabbits, foxes and goats close by, once loaded (AnimalModels.js)
        this.models = { deer: new AnimalModels(this.group, 'deer'), rabbit: new AnimalModels(this.group, 'rabbit'), fox: new AnimalModels(this.group, 'fox'), goat: new AnimalModels(this.group, 'goat') }
    }

    /**
     * Press the grass down round the player and the animated animals nearest them, so a rabbit in
     * a meadow is not lost in the grass and you leave a little trail as you walk.
     */
    trample(px, pz)
    {
        const spots = this.view.grass?.material?.uniforms?.uTrample?.value
        if(!spots)
            return
        const RADIUS = { rabbit: 2.2, fox: 2.2, doe: 2, stag: 2.2, goat: 1.8, goatBrown: 1.8 }
        const near = [{ x: px, z: pz, r: 0.9, d: 0 }]
        for(const pool of Object.values(this.models))
            for(const slot of pool.slots)
                if(slot.root.visible)
                {
                    const { x, z } = slot.root.position
                    near.push({ x, z, r: (RADIUS[slot.kind] ?? 1.2) * slot.root.scale.x, d: Math.hypot(x - px, z - pz) })
                }
        // and round the elemental blobs, which are small enough to vanish in a meadow
        for(const spot of this.view.blobs?.spots() ?? [])
            near.push({ ...spot, d: Math.hypot(spot.x - px, spot.z - pz) })
        near.sort((a, b) => a.d - b.d)
        for(const [i, spot] of spots.entries())
        {
            const one = near[i]
            spot.set(one ? one.x : 0, one ? one.z : 0, one ? one.r : 0)
        }
    }

    instanced(geometry, material, max)
    {
        const mesh = new THREE.InstancedMesh(geometry, material, max)
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        mesh.setColorAt(0, new THREE.Color()) // creates the per-instance colour buffer
        mesh.count = 0
        mesh.frustumCulled = false
        this.group.add(mesh)
        return mesh
    }

    update()
    {
        const wildlife = this.state.wildlife
        const elevation = wildlife.elevation
        const count = { stag: 0, doe: 0, goat: 0, rabbit: 0, fox: 0, bird: 0, birdFly: 0 }
        let legs = 0
        const [px, , pz] = this.state.player.position.current
        for(const pool of Object.values(this.models))
            pool.begin()
        // the fox friend, trotting along behind you
        const friend = this.state.foxFriend?.fox
        if(friend)
        {
            const floor = elevation(friend.x, friend.z)
            if(typeof floor === 'number')
                this.models.fox.show('friend', 'fox', friend.x, Math.max(floor, 0), friend.z, friend.heading, 0, 1, { moving: friend.moving, fast: friend.fast, m: 0, clock: this.state.time.elapsed, pose: this.state.foxFriend.petting ? 'dance' : null })
        }

        for(const herd of wildlife.herds.values())
        {
            const look = LOOK[herd.species]
            const flying = herd.species === 'bird' && herd.moving
            // the herd's members spread round it: none of them stands inside a tree or a rock
            const solid = flying ? [] : (this.state.scenery?.bodiesNear(herd.x, herd.z, 8) ?? [])
            for(let m = 0; m < herd.size; m++)
            {
                // where it stands round the herd: never out over the water
                let { x, z } = flying ? { x: herd.x + memberOffset(herd, m).x, z: herd.z + memberOffset(herd, m).z } : memberSpot(herd, m, elevation)
                if(solid.length)
                    ({ x, z } = resolve(x, z, BODIES[herd.species]?.radius ?? 0.4, solid))
                let heading = herd.moving ? herd.heading + (((m * 37) % 7) - 3) * 0.07 : herd.heading + m * 1.7
                let pitch = 0
                let key = herd.species
                const scale = (herd.species === 'rabbit' ? 1.35 : herd.species === 'bird' ? 1.3 : 1) * (0.92 + ((m * 29) % 17) / 100)

                const ground = elevation(x, z)
                if(typeof ground !== 'number')
                    continue
                let y = Math.max(ground, 0)

                if(flying)
                {
                    // the flock wheels above its ground, climbing as it flees
                    const angle = m * 2.4 + herd.clock * 0.9
                    const radius = 7 + m * 1.4
                    x = herd.x + Math.cos(angle) * radius
                    z = herd.z + Math.sin(angle) * radius
                    heading = Math.atan2(-Math.sin(angle), Math.cos(angle))
                    y += 12 + Math.sin(herd.clock * 1.3 + m) * 1.2
                    pitch = Math.sin(herd.clock * 1.3 + m + 1.5) * 0.12
                    key = 'birdFly'
                }
                else if(herd.species === 'deer')
                    key = m % 3 === 0 ? 'stag' : 'doe'

                // standing on a hillside: tilt nose-up or nose-down with the ground under it, so
                // every foot touches the slope (level, the downhill legs would hang in the air)
                let slope = 0
                if(!flying && ground > 0)
                {
                    const reach = (herd.species === 'rabbit' ? 0.25 : herd.species === 'fox' ? 0.3 : herd.species === 'bird' ? 0.1 : 0.55) * scale
                    const front = elevation(x + Math.sin(heading) * reach, z + Math.cos(heading) * reach)
                    const back = elevation(x - Math.sin(heading) * reach, z - Math.cos(heading) * reach)
                    if(typeof front === 'number' && typeof back === 'number')
                    {
                        slope = Math.max(-0.5, Math.min(0.5, -Math.atan2(front - back, reach * 2)))
                        y = Math.max((front + back) / 2, 0)
                    }
                }
                pitch += slope

                const phase = herd.clock * look.cadence * (herd.speed > 3 ? 1.8 : 1) + m * 1.3
                if(herd.species === 'rabbit' && herd.moving)
                {
                    y += Math.abs(Math.sin(phase)) * 0.16
                    pitch = -Math.cos(phase) * 0.22
                }

                const size = key === 'doe' ? scale * 0.9 : scale
                // goats come in white and brown (one in three brown), near and far alike
                const brown = herd.species === 'goat' && m % 3 === 0
                const kind = brown ? 'goatBrown' : key
                // a deer, rabbit, fox or goat close by is the animated model instead (standing on the ground:
                // the model hops by itself)
                const pool = this.models[herd.species]
                if(pool && !flying && Math.hypot(x - px, z - pz) < pool.near
                    && pool.show(`${herd.id}:${m}`, kind, x, Math.max(ground, 0) + (herd.species === 'rabbit' ? 0 : y - Math.max(ground, 0)), z, heading, slope, key === 'doe' ? size / 0.9 : herd.species === 'rabbit' ? size / 1.35 : size, { moving: herd.moving, fast: herd.speed > 3, m, clock: herd.clock }))
                    continue
                const mesh = this.meshes[key]
                const k = count[key]
                if(k >= Wildlife.MAX[key])
                    continue
                count[key]++
                put(mesh, k, x, y, z, heading, pitch, 0, 0, 0, 0, size, size, size)
                mesh.setColorAt(k, this.color.set(brown ? '#8c5c3a' : look.tint).multiplyScalar(0.86 + ((m * 53) % 25) / 100))

                if(look.legs.length && legs + 4 <= Wildlife.MAX_LEGS)
                {
                    const swing = herd.moving ? Math.sin(phase) * look.stride : 0
                    this.color.multiplyScalar(0.72)
                    for(let q = 0; q < 4; q++)
                    {
                        put(this.legs, legs, x, y, z, heading, slope, look.legs[q][0] * size, look.hip * size, look.legs[q][1] * size, (q === 0 || q === 3 ? 1 : -1) * swing, look.thick * size, look.hip * size, look.thick * size)
                        this.legs.setColorAt(legs++, this.color)
                    }
                }
            }
        }

        for(const pool of Object.values(this.models))
            pool.end(Math.min(this.state.time.delta, 0.1))
        this.trample(px, pz)

        for(const [key, mesh] of Object.entries(this.meshes))
            this.flush(mesh, count[key])
        this.flush(this.legs, legs)

        // Dim with night and bad weather like the rest of the valley
        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const weatherLight = this.view.terrains.material.uniforms.uWeatherLight.value
        const light = daylight * weatherLight
        this.material.color.setScalar(light)
        this.legMaterial.color.setScalar(light)
    }

    flush(mesh, n)
    {
        mesh.count = n
        mesh.instanceMatrix.needsUpdate = true
        if(mesh.instanceColor)
            mesh.instanceColor.needsUpdate = true
    }
}
