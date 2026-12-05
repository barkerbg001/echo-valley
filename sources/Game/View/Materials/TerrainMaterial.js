import * as THREE from 'three'

import vertexShader from './shaders/terrain/vertex.glsl'
import fragmentShader from './shaders/terrain/fragment.glsl'

export default function TerrainMaterial()
{
    const material = new THREE.ShaderMaterial({
        uniforms:
        {
            uPlayerPosition: { value: null },
            uGradientTexture: { value: null },
            uLightnessSmoothness: { value: null },
            uFresnelOffset: { value: null },
            uFresnelScale: { value: null },
            uFresnelPower: { value: null },
            uSunPosition: { value: null },
            uFogTexture: { value: null },
            uFogBoost: { value: 0 },
            uWeatherLight: { value: 1 },
            uPathMap: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); t.needsUpdate = true; return t })() }, // the trails (View/Trails.js)
            uPathArea: { value: new THREE.Vector3(0, 0, 1) },
            uTime: { value: 0 },
            uGrassDistance: { value: null },
            uTexture: { value: null },
            uFade: { value: 0 },
            uRestoreCamp: { value: new THREE.Vector3(0, 0, 0) },
            uRestoreSpots: { value: Array.from({ length: 18 }, () => new THREE.Vector4(0, 0, 0, 0)) },
            uRestoreTrails: { value: Array.from({ length: 18 }, () => new THREE.Vector4(0, 0, 0, 0)) },
            uRestoreRadius: { value: 28 },
            uRestoreWidth: { value: 6 },
            uCaveCut: { value: new THREE.Vector4(0, 0, 0, 0) }, // Grut's cave: the mouth's middle (x, z), half its width and its depth into the hill; width 0: none
            uCaveAngle: { value: 0 }, // the way the cave's mouth faces
        },
        vertexShader: vertexShader,
        fragmentShader: fragmentShader
    })

    return material
}
