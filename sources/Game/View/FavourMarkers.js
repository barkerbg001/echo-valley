import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'

/**
 * Shows where favours lead: a tall beam of light over each spot a favour you have taken on needs
 * you to reach (a race's finish, a hilltop, trail markers, water), and a gold "!" over everyone
 * with a favour to ask. Beams ignore the fog, so they can be seen from far away, like the smoke.
 */
export default class FavourMarkers
{
    static BEAM_HEIGHT = 60

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.scene = this.view.scene

        this.group = new THREE.Group()
        this.scene.add(this.group)

        this.beamGeometry = new THREE.CylinderGeometry(0.5, 0.9, FavourMarkers.BEAM_HEIGHT, 12, 1, true).translate(0, FavourMarkers.BEAM_HEIGHT / 2, 0)
        this.beamMaterial = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            uniforms: { uTime: { value: 0 }, uColour: { value: new THREE.Color('#ffd24a') } },
            vertexShader: /* glsl */`
                varying float vHeight;
                void main()
                {
                    vHeight = uv.y;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: /* glsl */`
                uniform float uTime;
                uniform vec3 uColour;
                varying float vHeight;
                void main()
                {
                    float fade = (1.0 - vHeight) * (0.75 + 0.25 * sin(uTime * 3.0 - vHeight * 12.0));
                    gl_FragColor = vec4(uColour * fade * 0.55, 1.0);
                }
            `,
        })
        this.ringGeometry = new THREE.TorusGeometry(2.4, 0.08, 6, 40).rotateX(Math.PI / 2)
        this.ringMaterial = new THREE.MeshBasicMaterial({ color: '#ffd24a' })
        this.beams = new Map() // key -> group

        // the "!": a bar and a dot
        const bar = new THREE.BoxGeometry(0.14, 0.42, 0.14).translate(0, 0.32, 0)
        const dot = new THREE.BoxGeometry(0.14, 0.14, 0.14).translate(0, 0, 0)
        this.bangParts = [bar, dot]
        this.bangMaterial = new THREE.MeshBasicMaterial({ color: '#ffd24a' })
        this.bangs = new Map() // person id -> group
    }

    beamAt(key, target)
    {
        let beam = this.beams.get(key)
        if(!beam)
        {
            beam = new THREE.Group()
            beam.add(new THREE.Mesh(this.beamGeometry, this.beamMaterial))
            beam.add(new THREE.Mesh(this.ringGeometry, this.ringMaterial))
            beam.children[1].position.y = 0.15
            beam.children[0].frustumCulled = false
            this.group.add(beam)
            this.beams.set(key, beam)
        }
        const ground = this.state.chunks.getElevationForPosition(target.x, target.z)
        beam.position.set(target.x, typeof ground === 'number' ? Math.max(ground, 0) : 0, target.z)
        return beam
    }

    update()
    {
        const favours = this.state.favours
        const t = this.state.time.elapsed
        this.beamMaterial.uniforms.uTime.value = t

        // beams over the spots still to reach
        const wanted = new Set()
        for(const [letter, progress] of Object.entries(favours.active))
        {
            if(progress.failed)
                continue
            const plan = favours.plans[letter]
            plan.targets.forEach((target, i) =>
            {
                if(progress.visited[i])
                    return
                const key = `${letter}:${i}`
                wanted.add(key)
                const beam = this.beamAt(key, target)
                beam.children[1].scale.setScalar(1 + Math.sin(t * 2.5 + i) * 0.08)
            })
        }
        for(const [key, beam] of this.beams)
            if(!wanted.has(key))
            {
                this.group.remove(beam)
                this.beams.delete(key)
            }

        // "!" over people with a favour to ask (or to try again)
        const asking = new Set()
        for(const person of this.state.wanderers.people.values())
        {
            if(!person.resident)
                continue
            const status = favours.status(person.character)
            if(status !== 'new' && status !== 'failed')
                continue
            asking.add(person.id)
            let bang = this.bangs.get(person.id)
            if(!bang)
            {
                bang = new THREE.Group()
                for(const part of this.bangParts)
                    bang.add(new THREE.Mesh(part, this.bangMaterial))
                this.group.add(bang)
                this.bangs.set(person.id, bang)
            }
            const ground = this.state.chunks.getElevationForPosition(person.x, person.z)
            bang.visible = typeof ground === 'number'
            bang.position.set(person.x, (bang.visible ? ground : 0) + person.height + 0.45 + Math.sin(t * 3) * 0.08, person.z)
            bang.rotation.y = t * 1.5
            // grows with distance, so it can be picked out from across a field
            const far = this.view.camera.instance.position.distanceTo(bang.position)
            bang.scale.setScalar(Math.min(4, Math.max(1, far / 14)))
        }
        for(const [id, bang] of this.bangs)
            if(!asking.has(id))
            {
                this.group.remove(bang)
                this.bangs.delete(id)
            }
    }
}
