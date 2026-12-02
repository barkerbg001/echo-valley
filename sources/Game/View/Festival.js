import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { audio } from '../../Audio/audio.js'
import { glowSprite } from './glow.js'
import { POLES, POLE_HEIGHT, LANTERNS_PER_STRING, lanternsFor, sagAt } from '@/State/festivalLogic.js'
import { FINALE, skyLantern } from '@/State/finaleLogic.js'

/**
 * Draws the night festival: strings of paper lanterns on poles round the fire (put up once everyone
 * is home, lit for the festival and every night after it), and echoes rising from the meadow that
 * burst into sparks round the camp while the festival is on. At its finale, each friend lets a paper
 * sky lantern go, and the lanterns drift up over the valley until they are out of sight.
 */
export default class Festival
{
    static SPARKS = 900
    static SPARKS_PER_BURST = 80
    static SPARK_LIFE = 2.4 // seconds
    static ROCKET_SPEED = 14 // metres per second
    static COLOURS = ['#9fe8ff', '#ffd76a', '#ff8fb1', '#c39bff', '#9dffb0', '#ffffff']
    static STRING_POINTS = 12

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.camp = this.state.camp
        this.festival = this.state.festival

        this.group = new THREE.Group()
        this.group.visible = false
        this.view.scene.add(this.group)
        this.sinceGround = Infinity

        this.setLanterns()
        this.setSparks()
        this.rockets = []
        this.nextRocket = 0
        this.forward = new THREE.Vector3()
        this.sky = [] // the sky lanterns, once let go
        this.festival.events.on('release', () => this.release())
    }

    /** Each friend at camp lets a lantern go from where they stand. */
    release()
    {
        const shade = new THREE.CylinderGeometry(0.26, 0.2, 0.55, 8, 1, true)
        const cap = new THREE.CylinderGeometry(0.08, 0.26, 0.12, 8).translate(0, 0.33, 0)
        const people = [...this.state.wanderers.people.values()].filter((person) => person.resident)
        const favours = this.state.favours
        const friends = favours.atCamp.filter((letter) => letter !== this.state.player.character).map((letter, index) =>
        {
            const person = people.find((p) => p.character === letter && p.settled)
            if(person)
                return person
            const seat = this.camp.seats[index % this.camp.seats.length] // not sat down yet: from their seat
            return { x: seat.x, z: seat.z }
        })
        for(const [i, person] of friends.entries())
        {
            const colour = new THREE.Color(Festival.COLOURS[i % Festival.COLOURS.length]).lerp(new THREE.Color('#ffcf8a'), 0.55)
            const lantern = new THREE.Group()
            const body = new THREE.Mesh(shade, new THREE.MeshBasicMaterial({ color: colour, side: THREE.DoubleSide, transparent: true }))
            const top = new THREE.Mesh(cap, new THREE.MeshBasicMaterial({ color: colour.clone().multiplyScalar(0.7), transparent: true }))
            const glow = glowSprite('#ffc878', 2.2, 0.6)
            lantern.add(body, top, glow)
            lantern.scale.setScalar(1.5)
            this.view.scene.add(lantern)
            const from = { x: person.x, y: this.ground(person.x, person.z), z: person.z }
            this.sky.push({ lantern, body, top, glow, from, index: i })
        }
    }

    updateSky()
    {
        if(!this.sky.length)
            return
        const after = this.state.time.elapsed - this.festival.releasedAt
        for(const item of this.sky)
        {
            const at = skyLantern(item.from, item.index, after)
            item.lantern.position.set(at.x, at.y, at.z)
            item.lantern.rotation.z = Math.sin(after * 1.3 + item.index) * 0.12
            item.body.material.opacity = at.glow
            item.top.material.opacity = at.glow
            item.glow.material.opacity = 0.55 * at.glow * (1 + Math.sin(after * 6 + item.index) * 0.08)
        }
        if(after > FINALE.fade[1])
        {
            for(const item of this.sky)
                this.view.scene.remove(item.lantern)
            this.sky = []
        }
    }

    ground(x, z)
    {
        const height = this.state.chunks.getElevationForPosition(x, z)
        return typeof height === 'number' ? height : this.camp.y
    }

    setLanterns()
    {
        const { poles, lanterns } = lanternsFor(this.camp)
        this.poles = poles
        const poleMaterial = new THREE.MeshLambertMaterial({ color: '#6b4a2f', flatShading: true })
        this.poleMaterial = poleMaterial
        const poleGeometry = new THREE.CylinderGeometry(0.05, 0.07, POLE_HEIGHT, 5).translate(0, POLE_HEIGHT / 2, 0)
        this.poleMeshes = poles.map((pole) =>
        {
            const mesh = new THREE.Mesh(poleGeometry, poleMaterial)
            mesh.position.set(pole.x, this.camp.y, pole.z)
            this.group.add(mesh)
            return mesh
        })

        // strings: one line through all of them, sagging between poles
        const count = POLES * (Festival.STRING_POINTS + 1)
        this.stringGeometry = new THREE.BufferGeometry()
        this.stringGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        this.strings = new THREE.Line(this.stringGeometry, new THREE.LineBasicMaterial({ color: '#3b2f25' }))
        this.strings.frustumCulled = false
        this.group.add(this.strings)

        const paper = new THREE.CylinderGeometry(0.16, 0.13, 0.32, 8)
        this.lanterns = lanterns.map((lantern) =>
        {
            const colour = new THREE.Color(lantern.colour)
            const body = new THREE.Mesh(paper, new THREE.MeshBasicMaterial({ color: colour.clone() }))
            const halo = glowSprite(colour, 1.1)
            this.group.add(body, halo)
            return { ...lantern, colour, body, halo }
        })
        this.placeLanterns()
    }

    /** Pole tops on the ground as it loads, the strings between them, and the lanterns on the strings. */
    placeLanterns()
    {
        const tops = this.poles.map((pole, i) =>
        {
            const y = this.ground(pole.x, pole.z)
            this.poleMeshes[i].position.y = y - 0.1
            return new THREE.Vector3(pole.x, y + POLE_HEIGHT - 0.15, pole.z)
        })
        const positions = this.stringGeometry.attributes.position
        let p = 0
        const point = new THREE.Vector3()
        for(let i = 0; i < POLES; i++)
        {
            const a = tops[i]
            const b = tops[(i + 1) % POLES]
            for(let k = 0; k <= Festival.STRING_POINTS; k++)
            {
                const t = k / Festival.STRING_POINTS
                point.lerpVectors(a, b, t)
                positions.setXYZ(p++, point.x, point.y - sagAt(t), point.z)
            }
            for(let k = 1; k <= LANTERNS_PER_STRING; k++)
            {
                const t = k / (LANTERNS_PER_STRING + 1)
                const lantern = this.lanterns[i * LANTERNS_PER_STRING + k - 1]
                point.lerpVectors(a, b, t)
                lantern.body.position.set(lantern.x, point.y - lantern.drop, lantern.z)
                lantern.halo.position.copy(lantern.body.position)
            }
        }
        positions.needsUpdate = true
    }

    setSparks()
    {
        const n = Festival.SPARKS
        this.sparkPositions = new Float32Array(n * 3)
        this.sparkColours = new Float32Array(n * 3)
        this.sparkVelocity = new Float32Array(n * 3)
        this.sparkBase = new Float32Array(n * 3)
        this.sparkAge = new Float32Array(n).fill(Infinity)
        this.sparkNext = 0
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3))
        geometry.setAttribute('color', new THREE.BufferAttribute(this.sparkColours, 3))
        this.sparks = new THREE.Points(geometry, new THREE.PointsMaterial({
            size: 0.7,
            vertexColors: true,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false, // seen from across the valley, like the smoke
        }))
        this.sparks.frustumCulled = false
        this.view.scene.add(this.sparks)
    }

    /**
     * One echo rising from the meadow round the camp; it bursts at the top. Seen from camp, they
     * rise in front of the camera, where they can be seen without looking up.
     */
    launch()
    {
        let angle = Math.random() * Math.PI * 2
        let out = 14 + Math.random() * 16
        if(this.camp.distance < 30)
        {
            const camera = this.view.camera.instance
            camera.getWorldDirection(this.forward)
            angle = Math.atan2(this.forward.x, this.forward.z) + (Math.random() - 0.5) * 1.4
            out = 22 + Math.random() * 12
        }
        const x = this.camp.x + Math.sin(angle) * out
        const z = this.camp.z + Math.cos(angle) * out
        const ground = Math.max(this.ground(x, z), 0) // over water: from its surface
        this.rockets.push({
            x, z,
            y: ground + 0.5,
            vx: (Math.random() - 0.5) * 1.5,
            vz: (Math.random() - 0.5) * 1.5,
            top: ground + 7 + Math.random() * 5,
            colour: new THREE.Color(Festival.COLOURS[Math.floor(Math.random() * Festival.COLOURS.length)]),
        })
    }

    spark(x, y, z, vx, vy, vz, colour, life = 0)
    {
        const i = this.sparkNext
        this.sparkNext = (i + 1) % Festival.SPARKS
        this.sparkPositions.set([x, y, z], i * 3)
        this.sparkVelocity.set([vx, vy, vz], i * 3)
        this.sparkBase.set([colour.r, colour.g, colour.b], i * 3)
        this.sparkAge[i] = life
    }

    burst(rocket)
    {
        const second = new THREE.Color(Festival.COLOURS[Math.floor(Math.random() * Festival.COLOURS.length)])
        const speed = 5 + Math.random() * 3
        for(let k = 0; k < Festival.SPARKS_PER_BURST; k++)
        {
            // evenly round a sphere
            const y = 1 - (2 * (k + 0.5)) / Festival.SPARKS_PER_BURST
            const r = Math.sqrt(1 - y * y)
            const a = k * 2.39996
            const s = speed * (0.85 + Math.random() * 0.3)
            this.spark(rocket.x, rocket.y, rocket.z, Math.cos(a) * r * s, y * s, Math.sin(a) * r * s, k % 3 ? rocket.colour : second)
        }
        // a soft pop, quieter the further away you are
        const [px, , pz] = this.state.player.position.current
        const volume = Math.max(0, 1 - Math.hypot(rocket.x - px, rocket.z - pz) / 150) * 0.5
        if(volume > 0.03)
            audio.play('place', { volume, rate: 0.45 + Math.random() * 0.2, gap: 0.05 })
    }

    update()
    {
        const status = this.festival.status
        const delta = Math.min(this.state.time.delta, 0.1)
        const t = this.state.time.elapsed
        this.updateSky()

        // lanterns: up once everyone is home; lit for the festival and on every night after
        this.group.visible = status !== 'waiting'
        if(this.group.visible)
        {
            this.sinceGround += delta
            if(this.sinceGround > 1)
            {
                this.sinceGround = 0
                this.placeLanterns()
            }
            const sunHeight = this.state.sun.position.y
            const dark = 1 - Math.min(1, Math.max(0, sunHeight * 3 + 0.3))
            const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
            const lit = status === 'on' || (status === 'done' && dark > 0.2)
            this.poleMaterial.color.set('#6b4a2f').multiplyScalar(daylight)
            for(const [i, lantern] of this.lanterns.entries())
            {
                const flicker = 1 + Math.sin(t * 7 + i * 1.7) * 0.06
                const sway = Math.sin(t * 1.3 + i) * 0.08
                lantern.body.rotation.z = sway
                lantern.body.material.color.copy(lantern.colour).multiplyScalar(lit ? 1 : daylight * 0.75)
                lantern.halo.material.opacity = lit ? (0.2 + dark * 0.5) * flicker : 0
            }
        }

        // echoes in the sky over the fire while the festival is on, faster towards the end
        if(status === 'on')
        {
            this.nextRocket -= delta
            if(this.nextRocket <= 0)
            {
                this.launch()
                const finale = this.festival.progress > 0.75
                this.nextRocket = (finale ? 0.35 : 1.1) + Math.random() * (finale ? 0.5 : 1.3)
            }
        }
        for(const rocket of [...this.rockets])
        {
            rocket.x += rocket.vx * delta
            rocket.z += rocket.vz * delta
            rocket.y += Festival.ROCKET_SPEED * delta
            this.spark(rocket.x, rocket.y, rocket.z, 0, -1, 0, rocket.colour, Festival.SPARK_LIFE * 0.7) // a short trail
            if(rocket.y >= rocket.top)
            {
                this.burst(rocket)
                this.rockets.splice(this.rockets.indexOf(rocket), 1)
            }
        }

        let alive = 0
        for(let i = 0; i < Festival.SPARKS; i++)
        {
            const age = (this.sparkAge[i] += delta)
            const k = i * 3
            if(age >= Festival.SPARK_LIFE)
            {
                this.sparkColours[k] = this.sparkColours[k + 1] = this.sparkColours[k + 2] = 0
                continue
            }
            alive++
            const drag = Math.exp(-1.6 * delta)
            this.sparkVelocity[k] *= drag
            this.sparkVelocity[k + 1] = this.sparkVelocity[k + 1] * drag - 4 * delta
            this.sparkVelocity[k + 2] *= drag
            this.sparkPositions[k] += this.sparkVelocity[k] * delta
            this.sparkPositions[k + 1] += this.sparkVelocity[k + 1] * delta
            this.sparkPositions[k + 2] += this.sparkVelocity[k + 2] * delta
            // bright, then fading out with a twinkle
            const fade = (1 - age / Festival.SPARK_LIFE) ** 1.5 * (0.75 + 0.25 * Math.sin(age * 30 + i))
            this.sparkColours[k] = this.sparkBase[k] * fade
            this.sparkColours[k + 1] = this.sparkBase[k + 1] * fade
            this.sparkColours[k + 2] = this.sparkBase[k + 2] * fade
        }
        this.sparks.visible = alive > 0
        if(alive > 0)
        {
            this.sparks.geometry.attributes.position.needsUpdate = true
            this.sparks.geometry.attributes.color.needsUpdate = true
        }
    }
}
