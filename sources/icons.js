// Little pictures of the found things (for the hotbar) and the camp pieces (for the build panel),
// each drawn once from its own model in a three-quarter view, with the game's renderer into an
// off-screen target (as portraits.js does), so they look like what you see in the valley.
import * as THREE from 'three'

const SIZE = 96 // pixels square

export function createIcons(game)
{
    const renderer = game.view.renderer.instance
    const target = new THREE.WebGLRenderTarget(SIZE, SIZE)
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight('#fff4e2', '#6b5a48', 1))
    const key = new THREE.DirectionalLight('#ffffff', 0.8)
    key.position.set(2, 4, 3)
    scene.add(key)
    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100)
    const pixels = new Uint8Array(SIZE * SIZE * 4)
    const cache = new Map()
    // one material for each colour, kept: disposing them would throw their shader away too, so
    // every icon after would stall to compile it again
    const materials = new Map()
    const material = (colour) =>
    {
        const key = new THREE.Color(colour).getHexString()
        if(!materials.has(key))
            materials.set(key, new THREE.MeshLambertMaterial({ color: colour, flatShading: true }))
        return materials.get(key)
    }

    /** Draw a group of [geometry, colour] parts into a data URL. */
    const draw = (parts) =>
    {
        const group = new THREE.Group()
        for(const [geometry, colour] of parts)
            group.add(new THREE.Mesh(geometry, material(colour)))
        scene.add(group)
        group.updateMatrixWorld(true)
        const sphere = new THREE.Box3().setFromObject(group).getBoundingSphere(new THREE.Sphere())
        const distance = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.02
        const view = new THREE.Vector3(0.55, 0.5, 0.85).normalize().multiplyScalar(distance)
        camera.position.copy(sphere.center).add(view)
        camera.lookAt(sphere.center)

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
        scene.remove(group)

        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = SIZE
        const context = canvas.getContext('2d')
        const image = context.createImageData(SIZE, SIZE)
        for(let row = 0; row < SIZE; row++)
            image.data.set(pixels.subarray((SIZE - 1 - row) * SIZE * 4, (SIZE - row) * SIZE * 4), row * SIZE * 4)
        context.putImageData(image, 0, 0)
        return canvas.toDataURL('image/png')
    }

    const once = (key, make) =>
    {
        if(!cache.has(key))
        {
            let url = null
            try { url = make() } catch {}
            cache.set(key, url)
        }
        return cache.get(key)
    }

    return {
        /** A found thing's picture (stone, log, flower, mushroom, shell), or null. */
        thing: (kind) => once(`thing:${kind}`, () =>
        {
            const parts = game.view.corners?.parts?.[kind]
            return parts ? draw(parts.map((part) => [part.geometry, part.colour])) : null
        }),
        /** A camp piece's picture, or null. */
        piece: (piece) => once(`piece:${piece}`, () =>
        {
            const parts = game.view.builds?.parts(piece)
            return parts ? draw(parts) : null
        }),
    }
}
