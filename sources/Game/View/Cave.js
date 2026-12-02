import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { glowSprite } from './glow.js'

/**
 * Draws Grut's cave: a lumpy dome of rock with a doorway (boulders round the mouth and one across
 * the top), and inside a cosy den: a fur bed, a rug, a log stool and glowing mushrooms along the
 * walls that light it softly, brighter at night.
 */
export default class Cave
{
    static ROCK = '#7d7b72'
    static INSIDE = '#5a544b'
    static MOSS = '#5f8f3e'

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.cave = this.state.cave
        this.lit = []
        this.glows = []

        this.group = new THREE.Group()
        this.group.position.set(this.cave.x, this.cave.y, this.cave.z)
        this.view.scene.add(this.group)

        // no grass on the den's floor
        this.view.grass.material.uniforms.uClearingB.value.set(this.cave.x, this.cave.z, this.cave.radius + 0.6)

        this.setDome()
        this.setMouth()
        this.setDen()
    }

    material(colour, options = {})
    {
        const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true, ...options })
        this.lit.push({ material, colour: new THREE.Color(colour) })
        return material
    }

    /** A dome shell `radius` across and `height` tall, lumpy, with the doorway cut out of it. */
    shell(radius, height, side, colour, lump)
    {
        const { facing, door, doorHeight } = this.cave
        const geometry = new THREE.SphereGeometry(radius, 72, 14, 0, Math.PI * 2, 0, Math.PI / 2)
        // lumpy rock: push each point in or out a little, the same at the seam
        const position = geometry.attributes.position
        const point = new THREE.Vector3()
        for(let i = 0; i < position.count; i++)
        {
            point.fromBufferAttribute(position, i)
            const a = Math.atan2(point.x, point.z)
            const bump = 1 + lump * (Math.sin(a * 5 + point.y * 0.9) * 0.6 + Math.sin(a * 11 + point.y * 2.3) * 0.4)
            point.x *= bump
            point.z *= bump
            point.y = (point.y / radius) * height
            position.setXYZ(i, point.x, point.y, point.z)
        }
        // the doorway: drop every triangle in the mouth below the lintel
        const index = geometry.index.array
        const kept = []
        const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
        for(let t = 0; t < index.length; t += 3)
        {
            for(let k = 0; k < 3; k++)
                v[k].fromBufferAttribute(position, index[t + k])
            const cx = (v[0].x + v[1].x + v[2].x) / 3
            const cy = (v[0].y + v[1].y + v[2].y) / 3
            const cz = (v[0].z + v[1].z + v[2].z) / 3
            // sideways distance from the line through the middle of the mouth
            const across = Math.abs(cx * Math.cos(facing) - cz * Math.sin(facing))
            const ahead = cx * Math.sin(facing) + cz * Math.cos(facing)
            if(ahead > 0 && across < door + 0.25 && cy < doorHeight + 0.3)
                continue
            kept.push(index[t], index[t + 1], index[t + 2])
        }
        geometry.setIndex(kept)
        geometry.computeVertexNormals()
        const mesh = new THREE.Mesh(geometry, this.material(colour, { side }))
        mesh.position.y = -0.4 // sunk a little, so no gap shows on uneven ground
        return mesh
    }

    setDome()
    {
        const { radius, height } = this.cave
        this.group.add(this.shell(radius + 1.2, height + 1.2, THREE.FrontSide, Cave.ROCK, 0.06))
        const inner = this.shell(radius + 0.05, height, THREE.BackSide, Cave.INSIDE, 0.04)
        // a warm glow of its own, so the den is never black inside
        inner.material.emissive = new THREE.Color('#3b2e24')
        this.group.add(inner)
        // moss on the crown: a thin cap that follows the dome's own curve, just outside its lumps
        const outer = radius + 1.2
        const capRadius = outer * 1.07
        const moss = new THREE.Mesh(new THREE.SphereGeometry(capRadius, 28, 5, 0, Math.PI * 2, 0, 0.6), this.material(Cave.MOSS))
        moss.scale.y = (height + 1.27) / capRadius
        moss.position.y = -0.4 // sunk with the shell
        this.group.add(moss)
    }

    setMouth()
    {
        const { facing, door, doorHeight, radius } = this.cave
        const rock = this.material(Cave.ROCK)
        const along = (ahead, across) => [
            Math.sin(facing) * ahead + Math.cos(facing) * across,
            Math.cos(facing) * ahead - Math.sin(facing) * across,
        ]
        const boulder = (size, ahead, across, y, sx = 1, sy = 1, sz = 1, turn = 0) =>
        {
            const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), rock)
            const [x, z] = along(ahead, across)
            mesh.position.set(x, y, z)
            mesh.scale.set(sx, sy, sz)
            mesh.rotation.set(turn, facing + turn * 2, turn * 0.5)
            this.group.add(mesh)
        }
        // either side of the mouth, and the lintel across the top
        for(const side of [-1, 1])
        {
            boulder(1.1, radius + 0.5, side * (door + 0.85), 0.5, 1, 1.3, 1, side * 0.4)
            boulder(0.9, radius + 0.3, side * (door + 0.7), 1.9, 1, 1.1, 1, side * 0.9)
        }
        boulder(1.1, radius + 0.5, 0, doorHeight + 0.7, (door + 1.1) / 1.1, 0.8, 1, 0.15)
        // a few loose rocks outside
        for(const [ahead, across, size] of [[radius + 2.2, -door - 2.4, 0.5], [radius + 2.8, door + 2.2, 0.35], [radius + 1.6, door + 3.4, 0.6]])
            boulder(size, ahead, across, size * 0.4, 1, 0.8, 1, ahead)
    }

    setDen()
    {
        const { facing } = this.cave
        const along = (ahead, across) => [
            Math.sin(facing) * ahead + Math.cos(facing) * across,
            Math.cos(facing) * ahead - Math.sin(facing) * across,
        ]
        // a rug in the middle and a bed of furs at the back
        const rug = new THREE.Mesh(new THREE.CircleGeometry(1.7, 10).rotateX(-Math.PI / 2), this.material('#8c4f33'))
        rug.position.y = 0.06
        const bed = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 1.5), this.material('#b08a62'))
        const [bx, bz] = along(-3.9, 1.5)
        bed.position.set(bx, 0.18, bz)
        bed.rotation.y = facing + 0.3
        const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.25, 0.6), this.material('#e8dcc4'))
        const [px, pz] = along(-4.2, 2.2)
        pillow.position.set(px, 0.45, pz)
        pillow.rotation.y = facing + 0.3
        const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 0.55, 7), this.material('#6b4a2f'))
        const [sx, sz] = along(-1.2, -2.6)
        stool.position.set(sx, 0.27, sz)
        this.group.add(rug, bed, pillow, stool)

        // glowing mushrooms round the walls
        const stem = new THREE.CylinderGeometry(0.06, 0.08, 0.35, 5)
        const cap = new THREE.SphereGeometry(0.2, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2)
        const glowColour = new THREE.Color('#9be7c9')
        for(let i = 0; i < 6; i++)
        {
            const t = facing + Math.PI * 0.35 + (i / 5) * Math.PI * 1.3
            const r = this.cave.radius - 0.8
            for(let k = 0; k < 3; k++)
            {
                const x = Math.sin(t + k * 0.09) * (r - k * 0.25)
                const z = Math.cos(t + k * 0.09) * (r - k * 0.25)
                const size = 0.8 + k * 0.25
                const s = new THREE.Mesh(stem, this.material('#e9e2d0'))
                s.position.set(x, 0.17 * size, z)
                s.scale.setScalar(size)
                const c = new THREE.Mesh(cap, new THREE.MeshBasicMaterial({ color: glowColour }))
                c.position.set(x, 0.35 * size, z)
                c.scale.setScalar(size)
                this.group.add(s, c)
            }
            const glow = glowSprite(glowColour, 2.4)
            glow.position.set(Math.sin(t) * (r - 0.2), 0.5, Math.cos(t) * (r - 0.2))
            this.group.add(glow)
            this.glows.push(glow)
        }
    }

    update()
    {
        const t = this.state.time.elapsed
        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const weatherLight = this.view.terrains?.material?.uniforms?.uWeatherLight?.value ?? 1
        // the cave is dimmer than outside, but never black: the mushrooms light it
        const light = daylight * weatherLight
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(light)
        const dark = 1 - Math.min(1, Math.max(0, sunHeight * 3 + 0.3))
        for(const [i, glow] of this.glows.entries())
            glow.material.opacity = (0.35 + dark * 0.35) * (1 + Math.sin(t * 1.3 + i * 1.7) * 0.12)
    }
}
