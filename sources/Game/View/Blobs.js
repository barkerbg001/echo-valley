import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { WATER } from '@/State/waterLogic.js'

/**
 * Draws the elemental blobs (State/Blobs.js): chunky low-poly jelly, see-through, with a glowing
 * core inside, two little eyes, and a touch of their element: a water blob has a droplet tip and
 * bubbles rising inside, an ember blob flickering flames on top, a breeze blob two rings of wind
 * swirling round it, and a moss blob a sprout with a flower. They wobble as they sit, stretch as
 * they hop and squash as they land, and the glowing ones shine on after dark.
 */
export default class Blobs
{
    static MAX = 40 // blobs drawn at once
    static RADIUS = 0.42
    static SIZE = 1.35 // next to the valley's people and its grass

    static LOOK = {
        water: { shell: '#5aaee6', core: '#e4f7ff', opacity: 0.72, glow: 0.18 },
        moss: { shell: '#6aa84a', core: '#d9f07a', opacity: 0.86, glow: 0 },
        breeze: { shell: '#b9ecd9', core: '#ffffff', opacity: 0.55, glow: 0.12 },
        ember: { shell: '#ec7034', core: '#ffe07a', opacity: 0.8, glow: 0.45 },
    }

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.group = new THREE.Group()
        this.view.scene.add(this.group)
        this.time = { value: 0 }
        this.pool = []
        this.lit = []
        this.makeShared()
    }

    /** Geometry and materials every blob of a kind shares. */
    makeShared()
    {
        // a soft dome: an icosahedron, its underside flattened to sit on the ground
        const shell = new THREE.IcosahedronGeometry(Blobs.RADIUS, 1)
        const p = shell.attributes.position
        for(let i = 0; i < p.count; i++)
        {
            let y = p.getY(i)
            if(y < -0.12)
                y = -0.12 + (y + 0.12) * 0.35
            p.setY(i, y * 0.9)
        }
        shell.computeBoundingBox()
        shell.translate(0, -shell.boundingBox.min.y, 0)
        shell.computeVertexNormals()
        this.shellGeometry = shell
        this.height = shell.boundingBox.max.y - shell.boundingBox.min.y

        const time = this.time
        const wobble = (material) =>
        {
            // a jelly wobble, each blob in its own time (its place sets the phase)
            material.onBeforeCompile = (shader) =>
            {
                shader.uniforms.uTime = time
                shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
                    vec3 transformed = vec3(position);
                    float phase = uTime * 3.0 + modelMatrix[3].x * 1.7 + modelMatrix[3].z * 1.3;
                    float rise = clamp(position.y / 0.6, 0.0, 1.0);
                    transformed.x += sin(phase + position.y * 9.0) * 0.022 * rise;
                    transformed.z += cos(phase * 1.2 + position.y * 8.0) * 0.018 * rise;
                    transformed.y += sin(phase * 0.8 + position.x * 7.0) * 0.012 * rise;`)
            }
            return material
        }

        this.materials = {}
        for(const [kind, look] of Object.entries(Blobs.LOOK))
        {
            const shellMaterial = wobble(new THREE.MeshLambertMaterial({
                color: look.shell, transparent: true, opacity: look.opacity, flatShading: true, depthWrite: false,
                emissive: look.shell, emissiveIntensity: look.glow,
            }))
            this.lit.push({ material: shellMaterial, colour: new THREE.Color(look.shell) })
            this.materials[kind] = {
                shell: shellMaterial,
                core: new THREE.MeshBasicMaterial({ color: look.core, transparent: true, opacity: 0.9 }),
            }
        }
        this.coreGeometry = new THREE.IcosahedronGeometry(0.15, 0)
        this.eyeGeometry = new THREE.BoxGeometry(0.055, 0.1, 0.03)
        this.glintGeometry = new THREE.BoxGeometry(0.022, 0.03, 0.01)
        this.eyeMaterial = new THREE.MeshBasicMaterial({ color: '#1d1a1c' })
        this.glintMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff' })
        this.shadowGeometry = new THREE.CircleGeometry(0.4, 12).rotateX(-Math.PI / 2)
        this.shadowMaterial = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.22, depthWrite: false })

        // the elements' touches
        this.extra = {
            drop: new THREE.ConeGeometry(0.13, 0.26, 6),
            bubble: new THREE.IcosahedronGeometry(0.04, 0),
            flame: new THREE.ConeGeometry(0.085, 0.3, 5),
            ring: new THREE.TorusGeometry(0.52, 0.022, 4, 24),
            leaf: new THREE.BoxGeometry(0.17, 0.02, 0.08),
            stem: new THREE.BoxGeometry(0.025, 0.12, 0.025),
            flower: new THREE.IcosahedronGeometry(0.045, 0),
        }
        this.extraMaterials = {
            bubble: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 }),
            flameOuter: new THREE.MeshBasicMaterial({ color: '#ff8a2b' }),
            flameInner: new THREE.MeshBasicMaterial({ color: '#ffd45a' }),
            ring: new THREE.MeshBasicMaterial({ color: '#f2fff9', transparent: true, opacity: 0.6, depthWrite: false }),
            leaf: new THREE.MeshLambertMaterial({ color: '#4c8a32', flatShading: true }),
            flower: new THREE.MeshBasicMaterial({ color: '#ffc6dc' }),
        }
        this.lit.push({ material: this.extraMaterials.leaf, colour: new THREE.Color('#4c8a32') })
    }

    /** One blob of a kind: its shell, core, eyes, shadow and its element's touch. */
    make(kind)
    {
        const m = this.materials[kind]
        const h = this.height
        const root = new THREE.Group()
        const body = new THREE.Group() // squashes and stretches
        root.add(body)

        const shell = new THREE.Mesh(this.shellGeometry, m.shell)
        shell.renderOrder = 2 // after the core, so the core shows through
        body.add(shell)
        const core = new THREE.Mesh(this.coreGeometry, m.core)
        core.position.y = h * 0.45
        body.add(core)
        for(const side of [-1, 1])
        {
            const eye = new THREE.Mesh(this.eyeGeometry, this.eyeMaterial)
            eye.position.set(side * 0.11, h * 0.58, Blobs.RADIUS * 0.86)
            eye.rotation.y = side * 0.25
            eye.renderOrder = 3
            body.add(eye)
            const glint = new THREE.Mesh(this.glintGeometry, this.glintMaterial)
            glint.position.set(side * 0.11 + 0.012, h * 0.58 + 0.025, Blobs.RADIUS * 0.86 + 0.018)
            glint.renderOrder = 3
            body.add(glint)
        }
        const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial)
        shadow.renderOrder = 1
        root.add(shadow)

        const parts = { body, core, shadow }
        const x = this.extra
        const xm = this.extraMaterials
        if(kind === 'water')
        {
            const drop = new THREE.Mesh(x.drop, m.shell)
            drop.position.y = h + 0.07
            drop.renderOrder = 2
            body.add(drop)
            parts.bubbles = [0, 1, 2].map((i) =>
            {
                const bubble = new THREE.Mesh(x.bubble, xm.bubble)
                bubble.position.set((i - 1) * 0.1, 0, (i % 2) * 0.08 - 0.04)
                body.add(bubble)
                return bubble
            })
        }
        else if(kind === 'ember')
        {
            parts.flames = [[-0.09, 0.8, xm.flameOuter], [0.09, 0.75, xm.flameOuter], [0, 1.1, xm.flameOuter], [0, 0.7, xm.flameInner]].map(([dx, size, material], i) =>
            {
                const flame = new THREE.Mesh(x.flame, material)
                flame.position.set(dx, h - 0.04 + size * 0.12, i === 1 ? -0.05 : 0.02)
                flame.scale.setScalar(size)
                body.add(flame)
                return flame
            })
        }
        else if(kind === 'breeze')
        {
            parts.rings = [0, 1].map((i) =>
            {
                const pivot = new THREE.Group()
                pivot.position.y = h * (0.42 + i * 0.22)
                const ring = new THREE.Mesh(x.ring, xm.ring)
                ring.rotation.x = Math.PI / 2 + (i ? 0.35 : -0.25)
                ring.scale.setScalar(i ? 0.85 : 1.05)
                ring.renderOrder = 4
                pivot.add(ring)
                root.add(pivot)
                return pivot
            })
        }
        else if(kind === 'moss')
        {
            const sprout = new THREE.Group()
            sprout.position.y = h - 0.02
            const stem = new THREE.Mesh(x.stem, xm.leaf)
            stem.position.y = 0.05
            sprout.add(stem)
            for(const side of [-1, 1])
            {
                const leaf = new THREE.Mesh(x.leaf, xm.leaf)
                leaf.position.set(side * 0.08, 0.11, 0)
                leaf.rotation.z = side * 0.45
                sprout.add(leaf)
            }
            const flower = new THREE.Mesh(x.flower, xm.flower)
            flower.position.set(0.03, 0.14, 0.04)
            sprout.add(flower)
            body.add(sprout)
            parts.sprout = sprout
        }
        root.userData = { kind, parts }
        return root
    }

    /** Where the ground is under a blob: the water's surface for a water blob out on the lake. */
    ground(kind, x, z)
    {
        const h = this.state.blobs.elevation(x, z)
        if(typeof h !== 'number')
            return null
        return kind === 'water' ? Math.max(h, WATER.level - 0.12) : Math.max(h, WATER.level - 0.3)
    }

    /** The blobs on show, for pressing the grass down round them. */
    spots()
    {
        return this.pool.filter((root) => root.visible).map((root) => ({ x: root.position.x, z: root.position.z, r: 1.2 * root.scale.x }))
    }

    update()
    {
        const groups = this.state.blobs?.groups
        if(!groups)
            return
        const t = this.state.time.elapsed
        this.time.value = t
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, this.state.sun.position.y * 2 + 0.4))
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(daylight)

        // nearest first, so the ones you can see are the ones drawn
        const [px, , pz] = this.state.player.position.current
        const all = []
        for(const group of groups.values())
            for(const b of group.blobs)
                all.push({ kind: group.kind, b, d: Math.hypot(b.x - px, b.z - pz) })
        all.sort((a, b) => a.d - b.d)

        let n = 0
        for(const { kind, b } of all)
        {
            if(n >= Blobs.MAX)
                break
            const floor = this.ground(kind, b.x, b.z)
            if(floor === null)
                continue
            let root = this.pool[n]
            if(!root || root.userData.kind !== kind)
            {
                if(root)
                    this.group.remove(root)
                root = this.make(kind)
                this.pool[n] = root
                this.group.add(root)
            }
            n++
            root.visible = true
            root.position.set(b.x, floor + b.y, b.z)
            root.rotation.y = b.heading
            root.scale.setScalar(b.scale * Blobs.SIZE)

            // squash on landing, stretch in the air, a slow breath sitting still
            const { body, core, shadow } = root.userData.parts
            const stretch = b.y > 0 ? Math.min(0.25, Math.abs(b.vy) * 0.05) : 0
            const breath = Math.sin(t * 2.2 + b.seed) * 0.03
            const squash = b.squash * b.squash
            body.scale.set(1 + squash * 0.3 - stretch * 0.4 - breath * 0.5, 1 - squash * 0.38 + stretch + breath, 1 + squash * 0.3 - stretch * 0.4 - breath * 0.5)
            core.rotation.y = t * 0.8 + b.seed
            core.position.y = this.height * (0.45 + Math.sin(t * 1.7 + b.seed) * 0.04)
            shadow.position.y = -b.y + 0.04
            shadow.scale.setScalar(Math.max(0.4, 1 - b.y * 0.35))

            const parts = root.userData.parts
            if(parts.bubbles)
                parts.bubbles.forEach((bubble, i) =>
                {
                    const k = (t * 0.35 + i / 3 + b.seed) % 1
                    bubble.position.y = 0.06 + k * this.height * 0.8
                    bubble.scale.setScalar(0.6 + k * 0.8)
                })
            if(parts.flames)
                parts.flames.forEach((flame, i) =>
                {
                    const size = [0.8, 0.75, 1.1, 0.7][i]
                    flame.scale.set(size, size * (1 + Math.sin(t * 11 + i * 2.1 + b.seed) * 0.18 + Math.sin(t * 17 + i) * 0.08), size)
                    flame.rotation.z = Math.sin(t * 7 + i * 1.3) * 0.12
                })
            if(parts.rings)
                parts.rings.forEach((pivot, i) => { pivot.rotation.y = t * (i ? -2.6 : 2) + b.seed })
            if(parts.sprout)
                parts.sprout.rotation.z = Math.sin(t * 2.4 + b.seed) * 0.12 + (b.y > 0 ? -b.vy * 0.04 : 0)
        }
        for(let i = n; i < this.pool.length; i++)
            this.pool[i].visible = false
    }
}
