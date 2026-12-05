import * as THREE from 'three'

import vertexShader from './shaders/grass/vertex.glsl'
import fragmentShader from './shaders/grass/fragment.glsl'

export default function GrassMaterial()
{
    const material = new THREE.ShaderMaterial({
        uniforms:
        {
            uTime: { value: null },
            uGrassDistance: { value: null },
            uPlayerPosition: { value: null },
            uTerrainSize: { value: null },
            uTerrainTextureSize: { value: null },
            uTerrainATexture: { value: null },
            uTerrainAOffset: { value: null },
            uTerrainBTexture: { value: null },
            uTerrainBOffset: { value: null },
            uTerrainCTexture: { value: null },
            uTerrainCOffset: { value: null },
            uTerrainDTexture: { value: null },
            uTerrainDOffset: { value: null },
            uNoiseTexture: { value: null },
            uFresnelOffset: { value: null },
            uFresnelScale: { value: null },
            uFresnelPower: { value: null },
            uSunPosition: { value: null },
            uWeatherLight: { value: 1 },
            uPathMap: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); t.needsUpdate = true; return t })() }, // the trails (View/Trails.js)
            uPathArea: { value: new THREE.Vector3(0, 0, 1) },
            uClearing: { value: new THREE.Vector3(0, 0, 0) },
            uClearingB: { value: new THREE.Vector3(0, 0, 0) },
            uClearingRect: { value: new THREE.Vector4(0, 0, 0, 0) }, // x, z, half width, half depth (the dojo); 0: none
            uClearingAngle: { value: 0 },
            uClearingRectB: { value: new THREE.Vector4(0, 0, 0, 0) }, // and another (Kage's hideout)
            uClearingAngleB: { value: 0 },
            uPatches: { value: Array.from({ length: 16 }, () => new THREE.Vector3(0, 0, 0)) },
            uTrample: { value: Array.from({ length: 20 }, () => new THREE.Vector3(0, 0, 0)) },
            uFade: { value: 0 },
            uRestoreCamp: { value: new THREE.Vector3(0, 0, 0) },
            uRestoreSpots: { value: Array.from({ length: 18 }, () => new THREE.Vector4(0, 0, 0, 0)) },
            uRestoreTrails: { value: Array.from({ length: 18 }, () => new THREE.Vector4(0, 0, 0, 0)) },
            uRestoreRadius: { value: 28 },
            uRestoreWidth: { value: 6 },
        },
        vertexShader: vertexShader,
        fragmentShader: fragmentShader
    })

    return material
}