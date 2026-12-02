// Character portraits: each character's head, drawn once from their own model (in a friendly
// three-quarter view, mid-idle) into a small picture for the HUD and the character picker. Drawn
// with the game's renderer into an off-screen target, so no second WebGL context is needed.
import * as THREE from 'three'
import { clone as cloneModel } from 'three/examples/jsm/utils/SkeletonUtils.js'

const SIZE = 192 // pixels square

export function createPortraits(game)
{
    const renderer = game.view.renderer.instance
    const target = new THREE.WebGLRenderTarget(SIZE, SIZE)
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight('#fff4e2', '#6b5a48', 0.95))
    const key = new THREE.DirectionalLight('#ffffff', 0.85)
    key.position.set(2, 3, 4)
    scene.add(key)
    const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 50)
    const pixels = new Uint8Array(SIZE * SIZE * 4)
    const cache = new Map() // letter -> Promise of a data URL
    const ready = new Map() // letter -> data URL, once drawn

    const draw = async(letter) =>
    {
        const gltf = await game.view.player.load(letter)
        const model = cloneModel(gltf.scene)
        // a moment into the idle, so it looks alive rather than stiff
        const idle = gltf.animations.find((clip) => clip.name === 'idle')
        if(idle)
        {
            const mixer = new THREE.AnimationMixer(model)
            mixer.clipAction(idle).play()
            mixer.update(0.4)
        }
        scene.add(model)
        model.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(model)
        const height = box.max.y - box.min.y
        // the head: the top part of a blocky character
        const size = height * 0.5
        const centre = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y - size * 0.46, (box.min.z + box.max.z) / 2)
        const distance = size / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.05
        camera.position.set(centre.x + distance * 0.42, centre.y + size * 0.08, centre.z + distance * 0.91)
        camera.lookAt(centre)

        // draw it off screen, then copy it out (the picture comes back upside down)
        const before = renderer.getRenderTarget()
        const clear = renderer.getClearColor(new THREE.Color())
        const alpha = renderer.getClearAlpha()
        renderer.setRenderTarget(target)
        renderer.setClearColor(0x000000, 0)
        renderer.clear()
        renderer.render(scene, camera)
        renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels)
        renderer.setRenderTarget(before)
        renderer.setClearColor(clear, alpha)
        scene.remove(model)

        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = SIZE
        const context = canvas.getContext('2d')
        const image = context.createImageData(SIZE, SIZE)
        for(let row = 0; row < SIZE; row++)
            image.data.set(pixels.subarray((SIZE - 1 - row) * SIZE * 4, (SIZE - row) * SIZE * 4), row * SIZE * 4)
        context.putImageData(image, 0, 0)
        return canvas.toDataURL('image/png')
    }

    return {
        /** A promise of the character's portrait, as a data URL (drawn once, then kept). */
        get(letter)
        {
            if(!cache.has(letter))
                cache.set(letter, draw(letter).then((url) =>
                {
                    ready.set(letter, url)
                    return url
                }).catch((error) =>
                {
                    cache.delete(letter)
                    throw error
                }))
            return cache.get(letter)
        },

        /** The portrait if it is drawn already, else null. */
        peek(letter)
        {
            return ready.get(letter) ?? null
        },
    }
}
