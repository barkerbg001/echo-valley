import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'

import { POWER_UPS } from '@/State/collectiblesLogic.js'

/**
 * Draws the echoes (bobbing, spinning glowing orbs: blue on the ground, gold when they float high,
 * silvery lilac for the moon echoes that come out after dark)
 * and the power-ups (a shape per kind over a glowing ring). They are unlit, so they glow at night.
 */
export default class Collectibles
{
    static MAX_ECHOES = 600
    static ECHO_COLOUR = new THREE.Color('#9fe8ff')
    static SKY_COLOUR = new THREE.Color('#ffd76a')
    static MOON_COLOUR = new THREE.Color('#e4dcff') // moon echoes: silvery lilac, out after dark

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.scene = this.view.scene

        this.group = new THREE.Group()
        this.scene.add(this.group)

        this.setEchoes()
        this.setPowerUps()
        this.matrix = new THREE.Matrix4()
        this.quaternion = new THREE.Quaternion()
        this.euler = new THREE.Euler()
        this.scale = new THREE.Vector3()
        this.position = new THREE.Vector3()
    }

    setEchoes()
    {
        const core = new THREE.IcosahedronGeometry(0.26, 0)
        const glow = new THREE.IcosahedronGeometry(0.5, 1)
        this.echoCore = new THREE.InstancedMesh(core, new THREE.MeshBasicMaterial({ color: '#ffffff' }), Collectibles.MAX_ECHOES)
        this.echoGlow = new THREE.InstancedMesh(glow, new THREE.MeshBasicMaterial({
            color: '#ffffff',
            transparent: true,
            opacity: 0.28,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }), Collectibles.MAX_ECHOES)
        for(const mesh of [this.echoCore, this.echoGlow])
        {
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
            mesh.setColorAt(0, Collectibles.ECHO_COLOUR)
            mesh.count = 0
            mesh.frustumCulled = false
            this.group.add(mesh)
        }
    }

    setPowerUps()
    {
        // Each kind is built from a few parts (a geometry and a colour), shared by every power-up of
        // that kind. The parts spin together above a ring in the power-up's colour.
        const SILVER = '#d9dde3'
        const magnetLeg = (side) => new THREE.BoxGeometry(0.18, 0.3, 0.18).translate(side * 0.28, 0.15, 0)
        const magnetTip = (side) => new THREE.BoxGeometry(0.19, 0.13, 0.19).translate(side * 0.28, 0.365, 0)
        const parts = {
            boots: this.bootParts(),
            feather: this.featherParts(),
            spring: this.springParts(),
            leaf: this.leafParts(),
            // a horseshoe magnet: a red U with straight legs and silver tips
            magnet: [
                { geometry: new THREE.TorusGeometry(0.28, 0.09, 8, 16, Math.PI).rotateZ(Math.PI) },
                { geometry: magnetLeg(-1) },
                { geometry: magnetLeg(1) },
                { geometry: magnetTip(-1), colour: SILVER },
                { geometry: magnetTip(1), colour: SILVER },
            ],
        }
        this.powerLook = {}
        for(const [kind, power] of Object.entries(POWER_UPS))
            this.powerLook[kind] = parts[kind].map((part) => ({
                geometry: part.geometry,
                material: new THREE.MeshBasicMaterial({ color: part.colour ?? power.colour }),
            }))
        this.ring = new THREE.TorusGeometry(0.62, 0.04, 6, 32).rotateX(Math.PI / 2)
        this.ringMaterials = {}
        for(const [kind, power] of Object.entries(POWER_UPS))
            // plain (not additive) so the ring shows its real colour over any grass or sky
            this.ringMaterials[kind] = new THREE.MeshBasicMaterial({ color: power.colour })
        this.powerMeshes = new Map() // id -> group
    }

    // ---------------------------------------------------------------- power-up models
    // Built from simple shapes, centred on the origin, about 0.8 m across. Colours without a
    // `colour` take the power-up's own colour; the shades give the flat-lit parts some definition.

    /** Swift boots: a yellow boot with a dark sole and white wings at the ankle. */
    bootParts()
    {
        const s = 1.35 // a little larger than the others: a boot is small and boxy from behind
        const at = (geometry, x, y, z) => geometry.translate(x, y - 0.3, z).scale(s, s, s)
        const wing = (side, y, z, length, rise) => at(new THREE.BoxGeometry(0.02, 0.1, length).rotateX(-rise), side * 0.135, y, z)
        return [
            { geometry: at(new THREE.BoxGeometry(0.22, 0.4, 0.24), 0, 0.3, -0.08) }, // shaft
            { geometry: at(new THREE.BoxGeometry(0.23, 0.16, 0.42), 0, 0.12, 0.05), colour: '#f0c230' }, // foot
            { geometry: at(new THREE.CylinderGeometry(0.08, 0.08, 0.23, 12).rotateZ(Math.PI / 2), 0, 0.12, 0.26), colour: '#f0c230' }, // rounded toe, across the foot
            { geometry: at(new THREE.BoxGeometry(0.25, 0.045, 0.56), 0, 0.02, 0.07), colour: '#4a3b2a' }, // sole
            { geometry: at(new THREE.BoxGeometry(0.25, 0.07, 0.27), 0, 0.5, -0.08), colour: '#e0a800' }, // cuff
            // wings at the ankle, for speed
            { geometry: wing(-1, 0.42, -0.24, 0.38, 0.55), colour: '#ffffff' },
            { geometry: wing(1, 0.42, -0.24, 0.38, 0.55), colour: '#ffffff' },
            { geometry: wing(-1, 0.33, -0.22, 0.3, 0.3), colour: '#e6ecf4' },
            { geometry: wing(1, 0.33, -0.22, 0.3, 0.3), colour: '#e6ecf4' },
        ]
    }

    /** Feather: a white quill with a brown nib, leaning over. */
    featherParts()
    {
        const tilt = (geometry) => geometry.rotateZ(-0.45)
        return [
            { geometry: tilt(new THREE.CylinderGeometry(0.018, 0.022, 0.95, 6).translate(0, 0.02, 0)), colour: '#d8d2c4' }, // shaft
            { geometry: tilt(new THREE.SphereGeometry(1, 10, 8).scale(0.15, 0.4, 0.025).translate(0, 0.1, 0)) }, // vane
            { geometry: tilt(new THREE.SphereGeometry(1, 8, 6).scale(0.1, 0.18, 0.026).translate(0.035, -0.18, 0)), colour: '#e4defb' }, // lower barbs
            { geometry: tilt(new THREE.ConeGeometry(0.024, 0.14, 6).rotateX(Math.PI).translate(0, -0.52, 0)), colour: '#8a6a4a' }, // nib
        ]
    }

    /** Spring: a green coil between two grey end caps. */
    springParts()
    {
        const turns = 4.5
        const radius = 0.2
        const height = 0.62
        const points = []
        for(let i = 0; i <= 120; i++)
        {
            const t = i / 120
            const a = t * turns * Math.PI * 2
            points.push(new THREE.Vector3(Math.cos(a) * radius, (t - 0.5) * height, Math.sin(a) * radius))
        }
        const coil = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 160, 0.035, 6, false)
        const cap = (y) => new THREE.CylinderGeometry(0.25, 0.25, 0.05, 16).translate(0, y, 0)
        return [
            { geometry: coil },
            { geometry: cap(-height / 2 - 0.04), colour: '#9aa3ab' },
            { geometry: cap(height / 2 + 0.04), colour: '#b8c0c7' },
        ]
    }

    /** Calm leaf: a flat leaf with a lighter centre vein and a short stem. */
    leafParts()
    {
        const shape = new THREE.Shape()
        shape.moveTo(0, -0.38)
        shape.quadraticCurveTo(0.3, -0.12, 0, 0.42) // right edge up to the tip
        shape.quadraticCurveTo(-0.3, -0.12, 0, -0.38) // left edge back down
        const blade = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.015)
        const lean = (geometry) => geometry.rotateZ(0.35).rotateX(-0.25)
        return [
            { geometry: lean(blade) },
            { geometry: lean(new THREE.BoxGeometry(0.025, 0.72, 0.04).translate(0, 0.02, 0)), colour: '#8fe3d6' }, // vein
            { geometry: lean(new THREE.CylinderGeometry(0.018, 0.022, 0.2, 6).translate(0, -0.46, 0)), colour: '#2e7d55' }, // stem
        ]
    }

    update()
    {
        const collectibles = this.state.collectibles
        const t = this.state.time.elapsed

        // Echoes
        let n = 0
        for(const echo of collectibles.echoes.values())
        {
            if(n >= Collectibles.MAX_ECHOES)
                break
            const phase = echo.x * 0.37 + echo.z * 0.21
            this.position.set(echo.x, echo.y + Math.sin(t * 2 + phase) * 0.12, echo.z)
            this.quaternion.setFromEuler(this.euler.set(t * 0.7 + phase, t * 1.3 + phase, 0))
            this.scale.setScalar(echo.high ? 1.25 : echo.moon ? 1.15 : 1)
            this.matrix.compose(this.position, this.quaternion, this.scale)
            this.echoCore.setMatrixAt(n, this.matrix)
            this.echoGlow.setMatrixAt(n, this.matrix)
            const colour = echo.moon ? Collectibles.MOON_COLOUR : echo.high ? Collectibles.SKY_COLOUR : Collectibles.ECHO_COLOUR
            this.echoCore.setColorAt(n, colour)
            this.echoGlow.setColorAt(n, colour)
            n++
        }
        for(const mesh of [this.echoCore, this.echoGlow])
        {
            mesh.count = n
            mesh.instanceMatrix.needsUpdate = true
            mesh.instanceColor.needsUpdate = true
        }

        // Power-ups
        for(const [id, group] of this.powerMeshes)
            if(!collectibles.powers.has(id))
            {
                this.group.remove(group)
                this.powerMeshes.delete(id)
            }
        for(const power of collectibles.powers.values())
        {
            let group = this.powerMeshes.get(power.id)
            if(!group)
            {
                group = new THREE.Group()
                const spin = new THREE.Group()
                for(const part of this.powerLook[power.kind])
                    spin.add(new THREE.Mesh(part.geometry, part.material))
                group.add(spin)
                const ring = new THREE.Mesh(this.ring, this.ringMaterials[power.kind])
                ring.position.y = -0.7
                group.add(ring)
                this.group.add(group)
                this.powerMeshes.set(power.id, group)
            }
            group.position.set(power.x, power.y + Math.sin(t * 1.6) * 0.15, power.z)
            group.children[0].rotation.y = t * 1.5
            group.children[1].scale.setScalar(1 + Math.sin(t * 3) * 0.08)
        }
    }
}
