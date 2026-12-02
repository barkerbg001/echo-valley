import * as THREE from 'three'

/**
 * Soft glows: a light that fades smoothly to nothing at its edge, rather than a see-through ball
 * with a hard rim. One small radial gradient is shared by every glow.
 */
let texture = null

/** A white radial gradient, bright in the middle and gone at the edge (tinted by a material's colour). */
export function glowTexture()
{
    if(texture)
        return texture
    const size = 128
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
    gradient.addColorStop(0.25, 'rgba(255, 255, 255, 0.55)')
    gradient.addColorStop(0.55, 'rgba(255, 255, 255, 0.16)')
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
    texture = new THREE.CanvasTexture(canvas)
    return texture
}

/** A glow that always faces the camera, `size` metres across, in `colour`. Set its material's opacity to light it. */
export function glowSprite(colour, size, opacity = 0)
{
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTexture(),
        color: new THREE.Color(colour),
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    }))
    sprite.scale.setScalar(size)
    return sprite
}
