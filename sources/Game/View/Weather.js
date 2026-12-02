import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'

/**
 * Draws the weather: rain streaks around the player, and the sky, fog and light that the weather
 * state asks for. In clear weather every value it sets is the original one, so the valley looks
 * exactly as it did before weather existed.
 */
export default class Weather
{
    static DROPS = 4000
    static BOX = { size: 70, height: 40 } // metres of rain kept around the player
    static FALL_SPEED = 22 // metres per second
    static STREAK = 0.9 // metres

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.scene = this.view.scene
        this.time = this.state.time

        this.starsBrightness = this.view.sky.stars.material.uniforms.uBrightness.value

        this.setRain()
    }

    setRain()
    {
        const count = Weather.DROPS
        // two vertices per drop: the top (aEnd 0) and the bottom (aEnd 1) of its streak
        const positions = new Float32Array(count * 2 * 3)
        const ends = new Float32Array(count * 2)
        const bias = new Float32Array(count * 2) // drops with a low bias show first as rain begins
        for(let i = 0; i < count; i++)
        {
            const x = Math.random() * Weather.BOX.size
            const y = Math.random() * Weather.BOX.height
            const z = Math.random() * Weather.BOX.size
            const b = Math.random()
            for(let e = 0; e < 2; e++)
            {
                const v = i * 2 + e
                positions[v * 3] = x
                positions[v * 3 + 1] = y
                positions[v * 3 + 2] = z
                ends[v] = e
                bias[v] = b
            }
        }

        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        geometry.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1))
        geometry.setAttribute('aBias', new THREE.BufferAttribute(bias, 1))

        const material = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms:
            {
                uTime: { value: 0 },
                uCenter: { value: new THREE.Vector3() },
                uSize: { value: Weather.BOX.size },
                uHeight: { value: Weather.BOX.height },
                uSpeed: { value: Weather.FALL_SPEED },
                uStreak: { value: Weather.STREAK },
                uRain: { value: 0 },
                uColor: { value: new THREE.Color('#c9d6e6') },
            },
            vertexShader: /* glsl */`
                uniform float uTime;
                uniform vec3 uCenter;
                uniform float uSize;
                uniform float uHeight;
                uniform float uSpeed;
                uniform float uStreak;
                uniform float uRain;
                attribute float aEnd;
                attribute float aBias;
                varying float vAlpha;

                void main()
                {
                    // each drop keeps falling and wraps inside a box that follows the player
                    float half_ = uSize * 0.5;
                    vec3 p = position;
                    p.x = uCenter.x + mod(p.x - uCenter.x + half_, uSize) - half_;
                    p.z = uCenter.z + mod(p.z - uCenter.z + half_, uSize) - half_;
                    p.y = uCenter.y - uHeight * 0.3 + mod(p.y - uTime * uSpeed, uHeight);
                    // slanted by the wind
                    p.y -= aEnd * uStreak;
                    p.x += aEnd * uStreak * 0.25;

                    vAlpha = step(aBias, uRain) * (1.0 - aEnd * 0.7);
                    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
                }
            `,
            fragmentShader: /* glsl */`
                uniform vec3 uColor;
                varying float vAlpha;

                void main()
                {
                    if(vAlpha <= 0.0)
                        discard;
                    gl_FragColor = vec4(uColor, vAlpha * 0.55);
                }
            `,
        })

        this.rain = new THREE.LineSegments(geometry, material)
        this.rain.frustumCulled = false
        this.rain.visible = false
        this.scene.add(this.rain)
    }

    update()
    {
        const weather = this.state.weather
        const sky = this.view.sky
        const player = this.state.player.position.current

        // Sky: overcast tint and lightning; the fog colour comes from this sky, so it follows
        sky.sphere.material.uniforms.uOvercast.value = weather.overcast
        sky.sphere.material.uniforms.uLightning.value = weather.lightning
        sky.sun.mesh.visible = weather.overcast < 0.6
        sky.stars.material.uniforms.uBrightness.value = this.starsBrightness * (1 - weather.overcast)

        // Ground and grass: dimmer under cloud, bright in a flash; thicker fog in bad weather
        const light = 1 - 0.38 * weather.overcast + 0.9 * weather.lightning
        this.view.terrains.material.uniforms.uWeatherLight.value = light
        this.view.terrains.material.uniforms.uFogBoost.value = 0.009 * weather.fog * weather.fog

        // Mist over everything else (trees, people, camp) when the air is thick: a pale haze that
        // follows the light, so it is silver by day and dark at night
        const misty = Math.max(0, weather.fog - 0.2)
        if(misty > 0)
        {
            if(!this.scene.fog)
                this.scene.fog = new THREE.FogExp2('#c8d2d8', 0)
            const sunHeight = this.state.sun.position.y
            const daylight = 0.25 + 0.75 * Math.min(1, Math.max(0, sunHeight * 2 + 0.4))
            this.scene.fog.color.set('#c9d3d9').multiplyScalar(daylight * light)
            this.scene.fog.density = 0.022 * misty
        }
        else if(this.scene.fog)
            this.scene.fog.density = 0
        this.view.grass.material.uniforms.uWeatherLight.value = light

        // Rain
        const uniforms = this.rain.material.uniforms
        uniforms.uRain.value = weather.rain
        uniforms.uTime.value = this.time.elapsed
        uniforms.uCenter.value.set(player[0], player[1], player[2])
        this.rain.visible = weather.rain > 0.001
    }
}
