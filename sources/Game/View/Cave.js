import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { DIRS, cellMiddle } from '@/State/caveLogic.js'
import { glowSprite } from './glow.js'

/**
 * Draws Grut's cave (State/Cave.js, caveLogic.js) from the kit made in Blender
 * (art/cave/build_cave.py → public/buildings/cave-kit.glb): a floor, a ceiling and rock walls for
 * every cell, pillars where walls meet, timbers round the mouth, and the props of each room. The
 * pieces are merged into one mesh a material, in the cave's own frame. The terrain is cut away over
 * the trench (the terrain shader's uCaveCut), so the way in is open to the sky.
 *
 * Inside, the light is the torches', the mushrooms' and the crystals', worked out once for every
 * corner of rock (vertex colours), with soft glows at each light that flicker.
 */
export default class Cave
{
    static GLOWING = new Set(['cap', 'crystal', 'crystal2', 'flame', 'flame2'])
    static WALL = 4.4 // the kit's wall height
    static LIGHTS = { torch: { lift: 2.4, reach: 7, strength: 1.25 }, mushrooms: { lift: 0.8, reach: 5, strength: 0.75 }, shroom: { lift: 1.4, reach: 5, strength: 0.7 }, crystals: { lift: 0.9, reach: 5.5, strength: 0.8 } }

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.cave = this.state.cave
        this.materials = []
        this.glows = []

        // the cave's frame: x across, z out of the mountain, y as in the valley
        this.group = new THREE.Group()
        this.group.position.set(this.cave.x, 0, this.cave.z)
        this.group.rotation.y = this.cave.facing
        this.view.scene.add(this.group)

        // the hillside cut away over the trench, and no grass in it
        const { cell, trench } = this.cave
        const uniforms = this.view.terrains.material.uniforms
        uniforms.uCaveCut?.value.set(this.cave.x, this.cave.z, cell / 2, trench * cell)
        if(uniforms.uCaveAngle)
            uniforms.uCaveAngle.value = this.cave.facing
        const mid = this.toWorld(0, -trench * cell / 2)
        this.view.grass.material.uniforms.uClearingB.value.set(mid.x, mid.z, trench * cell / 2 + 2)

        this.setGlows()
        this.load()
    }

    toWorld(lx, lz)
    {
        const s = Math.sin(this.cave.facing)
        const c = Math.cos(this.cave.facing)
        return { x: this.cave.x + lx * c + lz * s, z: this.cave.z - lx * s + lz * c }
    }

    /** Every piece of the kit, where it goes: [piece, matrix]. */
    placements()
    {
        const cave = this.cave
        const half = cave.cell / 2
        const out = []
        const put = (piece, x, y, z, turn = 0, scaleY = 1, shear = null, scaleX = 1) =>
        {
            const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(scaleX, scaleY, 1))
            if(shear)
                matrix.multiply(new THREE.Matrix4().set(1, 0, 0, 0, shear[0], 1, shear[1], 0, 0, 0, 1, 0, 0, 0, 0, 1))
            out.push([piece, matrix])
        }
        // a wall from `bottom` to `top` along one side, stacked so the rock is never stretched far
        const wall = (x, z, turn, bottom, top, width = 1) =>
        {
            const span = top - bottom
            if(!(span > 0.05))
                return
            const count = Math.max(1, Math.round(span / Cave.WALL))
            const each = span / count
            for(let k = 0; k < count; k++)
                put('wall', x, bottom + k * each, z, turn, each / Cave.WALL, null, width)
        }
        const TURN = { N: 0, S: Math.PI, E: -Math.PI / 2, W: Math.PI / 2 }
        const pillars = new Map()
        for(const c of cave.cells)
        {
            const m = cellMiddle(c.i, c.j, cave.cell)
            const low = c.dir ? Math.min(c.from, c.to) : c.floor
            const trench = c.kind === 'trench'
            // the floor (sheared into a slope for a ramp) and the roof
            if(c.dir)
            {
                const slope = (c.to - c.from) / cave.cell
                const shear = { N: [0, -slope], S: [0, slope], E: [slope, 0], W: [-slope, 0] }[c.dir]
                put('floor', m.x, (c.from + c.to) / 2, m.z, 0, 1, shear)
            }
            else
                put('floor', m.x, c.floor, m.z)
            if(!trench)
                put('ceiling', m.x, c.ceiling, m.z)
            // the walls on the closed sides; in the trench, up to the hillside and down under it
            for(const [dir, d] of Object.entries(DIRS))
            {
                const x = m.x + d.di * half
                const z = m.z - d.dj * half
                if(c.links[dir] !== undefined)
                {
                    // over the mouth: the cliff above the opening, and timbers round it
                    if(trench && dir === 'N' && cave.cells[c.links.N].kind !== 'trench')
                    {
                        wall(x, z, 0, c.floor + cave.room, c.walls.N)
                        put('frame', x, c.floor, z, 0)
                    }
                    continue
                }
                if(trench)
                    for(const side of c.sides[dir]) // in three lengths, each up to the hillside there
                        wall(side.lx, side.lz, TURN[dir], c.floor - 3, side.top, 1 / 3 + 0.02)
                else
                    wall(x, z, TURN[dir], low - 0.3, c.ceiling + 0.3)
                // a pillar at each end of the wall
                for(const side of [-1, 1])
                {
                    const px = x + (d.dj ? side * half : 0)
                    const pz = z + (d.di ? side * half : 0)
                    const key = `${px.toFixed(1)},${pz.toFixed(1)},${c.level}`
                    const bottom = trench ? c.floor - 3 : low - 0.3
                    const top = trench ? c.sides[dir][side + 1].top : c.ceiling + 0.3
                    const was = pillars.get(key)
                    pillars.set(key, { x: px, z: pz, bottom: Math.min(bottom, was?.bottom ?? Infinity), top: Math.max(top, was?.top ?? -Infinity) })
                }
            }
        }
        for(const p of pillars.values())
        {
            const span = p.top - p.bottom
            const count = Math.max(1, Math.round(span / Cave.WALL))
            for(let k = 0; k < count; k++)
                put('pillar', p.x, p.bottom + k * span / count, p.z, 0, span / count / Cave.WALL)
        }
        for(const prop of cave.props)
            put(prop.what, prop.lx, prop.y, prop.lz, prop.turn)
        return out
    }

    /** The lights inside, in the cave's frame: [x, y, z, colour, reach, strength]. */
    lights()
    {
        return this.cave.props.filter((p) => Cave.LIGHTS[p.what]).map((p) =>
        {
            const light = Cave.LIGHTS[p.what]
            // a torch's flame stands out from its wall
            const out = p.what === 'torch' ? 0.35 : 0
            return { x: p.lx + Math.sin(p.turn) * out, y: p.y + light.lift, z: p.lz + Math.cos(p.turn) * out, colour: new THREE.Color(p.light), reach: light.reach, strength: light.strength, what: p.what }
        })
    }

    setGlows()
    {
        for(const light of this.lights())
        {
            const glow = glowSprite(light.colour, light.what === 'torch' ? 2.2 : 2.8)
            glow.position.set(light.x, light.y, light.z)
            this.group.add(glow)
            this.glows.push({ glow, torch: light.what === 'torch', base: light.what === 'torch' ? 0.8 : 0.45 })
        }
    }

    async load()
    {
        let gltf
        try { gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}buildings/cave-kit.glb`) }
        catch { return } // no kit: the cave still works, just isn't drawn
        gltf.scene.updateMatrixWorld(true)
        // each piece: its meshes' geometry (in the piece's frame) and material names
        const kit = {}
        for(const node of gltf.scene.children)
        {
            const name = node.name.replace(/^cave-/, '')
            kit[name] = []
            node.traverse((child) =>
            {
                if(child.isMesh)
                    kit[name].push({ geometry: child.geometry, matrix: child.matrixWorld.clone(), material: child.material })
            })
        }
        // every placement's geometry, bucketed by material, then merged
        const buckets = new Map()
        for(const [piece, matrix] of this.placements())
            for(const part of kit[piece] ?? [])
            {
                const geometry = part.geometry.clone().applyMatrix4(matrix.clone().multiply(part.matrix))
                for(const name of Object.keys(geometry.attributes))
                    if(!['position', 'normal', 'uv'].includes(name))
                        geometry.deleteAttribute(name)
                if(!buckets.has(part.material))
                    buckets.set(part.material, [])
                buckets.get(part.material).push(geometry)
            }
        const lights = this.lights()
        for(const [from, geometries] of buckets)
        {
            const geometry = mergeBufferGeometries(geometries.map((g) => (g.index ? g.toNonIndexed() : g)))
            if(!geometry)
                continue
            const glowing = Cave.GLOWING.has(from.name)
            if(!glowing)
                this.light(geometry, lights)
            if(from.map)
                from.map.encoding = THREE.LinearEncoding
            const material = new THREE.MeshBasicMaterial({
                map: from.map ?? null,
                color: from.map ? '#ffffff' : from.color.clone().convertLinearToSRGB(),
                vertexColors: !glowing,
                fog: false, // the valley's mist and rain stay outside
            })
            this.materials.push({ material, colour: material.color.clone(), glowing })
            const mesh = new THREE.Mesh(geometry, material)
            mesh.matrixAutoUpdate = false
            this.group.add(mesh)
        }
    }

    /** The light at every corner: a little from outside near the mouth, the rest from the lights inside. */
    light(geometry, lights)
    {
        const position = geometry.attributes.position
        const colours = new Float32Array(position.count * 3)
        const deep = this.cave.trench * this.cave.cell
        for(let v = 0; v < position.count; v++)
        {
            const x = position.getX(v)
            const y = position.getY(v)
            const z = position.getZ(v)
            // daylight in the trench, fading a few metres past the mouth
            const day = Math.min(1, Math.max(0, 1 - (-z - deep) / 7))
            let r = 0.2 + day * 0.75
            let g = 0.19 + day * 0.75
            let b = 0.22 + day * 0.75
            for(const l of lights)
            {
                const dx = x - l.x
                const dy = y - l.y
                const dz = z - l.z
                const d2 = dx * dx + dy * dy + dz * dz
                if(d2 > l.reach * l.reach)
                    continue
                const f = l.strength * (1 - Math.sqrt(d2) / l.reach) ** 2
                r += l.colour.r * f
                g += l.colour.g * f
                b += l.colour.b * f
            }
            colours[v * 3] = Math.min(1.25, r)
            colours[v * 3 + 1] = Math.min(1.25, g)
            colours[v * 3 + 2] = Math.min(1.25, b)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    }

    update()
    {
        const [px, , pz] = this.state.player.position.current
        const near = this.state.cave.at || Math.hypot(px - this.cave.middle.x, pz - this.cave.middle.z) < 90
        this.group.visible = !!near
        if(!near)
            return
        const t = this.state.time.elapsed
        // the trench follows the day outside; deep in the mountain it is always torchlight
        const sunHeight = this.state.sun.position.y
        const daylight = 0.45 + 0.55 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        for(const part of this.materials)
            if(!part.glowing)
                part.material.color.copy(part.colour).multiplyScalar(this.state.cave.at && this.state.cave.at.kind !== 'trench' ? 1 : daylight)
        for(const [i, g] of this.glows.entries())
            g.glow.material.opacity = g.base * (1 + Math.sin(t * (g.torch ? 9 : 1.3) + i * 1.7) * (g.torch ? 0.12 : 0.1))
    }
}
