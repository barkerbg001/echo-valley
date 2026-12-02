import * as THREE from 'three'
import { mergeBufferGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { KINDS } from '@/State/cornersLogic.js'
import { PIECES } from '@/State/buildLogic.js'
import { glowSprite, glowTexture } from './glow.js'

/**
 * Draws the camp corners' things: those lying about to be found, those set down, and the one the
 * player carries (held up over their head, so it is plain to see). A ring on the ground shows what
 * Q would pick up, or where the carried thing would land. Each friend's corner has their pennant.
 */
export default class Corners
{
    static MAX = 240 // of each kind, lying about and set down
    static SIZE = 1.6 // things are drawn a little larger than life, so they show over the grass
    static LIFT = 0.75 // seconds a thing takes to come up from the ground with the pick-up bend (0.67 s at half speed)
    static PENNANTS = ['#ff8fb1', '#ffd84d', '#7bd389', '#7fc8ff', '#c9a0ff', '#ff9e5e']

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.corners = this.state.corners
        this.elevation = this.corners.elevation

        this.group = new THREE.Group()
        this.view.scene.add(this.group)
        this.lit = []
        this.parts = this.makeParts()
        this.setThings()
        this.setGlints()
        this.setCarried()
        this.setRing()
        this.pennants = new Map()
        this.matrix = new THREE.Matrix4()
        this.quaternion = new THREE.Quaternion()
        this.euler = new THREE.Euler()
        this.scale = new THREE.Vector3(Corners.SIZE, Corners.SIZE, Corners.SIZE)
        this.position = new THREE.Vector3()
        this.signature = ''
        this.flash = null
        this.flyer = new THREE.Group() // a thrown thing in the air
        this.flyer.visible = false
        this.group.add(this.flyer)
        this.poof = glowSprite('#f6ead0', 2.4) // a soft puff where it lands
        this.poof.material.opacity = 0
        this.group.add(this.poof)
        this.poofAt = -99

        this.corners.events.on('made', (corner) => this.sparkle(corner))
        this.corners.events.on('claim', (letter, corner) => this.sparkle(corner))
        this.lift = null // { x, z, at }: a thing just picked up, on its way from the ground to over the head
        this.corners.events.on('pick', (thing, inHands) => { if(inHands) this.lift = { x: thing.x, z: thing.z, at: this.state.time.elapsed } })
        const puff = (thing, colour, y) =>
        {
            this.poof.material.color.set(colour)
            this.poof.position.set(thing.x, y + 0.4, thing.z)
            this.poofAt = this.state.time.elapsed
        }
        this.corners.events.on('land', (thing) => puff(thing, '#f6ead0', this.ground(thing.x, thing.z)))
        this.corners.events.on('splash', (thing) => puff(thing, '#d8f0ff', 0))
    }

    material(colour)
    {
        const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
        this.lit.push({ material, colour: new THREE.Color(colour) })
        return material
    }

    /** Each kind of thing as a few parts: a geometry (sitting on the ground) and a colour. */
    makeParts()
    {
        const bunch = (make) => mergeBufferGeometries([-1, 0, 1].map((i) => make().translate(i * 0.09, 0, Math.abs(i) * 0.06 - 0.03)))
        return {
            stone: [{ geometry: new THREE.DodecahedronGeometry(0.3, 0).scale(1, 0.62, 1).translate(0, 0.16, 0), colour: '#a19f96' }],
            log: [
                { geometry: new THREE.CylinderGeometry(0.17, 0.17, 1, 7).rotateZ(Math.PI / 2).translate(0, 0.17, 0), colour: '#7a5233' },
                { geometry: new THREE.CylinderGeometry(0.13, 0.13, 1.02, 7).rotateZ(Math.PI / 2).translate(0, 0.17, 0), colour: '#c89b62' },
            ],
            flower: [
                { geometry: bunch(() => new THREE.BoxGeometry(0.035, 0.38, 0.035).translate(0, 0.19, 0)), colour: '#4f8a3a' },
                { geometry: bunch(() => new THREE.OctahedronGeometry(0.1, 0).translate(0, 0.41, 0)), colour: '#ff8fb1', bright: true },
            ],
            mushroom: [
                { geometry: new THREE.CylinderGeometry(0.06, 0.08, 0.22, 7).translate(0, 0.11, 0), colour: '#efe4cc' },
                { geometry: new THREE.SphereGeometry(0.19, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.2, 0), colour: '#d9473a' },
            ],
            shell: [{ geometry: new THREE.CylinderGeometry(0.22, 0.22, 0.06, 9, 1, false, 0, Math.PI).translate(0, 0.04, 0), colour: '#f6cbb7' }],
        }
    }

    setThings()
    {
        this.meshes = {}
        for(const kind of KINDS)
        {
            this.meshes[kind] = this.parts[kind].map((part) =>
            {
                const material = part.bright ? new THREE.MeshBasicMaterial({ color: part.colour }) : this.material(part.colour)
                const mesh = new THREE.InstancedMesh(part.geometry, material, Corners.MAX)
                mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
                mesh.count = 0
                mesh.frustumCulled = false
                this.group.add(mesh)
                return mesh
            })
        }
    }

    /** A soft glint over each thing lying about to be found, so it shows over the grass. */
    setGlints()
    {
        this.glintPositions = new Float32Array(Corners.MAX * 3)
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(this.glintPositions, 3))
        geometry.setDrawRange(0, 0)
        this.glints = new THREE.Points(geometry, new THREE.PointsMaterial({
            map: glowTexture(), color: '#ffe48a', size: 2.4, sizeAttenuation: true,
            transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
        }))
        this.glints.frustumCulled = false
        this.group.add(this.glints)
    }

    setCarried()
    {
        this.carried = new THREE.Group()
        this.carriedKind = null
        this.group.add(this.carried)
    }

    setRing()
    {
        this.ring = new THREE.Mesh(
            new THREE.RingGeometry(0.6, 0.75, 24).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false })
        )
        this.ring.visible = false
        this.group.add(this.ring)
    }

    ground(x, z)
    {
        const h = this.state.chunks.getElevationForPosition(x, z)
        return typeof h === 'number' ? h : this.elevation(x, z)
    }

    /** Lay out every thing lying about or set down. */
    layOut()
    {
        const count = Object.fromEntries(KINDS.map((kind) => [kind, 0]))
        for(const thing of [...this.corners.loose, ...this.corners.placed])
        {
            const meshes = this.meshes[thing.kind]
            const i = count[thing.kind]
            if(!meshes || i >= Corners.MAX)
                continue
            count[thing.kind]++
            this.position.set(thing.x, this.ground(thing.x, thing.z), thing.z)
            this.quaternion.setFromEuler(this.euler.set(0, thing.turn ?? 0, 0))
            this.matrix.compose(this.position, this.quaternion, this.scale)
            for(const mesh of meshes)
                mesh.setMatrixAt(i, this.matrix)
        }
        let glints = 0
        for(const thing of this.corners.loose)
        {
            if(glints >= Corners.MAX)
                break
            this.glintPositions.set([thing.x, this.ground(thing.x, thing.z) + 1.1, thing.z], glints * 3)
            glints++
        }
        this.glints.geometry.attributes.position.needsUpdate = true
        this.glints.geometry.setDrawRange(0, glints)
        // trample the grass under each corner, and under each thing set down on its own
        const patches = this.view.grass.material.uniforms.uPatches.value
        const inCorners = new Set(this.corners.corners.flatMap((c) => c.things))
        const spots = [
            ...this.corners.corners.map((c) => [c.x, c.z, c.radius + 1.6]),
            ...this.corners.placed.filter((t) => !inCorners.has(t.id)).map((t) => [t.x, t.z, 1.1]),
            // and under each piece the player built, so low ones (a stool, stepping stones) show
            ...(this.state.builds?.built ?? []).map((p) => [p.x, p.z, (PIECES[p.piece]?.radius ?? 0.5) + 0.9]),
        ]
        // only so many patches: the ones nearest the player get them
        const [px, , pz] = this.state.player.position.current
        spots.sort((a, b) => Math.hypot(a[0] - px, a[1] - pz) - Math.hypot(b[0] - px, b[1] - pz))
        this.laidAt = { x: px, z: pz }
        for(const [i, patch] of patches.entries())
            patch.set(...(spots[i] ?? [0, 0, 0]))
        for(const kind of KINDS)
            for(const mesh of this.meshes[kind])
            {
                mesh.count = count[kind]
                mesh.instanceMatrix.needsUpdate = true
            }
    }

    /**
     * Where a carried thing sits in the player's hands now: between the two hands (or in the right
     * one alone, `oneHand`), a little below them so they hold it round its middle. Null before the
     * character's model has loaded.
     */
    hands(oneHand)
    {
        const model = this.view.player?.model
        if(!model)
            return null
        if(this.handsOf !== model)
        {
            this.handsOf = model
            this.arms = { left: model.getObjectByName('arm-left'), right: model.getObjectByName('arm-right') }
            this.handLeft = new THREE.Vector3()
            this.handRight = new THREE.Vector3()
        }
        const { left, right } = this.arms
        if(!left || !right)
            return null
        // the tip of each arm, in its own space (the Blocky Characters' arms are 1 long, hanging down)
        right.localToWorld(this.handRight.set(-0.2, -1, 0))
        if(oneHand)
            return this.handRight.setY(this.handRight.y - 0.15)
        left.localToWorld(this.handLeft.set(0.2, -1, 0))
        return this.handLeft.add(this.handRight).multiplyScalar(0.5).setY((this.handLeft.y + this.handRight.y) / 2 - 0.22)
    }

    /** A soft flash over a corner just made or claimed. */
    sparkle(corner)
    {
        if(!this.flash)
        {
            this.flash = glowSprite('#fff0b0', 5)
            this.group.add(this.flash)
        }
        this.flash.position.set(corner.x, this.ground(corner.x, corner.z) + 1, corner.z)
        this.flash.userData.at = this.state.time.elapsed
    }

    pennant(letter, index)
    {
        let pennant = this.pennants.get(letter)
        if(pennant)
            return pennant
        pennant = new THREE.Group()
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.6, 5).translate(0, 0.8, 0), this.material('#6b4a2f'))
        const shape = new THREE.Shape()
        shape.moveTo(0, 0)
        shape.lineTo(0.6, -0.17)
        shape.lineTo(0, -0.34)
        shape.closePath()
        const flag = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: Corners.PENNANTS[index % Corners.PENNANTS.length], side: THREE.DoubleSide }))
        flag.position.y = 1.58
        pennant.add(pole, flag)
        pennant.userData.flag = flag
        this.group.add(pennant)
        this.pennants.set(letter, pennant)
        return pennant
    }

    update()
    {
        const t = this.state.time.elapsed
        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(daylight)

        const corners = this.corners
        const builds = this.state.builds?.built ?? []
        const signature = `${corners.loose.length}:${corners.loose[0]?.id}:${corners.placed.length}:${corners.placed.at(-1)?.id}:${corners.carrying?.id}:${builds.length}:${builds.at(-1)?.id}`
        // walked a good way since: hand the grass patches to whatever is nearest now
        const [wx, , wz] = this.state.player.position.current
        const wandered = !this.laidAt || Math.hypot(wx - this.laidAt.x, wz - this.laidAt.z) > 25
        if(signature !== this.signature || wandered)
        {
            this.signature = signature
            this.layOut()
        }

        // the carried thing, held in the player's hands (in the right hand as they swing to throw)
        const [px, py, pz] = this.state.player.position.current
        const kind = corners.carrying?.kind ?? null
        if(kind !== this.carriedKind)
        {
            this.carried.clear()
            for(const part of kind ? this.parts[kind] : [])
                this.carried.add(new THREE.Mesh(part.geometry, part.bright ? new THREE.MeshBasicMaterial({ color: part.colour }) : this.material(part.colour)))
            this.carriedKind = kind
        }
        this.carried.visible = !!kind && !this.state.player.swimming
        if(kind)
        {
            const hands = this.hands(corners.winding > 0)
            this.carried.position.copy(hands ?? this.position.set(px, py + 1.1, pz))
            this.carried.rotation.y = this.state.player.rotation
            // just picked up: it waits on the ground while the character bends, then comes up
            // into their hands
            const since = this.lift ? t - this.lift.at : Infinity
            if(since < Corners.LIFT)
            {
                const ground = this.ground(this.lift.x, this.lift.z)
                const k = Math.max(0, (since - Corners.LIFT * 0.4) / (Corners.LIFT * 0.6)) // rises as the bend comes back up
                const ease = k * k * (3 - 2 * k)
                const to = this.carried.position
                to.set(this.lift.x + (to.x - this.lift.x) * ease, ground + (to.y - ground) * ease, this.lift.z + (to.z - this.lift.z) * ease)
            }
            else
                this.lift = null
        }

        this.glints.material.opacity = 0.75 + Math.sin(t * 2.5) * 0.2

        // a thrown thing, tumbling through the air
        const flight = corners.flying
        if(flight && flight.kind !== this.flyerKind)
        {
            this.flyer.clear()
            for(const part of this.parts[flight.kind])
                this.flyer.add(new THREE.Mesh(part.geometry, part.bright ? new THREE.MeshBasicMaterial({ color: part.colour }) : this.material(part.colour)))
            this.flyer.scale.setScalar(Corners.SIZE)
            this.flyerKind = flight.kind
        }
        this.flyer.visible = !!flight
        if(flight)
        {
            this.flyer.position.set(flight.x, flight.y, flight.z)
            this.flyer.rotation.set(flight.spin, Math.atan2(flight.vx, flight.vz), 0)
        }
        const poofAge = t - this.poofAt
        this.poof.material.opacity = poofAge < 0.8 ? (1 - poofAge / 0.8) * 0.7 : 0
        this.poof.scale.setScalar(2.4 * (1 + Math.min(1, poofAge / 0.8)))

        // the ring: where the carried thing lands, or what Q would pick up
        const spot = kind ? corners.dropAt : corners.nearest
        this.ring.visible = !!spot
        if(spot)
        {
            this.ring.position.set(spot.x, this.ground(spot.x, spot.z) + 0.05, spot.z)
            this.ring.material.color.set(kind ? '#ffffff' : '#ffe08a')
            this.ring.material.opacity = 0.35 + Math.sin(t * 4) * 0.12
        }

        // each friend's pennant at their corner, while it stands
        const seen = new Set()
        for(const [index, letter] of Object.keys(corners.claimed).entries())
        {
            const corner = corners.cornerOf(letter)
            if(!corner)
                continue
            seen.add(letter)
            const pennant = this.pennant(letter, index)
            const a = index * 1.9
            const x = corner.x + Math.sin(a) * (corner.radius + 0.7)
            const z = corner.z + Math.cos(a) * (corner.radius + 0.7)
            pennant.position.set(x, this.ground(x, z), z)
            pennant.userData.flag.rotation.y = Math.sin(t * 2 + index) * 0.35
            pennant.visible = true
        }
        for(const [letter, pennant] of this.pennants)
            if(!seen.has(letter))
                pennant.visible = false

        if(this.flash)
        {
            const age = t - (this.flash.userData.at ?? -99)
            this.flash.material.opacity = age < 1.5 ? Math.sin((age / 1.5) * Math.PI) * 0.8 : 0
        }
    }
}
