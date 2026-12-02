import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { WATER } from '@/State/waterLogic.js'
import { glowSprite } from './glow.js'
import vertexShader from './Materials/shaders/water/vertex.glsl'
import fragmentShader from './Materials/shaders/water/fragment.glsl'

/**
 * The water's surface: one big see-through sheet at the water line that follows the player, over
 * the lake beds the terrain draws (Materials/shaders/water), sharing the terrain's fog and weather
 * light. Also what moves on it (rings round the player while they wade or swim, a splash going in)
 * and, while the camera is under it, a blue-green tint over the view.
 */
export default class Water
{
    static RINGS = 8
    static LIFE = 1.6 // seconds a ring takes to spread and fade

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.scene = this.view.scene

        const geometry = new THREE.RingGeometry(0.85, 1, 32).rotateX(- Math.PI / 2)
        this.rings = Array.from({ length: Water.RINGS }, () =>
        {
            const ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: '#eaf6f2', transparent: true, opacity: 0, depthWrite: false }))
            ring.visible = false
            ring.userData.born = -99
            this.scene.add(ring)
            return ring
        })
        this.next = 0
        this.sinceRing = 0

        this.surface = null // made once the terrain's fog is ready to share
        this.tint = document.querySelector('.underwater-tint')

        this.splash = glowSprite('#f2fbff', 2.6)
        this.splash.material.opacity = 0
        this.scene.add(this.splash)
        this.splashAt = -99
        this.state.player.events.on('swimStart', () => this.splashHere())
    }

    splashHere()
    {
        const [x, , z] = this.state.player.position.current
        this.splash.position.set(x, WATER.level + 0.5, z)
        this.splashAt = this.state.time.elapsed
        for(let i = 0; i < 2; i++)
            this.ring(x, z, i * 0.25)
    }

    ring(x, z, delay = 0)
    {
        const ring = this.rings[this.next]
        this.next = (this.next + 1) % Water.RINGS
        ring.position.set(x, WATER.level + 0.04, z)
        ring.userData.born = this.state.time.elapsed + delay
        ring.visible = true
    }

    makeSurface()
    {
        const terrain = this.view.terrains?.material?.uniforms
        if(!terrain)
            return
        this.surface = new THREE.Mesh(
            new THREE.PlaneGeometry(6000, 6000).rotateX(- Math.PI / 2),
            new THREE.ShaderMaterial({
                vertexShader,
                fragmentShader,
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide,
                uniforms: {
                    uTime: { value: 0 },
                    uDaylight: { value: 1 },
                    // the very same values as the terrain's, so the water fogs and dims with it
                    uFogTexture: terrain.uFogTexture,
                    uFogBoost: terrain.uFogBoost,
                    uWeatherLight: terrain.uWeatherLight,
                },
            })
        )
        this.surface.renderOrder = 1
        this.surface.frustumCulled = false
        this.scene.add(this.surface)
    }

    update()
    {
        if(!this.surface)
            this.makeSurface()
        const player = this.state.player
        const t = this.state.time.elapsed
        const [x, y, z] = player.position.current
        if(this.surface)
        {
            this.surface.position.set(Math.round(x / 10) * 10, WATER.level, Math.round(z / 10) * 10)
            const uniforms = this.surface.material.uniforms
            uniforms.uTime.value = t
            uniforms.uDaylight.value = 0.3 + 0.7 * Math.min(1, Math.max(0, this.state.sun.position.y * 2 + 0.4))
        }
        // the camera under the water: tint the view
        const under = this.view.camera.instance.position.y < WATER.level - 0.05
        if(under !== this.under)
        {
            this.under = under
            document.body.classList.toggle('is-underwater', under)
        }
        const wet = player.waterMode && player.waterMode !== 'dry' && !player.aloft && y < WATER.level + 0.2

        // a ring now and then: quicker while moving, slow while treading water
        this.sinceRing += this.state.time.delta
        const every = player.groundSpeed > 0.3 ? 0.4 : 1.1
        if(wet && !player.underwater && this.sinceRing > every)
        {
            this.sinceRing = 0
            this.ring(x, z)
        }

        for(const ring of this.rings)
        {
            if(!ring.visible)
                continue
            const age = (t - ring.userData.born) / Water.LIFE
            if(age > 1)
            {
                ring.visible = false
                continue
            }
            const k = Math.max(0, age)
            ring.scale.setScalar(0.5 + k * 1.9)
            ring.material.opacity = age < 0 ? 0 : (1 - k) * 0.45
        }

        const splashAge = (t - this.splashAt) / 0.7
        this.splash.material.opacity = splashAge < 1 ? (1 - splashAge) * 0.75 : 0
        this.splash.scale.setScalar(2.6 * (1 + Math.min(1, splashAge) * 0.8))
    }
}
