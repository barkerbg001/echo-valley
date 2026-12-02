import * as THREE from 'three'
import { glowSprite, glowTexture } from './glow.js'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { FIRST_SEATS } from '@/State/campLogic.js'
import { LETTERS } from '@/State/favoursLogic.js'

/**
 * Draws the camp: a ring of stones with crossed logs and flickering flames, a tall pine beside
 * it, log seats around the fire, and a column of smoke that rises high enough to be seen from far
 * across the valley. The smoke ignores the fog, so it is the way home from anywhere in view.
 *
 * The camp grows as friends arrive: each gets a log to sit on (beyond the first six) and pitches a
 * tent in their own colour, and the fire burns a little bigger for every one.
 */
export default class Camp
{
    static SMOKE_PUFFS = 64
    static SMOKE_HEIGHT = 75 // metres
    static SMOKE_RISE = 0.04 // of the column per second: a puff takes 25 s to reach the top

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.camp = this.state.camp
        this.scene = this.view.scene

        this.group = new THREE.Group()
        this.scene.add(this.group)
        this.lit = [] // { material, colour }: solid parts that dim with night and bad weather
        this.grounded = [] // { object, x, z, lift }: parts that sit on the terrain

        // the grass around the fire is trampled short, so the fire and seats show
        this.view.grass.material.uniforms.uClearing.value.set(this.camp.x, this.camp.z, 4.8)

        this.setFire()
        this.setTree()
        this.setSeats()
        this.setStone()
        this.setSmoke()
        this.sinceGround = Infinity
        this.size = new THREE.Vector2()
    }

    material(colour)
    {
        const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
        this.lit.push({ material, colour: new THREE.Color(colour) })
        return material
    }

    place(object, x, z, lift = 0)
    {
        object.position.set(x, this.camp.y + lift, z)
        this.grounded.push({ object, x, z, lift })
        this.group.add(object)
        return object
    }

    setFire()
    {
        const fire = new THREE.Group()

        // a ring of stones
        const stone = new THREE.DodecahedronGeometry(0.2, 0)
        const stoneMaterial = this.material('#8a8f96')
        for(let i = 0; i < 9; i++)
        {
            const a = i / 9 * Math.PI * 2
            const mesh = new THREE.Mesh(stone, stoneMaterial)
            mesh.position.set(Math.sin(a) * 0.72, 0.08, Math.cos(a) * 0.72)
            mesh.rotation.set(i * 1.3, i * 0.7, 0)
            mesh.scale.set(1, 0.7 + (i % 3) * 0.15, 1)
            fire.add(mesh)
        }

        // crossed logs
        const log = new THREE.CylinderGeometry(0.09, 0.1, 1.05, 7).rotateZ(Math.PI / 2)
        const logMaterial = this.material('#6b4a2f')
        for(let i = 0; i < 3; i++)
        {
            const mesh = new THREE.Mesh(log, logMaterial)
            mesh.position.y = 0.12
            mesh.rotation.set(0, i * Math.PI / 3, 0.15)
            fire.add(mesh)
        }

        // flames: unlit, so they glow at night
        this.flames = []
        const flame = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0)
        for(const [colour, radius, height, x, z] of [
            ['#ff7a1a', 0.32, 0.95, 0, 0],
            ['#ffb020', 0.22, 0.75, 0.12, 0.08],
            ['#ffe27a', 0.13, 0.55, -0.06, -0.05],
        ])
        {
            const mesh = new THREE.Mesh(flame, new THREE.MeshBasicMaterial({ color: colour }))
            mesh.position.set(x, 0.1, z)
            mesh.scale.set(radius, height, radius)
            mesh.userData.base = { radius, height }
            fire.add(mesh)
            this.flames.push(mesh)
        }

        // a soft glow around the flames, and firelight on the ground (both stronger at night)
        this.glow = glowSprite('#ff9a3c', 3.4)
        this.glow.position.y = 0.6
        fire.add(this.glow)
        this.firelight = new THREE.Mesh(
            new THREE.CircleGeometry(5, 24).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: '#ff8a3c', map: glowTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
        )
        this.firelight.position.y = 0.06
        fire.add(this.firelight)

        this.fire = this.place(fire, this.camp.x, this.camp.z)
    }

    setTree()
    {
        // a tall pine, much taller than anything else nearby, so the camp stands out
        const tree = new THREE.Group()
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 4, 8).translate(0, 2, 0), this.material('#5b3d26'))
        tree.add(trunk)
        const needles = [this.material('#2f6b3a'), this.material('#3a7d44')]
        for(let i = 0; i < 4; i++)
        {
            const radius = 2.6 - i * 0.55
            const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, 3.2, 8), needles[i % 2])
            cone.position.y = 3.4 + i * 1.9
            cone.rotation.y = i * 0.4
            tree.add(cone)
        }
        this.place(tree, this.camp.tree.x, this.camp.tree.z, -0.2)
    }

    setSeats()
    {
        // log seats around the fire: six wait from the start, and each friend beyond that brings one
        this.logGeometry = new THREE.CylinderGeometry(0.2, 0.2, 0.9, 8).rotateZ(Math.PI / 2)
        this.logEnd = new THREE.CircleGeometry(0.19, 8).rotateY(Math.PI / 2)
        this.bark = this.material('#7a5434')
        this.wood = this.material('#c9a06a')
        this.logs = 0
        this.addLogs(FIRST_SEATS)

        // tents: one per friend who has arrived, in their own colour
        const shape = new THREE.Shape()
        shape.moveTo(-1.05, 0)
        shape.lineTo(1.05, 0)
        shape.lineTo(0, 1.45)
        shape.closePath()
        this.tentGeometry = new THREE.ExtrudeGeometry(shape, { depth: 2.1, bevelEnabled: false }).translate(0, 0, -1.05)
        const door = new THREE.Shape()
        door.moveTo(-0.42, 0)
        door.lineTo(0.42, 0)
        door.lineTo(0, 0.95)
        door.closePath()
        this.doorGeometry = new THREE.ShapeGeometry(door).translate(0, 0, 1.06)
        this.poleGeometry = new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5).translate(0, 1.6, 1.0)
        this.doorMaterial = this.material('#2b2420')
        this.poleMaterial = this.material('#6b4a2f')
        this.tents = new Map() // letter -> { group, born }
    }

    addLogs(upTo)
    {
        const seats = this.camp.seats
        for(; this.logs < Math.min(upTo, seats.length); this.logs++)
        {
            const seat = seats[this.logs]
            const group = new THREE.Group()
            group.add(new THREE.Mesh(this.logGeometry, this.bark))
            for(const side of [-1, 1])
            {
                const ring = new THREE.Mesh(this.logEnd, this.wood)
                ring.position.x = side * 0.451
                ring.rotation.y = side < 0 ? Math.PI : 0
                group.add(ring)
            }
            // lying across the sitter, along the circle round the fire (its length is along local x,
            // which a turn of `angle` points sideways to the way to the fire), like a bench
            group.rotation.y = seat.angle
            // a little toward the fire, under the hips of whoever sits here
            this.place(group, seat.x + Math.sin(seat.face) * 0.12, seat.z + Math.cos(seat.face) * 0.12, 0.16)
        }
    }

    /** A friend's colour: 18 hues, shuffled so neighbouring letters differ. */
    static colourFor(letter)
    {
        const i = LETTERS.indexOf(letter)
        return new THREE.Color().setHSL(((i * 7) % 18) / 18, 0.5, 0.55)
    }

    pitchTent(letter, index, born)
    {
        const spot = this.camp.tents[index]
        if(!spot)
            return
        const group = new THREE.Group()
        const cloth = this.material(Camp.colourFor(letter))
        group.add(new THREE.Mesh(this.tentGeometry, cloth))
        group.add(new THREE.Mesh(this.doorGeometry, this.doorMaterial))
        group.add(new THREE.Mesh(this.poleGeometry, this.poleMaterial))
        group.rotation.y = spot.face // the door faces the fire
        this.place(group, spot.x, spot.z, -0.05)
        this.sinceGround = Infinity // settle it on the ground straight away
        this.tents.set(letter, { group, born })
    }

    /** New logs and tents for the friends at camp, popping up as each arrives. */
    updateFriends(t)
    {
        const favours = this.state.favours
        this.addLogs(Math.max(FIRST_SEATS, favours.atCamp.length))
        favours.atCamp.forEach((letter, index) =>
        {
            if(favours.arrived.has(letter) && !this.tents.has(letter))
                this.pitchTent(letter, index, this.started ? t : -Infinity) // already there at the start: no pop
        })
        this.started = true
        for(const { group, born } of this.tents.values())
        {
            const age = (t - born) / 0.7
            if(age >= 1)
            {
                group.scale.setScalar(1)
                continue
            }
            // springs up with a little overshoot
            const s = 1 + 2.70158 * Math.pow(age - 1, 3) + 1.70158 * Math.pow(age - 1, 2)
            group.scale.setScalar(Math.max(0.01, s))
        }
        const tenders = this.state.campJobs?.workers.fire ?? 0 // friends who keep the fire fed
        this.fireSize = (1 + favours.arrived.size * 0.03 + tenders * 0.12) * (this.state.festival?.status === 'on' ? 1.4 : 1) // a bonfire for the festival
        // the trampled patch spreads out to take in the tents
        let reach = 4.8
        for(const letter of this.tents.keys())
        {
            const spot = this.camp.tents[favours.atCamp.indexOf(letter)]
            if(spot)
                reach = Math.max(reach, Math.hypot(spot.x - this.camp.x, spot.z - this.camp.z) + 2.4)
        }
        this.view.grass.material.uniforms.uClearing.value.z = reach
    }

    setStone()
    {
        // the echo stone: a standing stone with glowing bands and an echo floating over it
        const stone = new THREE.Group()
        const rock = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.6, 2.2, 6).translate(0, 1.1, 0), this.material('#9aa0a6'))
        rock.rotation.y = 0.3
        stone.add(rock)
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.42, 0.3, 6).translate(0, 2.35, 0), this.material('#b4b9be'))
        cap.rotation.y = 0.3
        stone.add(cap)
        this.runeMaterial = new THREE.MeshBasicMaterial({ color: '#9fe8ff' })
        for(const [y, r] of [[0.7, 0.535], [1.35, 0.49]])
        {
            const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.02, 0.07, 6, 1, true), this.runeMaterial)
            band.position.y = y
            band.rotation.y = 0.3
            stone.add(band)
        }
        this.stoneOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }))
        this.stoneOrb.position.y = 3
        stone.add(this.stoneOrb)
        this.stoneGlow = glowSprite('#9fe8ff', 1.6, 0.3)
        this.stoneGlow.position.y = 3
        stone.add(this.stoneGlow)
        this.place(stone, this.camp.stone.x, this.camp.stone.z, -0.1)
    }

    /** The stone glows brighter, and its echo bobs higher, when there is an upgrade you can afford. */
    updateStone(t)
    {
        const upgrades = this.state.upgrades
        const ready = Object.keys(upgrades.levels).some((kind) => upgrades.check(kind).ok)
        const pulse = ready ? 0.5 + 0.5 * Math.sin(t * 4) : 0
        this.stoneOrb.position.y = 3 + Math.sin(t * 1.6) * 0.12 + (ready ? 0.2 : 0)
        this.stoneOrb.rotation.set(t * 0.7, t * 1.3, 0)
        this.stoneGlow.position.y = this.stoneOrb.position.y
        this.stoneGlow.material.opacity = 0.35 + pulse * 0.35
        this.stoneGlow.scale.setScalar(1 + pulse * 0.2)
        this.runeMaterial.color.set(ready ? '#ffd76a' : '#9fe8ff')
    }

    setSmoke()
    {
        const count = Camp.SMOKE_PUFFS
        const phase = new Float32Array(count)
        const positions = new Float32Array(count * 3) // all at the base: the shader moves them
        for(let i = 0; i < count; i++)
            phase[i] = i / count
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))

        this.smokeMaterial = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms: {
                uTime: { value: 0 },
                uScale: { value: 500 },
                uLight: { value: 1 },
                uHeight: { value: Camp.SMOKE_HEIGHT },
                uRise: { value: Camp.SMOKE_RISE },
                uWind: { value: new THREE.Vector2(0.18, 0.08) },
            },
            vertexShader: /* glsl */`
                uniform float uTime;
                uniform float uScale;
                uniform float uHeight;
                uniform float uRise;
                uniform vec2 uWind;
                attribute float aPhase;
                varying float vAlpha;
                varying float vLow;

                void main()
                {
                    float t = fract(uTime * uRise + aPhase); // 0 at the fire, 1 at the top
                    float y = 1.2 + t * uHeight;
                    // drifting downwind as it rises, with a slow sway
                    vec2 drift = uWind * y + vec2(sin(aPhase * 37.0 + uTime * 0.3), cos(aPhase * 53.0 + uTime * 0.25)) * (0.4 + t * 3.0);
                    vec4 mvPosition = modelViewMatrix * vec4(position + vec3(drift.x, y, drift.y), 1.0);
                    gl_Position = projectionMatrix * mvPosition;
                    float size = 1.6 + t * 15.0; // metres across
                    gl_PointSize = size * uScale / -mvPosition.z;
                    vAlpha = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.6, 1.0, t));
                    vLow = 1.0 - smoothstep(0.0, 0.15, t);
                }
            `,
            fragmentShader: /* glsl */`
                uniform float uLight;
                varying float vAlpha;
                varying float vLow;

                void main()
                {
                    float d = length(gl_PointCoord - 0.5) * 2.0;
                    float puff = 1.0 - smoothstep(0.35, 1.0, d);
                    vec3 smoke = vec3(0.86, 0.87, 0.9) * uLight;
                    // lit orange by the fire just above the flames, which shows best at night
                    smoke = mix(smoke, vec3(1.0, 0.55, 0.2), vLow * 0.6);
                    gl_FragColor = vec4(smoke, puff * vAlpha * 0.6);
                }
            `,
        })
        this.smoke = new THREE.Points(geometry, this.smokeMaterial)
        this.smoke.frustumCulled = false
        this.smoke.renderOrder = 2
        this.place(this.smoke, this.camp.x, this.camp.z)
    }

    update()
    {
        const t = this.state.time.elapsed

        this.updateFriends(t)
        this.updateStone(t)

        // settle every part onto the terrain as it loads
        this.sinceGround += this.state.time.delta
        if(this.sinceGround > 1)
        {
            this.sinceGround = 0
            for(const part of this.grounded)
            {
                const ground = this.state.chunks.getElevationForPosition(part.x, part.z)
                if(typeof ground === 'number')
                    part.object.position.y = ground + part.lift
            }
        }

        // flicker
        for(let i = 0; i < this.flames.length; i++)
        {
            const flame = this.flames[i]
            const { radius, height } = flame.userData.base
            const f = Math.sin(t * (9 + i * 3)) * 0.5 + Math.sin(t * (14 + i * 5) + i) * 0.5
            const size = this.fireSize ?? 1 // bigger with every friend at camp
            flame.scale.set(radius * size * (1 + f * 0.08), height * size * (1 + f * 0.18), radius * size * (1 - f * 0.05))
            flame.rotation.y = t * (0.8 + i * 0.5)
        }

        // light: solid parts dim like the rest of the valley; the fire glows brighter at night
        const sunHeight = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
        const weatherLight = this.view.terrains.material.uniforms.uWeatherLight.value
        const light = daylight * weatherLight
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(light)
        const dark = 1 - Math.min(1, Math.max(0, sunHeight * 3 + 0.3))
        const flicker = 1 + Math.sin(t * 11) * 0.06 + Math.sin(t * 17) * 0.04
        this.glow.material.opacity = (0.06 + dark * 0.5) * flicker
        this.firelight.material.opacity = dark * 0.45 * flicker

        // smoke
        this.smokeMaterial.uniforms.uTime.value = t
        this.smokeMaterial.uniforms.uLight.value = 0.35 + 0.65 * light
        const camera = this.view.camera.instance
        this.view.renderer.instance.getDrawingBufferSize(this.size)
        this.smokeMaterial.uniforms.uScale.value = this.size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))
    }
}
