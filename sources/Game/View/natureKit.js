import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Trees, bushes and rocks from KayKit's Forest Nature Pack (Kay Lousberg, CC0; see
 * docs/ASSET_CREDITS.md), in public/nature/. Every model shares one small gradient texture, so each
 * becomes a single geometry drawn with one shared material: one instanced mesh per model.
 *
 * MODELS: for each kind of scenery, the models it may be drawn with, and how tall that kind
 * should stand (metres, at scale 1); `stretch` makes a model taller than it is wide.
 */
export const MODELS = {
    oak: { height: 6, names: ['Tree_1_A', 'Tree_1_B', 'Tree_1_C', 'Tree_2_C', 'Tree_2_D'] },
    birch: { height: 6.2, names: ['Tree_2_A', 'Tree_2_B', 'Tree_2_E'] },
    pine: { height: 7.5, names: ['Tree_4_A', 'Tree_4_B', 'Tree_4_C'] },
    bush: { height: 1, names: ['Bush_1_C', 'Bush_1_E', 'Bush_2_B', 'Bush_3_B'] },
    rock: { height: 1.3, names: ['Rock_3_A', 'Rock_3_C', 'Rock_3_E', 'Rock_3_G', 'Rock_3_I', 'Rock_3_K'], buried: true },
    stone: { height: 3, names: ['Rock_2_C', 'Rock_2_D'], stretch: 1.5 },
}

/** The model a scenery item is drawn with: the same one for the same item every time. */
export function pickModel(kind, item)
{
    const names = MODELS[kind]?.names
    if(!names)
        return null
    const n = Math.abs(Math.sin(item.x * 12.9898 + item.z * 78.233) * 43758.5453) % 1
    return names[Math.floor(n * names.length)]
}

let loading = null

/**
 * Load every model once: resolves to { material, geometries: { name: geometry } }, each geometry
 * scaled so the kind stands at its height, sitting on y = 0 (rocks half sunk into the ground).
 */
export function loadNatureKit(base = './nature/')
{
    if(loading)
        return loading
    const loader = new GLTFLoader()
    const texture = new THREE.TextureLoader().load(`${base}forest_texture.png`)
    texture.flipY = false // glTF's way up for textures
    const material = new THREE.MeshLambertMaterial({ map: texture })

    const jobs = []
    for(const [kind, spec] of Object.entries(MODELS))
        for(const name of spec.names)
            jobs.push(loader.loadAsync(`${base}${name}_Color1.gltf`).then((gltf) =>
            {
                gltf.scene.updateMatrixWorld(true)
                const parts = []
                gltf.scene.traverse((child) =>
                {
                    if(!child.isMesh)
                        return
                    const geometry = child.geometry.clone().applyMatrix4(child.matrixWorld)
                    for(const key of Object.keys(geometry.attributes))
                        if(!['position', 'normal', 'uv'].includes(key))
                            geometry.deleteAttribute(key)
                    parts.push(geometry.index ? geometry.toNonIndexed() : geometry)
                })
                const geometry = parts.length === 1 ? parts[0] : mergeBufferGeometries(parts)
                geometry.computeBoundingBox()
                const box = geometry.boundingBox
                const tall = spec.buried ? box.max.y : box.max.y - Math.min(0, box.min.y)
                const size = spec.height / Math.max(tall, 0.01)
                geometry.scale(size, size * (spec.stretch ?? 1), size)
                return [name, geometry]
            }))
    loading = Promise.all(jobs).then((list) => ({ material, geometries: Object.fromEntries(list) }))
    return loading
}
