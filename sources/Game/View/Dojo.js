import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { toWorld } from '@/State/dojoLogic.js'
import { pose, COW } from '@/State/karateCowLogic.js'
import { glowSprite } from './glow.js'

/**
 * The meshes under `group` that share a material (and the same attributes) made into one mesh, in
 * the group's own space: a building of dozens of pieces drawn with a handful of draw calls.
 */
function mergeByMaterial(group)
{
    group.updateMatrixWorld(true)
    const inverse = group.matrixWorld.clone().invert()
    const sets = new Map()
    group.traverse((child) =>
    {
        if(!child.isMesh || child.isSkinnedMesh || Array.isArray(child.material))
            return
        const geometry = child.geometry
        const key = `${child.material.uuid}|${Object.keys(geometry.attributes).sort().join(',')}|${!!geometry.index}|${geometry.morphAttributes.position ? 'm' : ''}`
        if(!sets.has(key))
            sets.set(key, [])
        sets.get(key).push(child)
    })
    for(const meshes of sets.values())
    {
        if(meshes.length < 2)
            continue
        const geometries = meshes.map((mesh) => mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)))
        const merged = mergeBufferGeometries(geometries)
        for(const geometry of geometries)
            geometry.dispose()
        if(!merged)
            continue
        for(const mesh of meshes)
            mesh.removeFromParent()
        const mesh = new THREE.Mesh(merged, meshes[0].material)
        mesh.name = `${group.name}-merged`
        group.add(mesh)
    }
}

/**
 * Draws the karate cow's dojo (State/Dojo.js), made in Blender (art/dojo/build_dojo.py →
 * public/buildings/dojo.glb) in three parts: the base, the high walls and the roof. Step inside and
 * the roof lifts away and the high walls turn see-through, like a doll's house, so the rooms can be
 * seen from the camera above. The stone lanterns glow after dark. Sensei Moo stands at the front of
 * the hall and her four calves drill in a row before her, bowing and chopping, when she is at home.
 */
export default class Dojo
{
    static GLASS = 0.16 // how solid the high walls are from inside
    static COWS_NEAR = 90 // metres: Sensei and her calves are drawn this close

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.dojo = this.state.dojo
        this.lit = []
        this.open = 0 // 0 closed up, 1 roof off
        this.group = new THREE.Group()
        this.group.position.set(this.dojo.x, this.dojo.base, this.dojo.z)
        this.group.rotation.y = this.dojo.facing
        this.view.scene.add(this.group)

        // no grass on the floors, the steps or the path
        const middle = toWorld(this.dojo, 0, 4)
        this.view.grass.material.uniforms.uClearingRect?.value.set(middle.x, middle.z, 10.8, 12.4)
        if(this.view.grass.material.uniforms.uClearingAngle)
            this.view.grass.material.uniforms.uClearingAngle.value = this.dojo.facing

        this.setLanterns()
        this.setStudents()
        this.load()
    }

    async load()
    {
        try
        {
            const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}buildings/dojo.glb`)
            const shared = new Map() // one material per look, so the pieces can be merged below
            gltf.scene.traverse((child) =>
            {
                if(!child.isMesh)
                    return
                const high = /dojo-high/.test(child.name) || /dojo-high/.test(child.parent?.name ?? '')
                const swap = (from, painted = false) =>
                {
                    if(from.map)
                        from.map.encoding = THREE.LinearEncoding
                    // a plain colour goes into the piece's vertices (below), so every plain piece
                    // can share one material
                    const colour = from.map || painted ? new THREE.Color('#ffffff') : from.color.clone().convertLinearToSRGB()
                    const key = `${from.map?.uuid ?? ''}|${painted ? 'painted' : colour.getHexString()}|${high}`
                    if(!shared.has(key))
                    {
                        const material = new THREE.MeshLambertMaterial({ map: from.map ?? null, color: colour, vertexColors: painted, flatShading: true, transparent: high, side: high ? THREE.DoubleSide : THREE.FrontSide })
                        this.lit.push({ material, colour: material.color.clone(), high })
                        shared.set(key, material)
                    }
                    return shared.get(key)
                }
                const from = child.material
                if(!Array.isArray(from) && !from.map && !child.geometry.attributes.color)
                {
                    const colour = from.color.clone().convertLinearToSRGB()
                    const count = child.geometry.attributes.position.count
                    const colours = new Float32Array(count * 3)
                    for(let i = 0; i < count; i++)
                        colour.toArray(colours, i * 3)
                    child.geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
                    child.material = swap(from, true)
                }
                else
                    child.material = Array.isArray(from) ? from.map((m) => swap(m)) : swap(from)
            })
            // each part (base, high walls, roof) shows, hides and fades as a whole: its pieces become
            // one mesh for each material
            for(const name of ['dojo-base', 'dojo-high', 'dojo-roof'])
            {
                const part = gltf.scene.getObjectByName(name)
                if(part)
                    mergeByMaterial(part)
            }
            this.model = gltf.scene
            this.roof = this.model.getObjectByName('dojo-roof')
            this.high = this.model.getObjectByName('dojo-high')
            this.group.add(this.model)
        }
        catch {} // no model: the walls are still there, just not drawn
    }

    setLanterns()
    {
        this.glows = []
        for(const s of this.dojo.plan.solid.filter((s) => s.what === 'lantern'))
        {
            const glow = glowSprite('#ffd58a', 2.2)
            glow.position.set(s.x, 1.56, s.z)
            this.group.add(glow)
            this.glows.push(glow)
        }
    }

    /** Sensei and her calves, at home: the same models as the karate cow's, from View/KarateCow.js. */
    setStudents()
    {
        const cows = this.view.karateCow
        const plan = this.dojo.plan
        this.sensei = cows.build({ ...cows.constructor.MOTHER })
        this.view.scene.remove(this.sensei.root)
        this.group.add(this.sensei.root)
        this.sensei.root.position.set(plan.sensei.x, plan.floor, plan.sensei.z)
        this.sensei.root.rotation.y = plan.sensei.facing
        this.calves = plan.calves.map(([x, z], i) =>
        {
            const parts = cows.build({ ...cows.constructor.CALF })
            this.view.scene.remove(parts.root)
            this.group.add(parts.root)
            parts.root.position.set(x, plan.floor, z)
            parts.root.rotation.y = Math.PI // facing Sensei
            return { parts, late: 0.12 * i, gait: 0, speed: 0 }
        })
        this.drill = 0
    }

    update()
    {
        const t = this.state.time.elapsed
        const dt = Math.min(this.state.time.delta, 0.1)
        const [px, , pz] = this.state.player.position.current
        const near = Math.hypot(px - this.dojo.x, pz - this.dojo.z) < 220
        this.group.visible = near
        if(!near)
            return

        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const weatherLight = this.view.terrains?.material?.uniforms?.uWeatherLight?.value ?? 1
        const light = daylight * weatherLight

        // indoors: the roof lifts away and the high walls fade, so the camera sees in
        const inside = this.state.dojo.in
        this.open += ((inside ? 1 : 0) - this.open) * Math.min(1, dt * 6)
        if(this.roof)
            this.roof.visible = this.open < 0.5
        for(const part of this.lit)
        {
            part.material.color.copy(part.colour).multiplyScalar(light)
            if(part.high)
            {
                part.material.opacity = 1 - this.open * (1 - Dojo.GLASS)
                part.material.depthWrite = this.open < 0.5
            }
        }
        const dark = 1 - Math.min(1, Math.max(0, sunHeight * 3 + 0.3))
        for(const [i, glow] of this.glows.entries())
            glow.material.opacity = dark * 0.75 * (1 + Math.sin(t * 1.7 + i * 2.1) * 0.08)

        // Sensei and the calves, while she is home and you are near enough to see them: each cow is
        // some fifty little blocks, so five of them cost more draws than the rest of the valley
        const home = this.state.dojo.senseiHome && Math.hypot(px - this.dojo.x, pz - this.dojo.z) < Dojo.COWS_NEAR
        this.sensei.root.visible = home
        for(const calf of this.calves)
            calf.parts.root.visible = home
        if(!home)
            return
        // the drill: bow, three chops, a breath, again; the calves a beat behind her
        this.drill += dt
        const cycle = COW.bow + COW.chop * COW.chops + 1.2
        const stance = (timer) =>
        {
            const at = ((timer % cycle) + cycle) % cycle
            if(at < COW.bow)
                return { mode: 'bow', ...pose({ mode: 'bow', timer: at }) }
            if(at < COW.bow + COW.chop * COW.chops)
                return { mode: 'chop', ...pose({ mode: 'chop', timer: at - COW.bow }) }
            return { mode: 'chop', bow: 0, chop: 0 }
        }
        const cows = this.view.karateCow
        // when you are close she stops to face you, and the calves keep drilling
        const talking = Math.hypot(px - this.state.dojo.sensei.x, pz - this.state.dojo.sensei.z) < 4
        const her = talking ? { mode: 'idle', bow: 0, chop: 0 } : stance(this.drill)
        cows.animate(this.sensei, { speed: 0, gait: 0 }, her.mode, her, t)
        if(talking)
        {
            const want = Math.atan2(px - this.state.dojo.sensei.x, pz - this.state.dojo.sensei.z) - this.dojo.facing
            this.sensei.root.rotation.y += Math.atan2(Math.sin(want - this.sensei.root.rotation.y), Math.cos(want - this.sensei.root.rotation.y)) * Math.min(1, dt * 5)
        }
        else
            this.sensei.root.rotation.y += Math.atan2(Math.sin(-this.sensei.root.rotation.y), Math.cos(-this.sensei.root.rotation.y)) * Math.min(1, dt * 3)
        for(const [i, calf] of this.calves.entries())
        {
            const posed = stance(this.drill - calf.late)
            cows.animate(calf.parts, calf, posed.mode, posed, t + i)
        }
    }
}
