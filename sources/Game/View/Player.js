import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import Game from '@/Game.js'
import View from '@/View/View.js'
import State from '@/State/State.js'
import { flipAngle } from '@/State/jumpLogic.js'
import { profile } from '@/characterProfiles.js'
import { hovers, hoverClip, HOVER } from '@/characterProfiles.js'

/**
 * The player: one of Kenney's Blocky Characters (CC0, public/characters/), animated by how it
 * moves: idle when standing, walking, running; a forward flip on the double jump.
 */
// radians the body tips forward to swim along (and to dive, and to rise); metres it rises at the surface
const Swim = { TILT: 1.2, DIVE: 1.95, RISE: 0.7, LIFT: 0.15 }

export default class Player
{
    static CHARACTERS = 'abcdefghijklmnopqr'.split('')
    static HEIGHT = 1.8 // metres, the character's standing height
    static FADE = 0.2 // seconds to blend from one animation to the next
    static IDLE_HABIT = 6 // seconds standing still before a character does their idle habit

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.view = View.getInstance()

        this.scene = this.view.scene
        this.loader = new GLTFLoader()
        this.cache = new Map() // letter -> gltf
        this.character = null
        this.loading = null

        this.setGroup()
        this.addLights()
        this.setCharacter(this.game.character ?? 'a')
    }

    setGroup()
    {
        this.group = new THREE.Group()
        this.scene.add(this.group)

        // The character hangs from a pivot at its waist, so turning and flipping happen around its middle
        this.pivot = new THREE.Group()
        this.pivot.position.y = Player.HEIGHT / 2
        this.pivot.rotation.order = 'YXZ'
        this.group.add(this.pivot)
    }

    addLights()
    {
        // Ambient light for general illumination
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.5)
        this.scene.add(ambientLight)

        // Directional light to simulate sunlight
        const directionalLight = new THREE.DirectionalLight(0xffffff, 1)
        directionalLight.position.set(5, 5, 5)
        this.scene.add(directionalLight)
    }

    url(letter)
    {
        return `${import.meta.env.BASE_URL}characters/character-${letter}.glb`
    }

    load(letter)
    {
        if(this.cache.has(letter))
            return Promise.resolve(this.cache.get(letter))
        return new Promise((resolve, reject) =>
        {
            this.loader.load(this.url(letter), (gltf) =>
            {
                this.cache.set(letter, gltf)
                resolve(gltf)
            }, undefined, reject)
        })
    }

    /** Swap to another character, keeping position and heading. */
    async setCharacter(letter)
    {
        if(!Player.CHARACTERS.includes(letter))
            letter = 'a'
        this.loading = letter
        let gltf
        try
        {
            gltf = await this.load(letter)
        }
        catch(error)
        {
            console.error(`Echo Valley: character ${letter} failed to load`, error)
            return
        }
        if(this.loading !== letter) // a later choice won
            return

        if(this.model)
            this.pivot.remove(this.model)
        this.mixer?.stopAllAction()

        // Each character is its own copy, so switching back and forth never shares animation state
        this.model = gltf.scene.clone(true)
        const box = new THREE.Box3().setFromObject(this.model)
        const height = box.max.y - box.min.y
        const scale = Player.HEIGHT / (height || 1)
        this.model.scale.setScalar(scale)
        this.model.position.y = - box.min.y * scale - Player.HEIGHT / 2 // feet on the ground, below the waist pivot

        this.model.traverse((child) =>
        {
            if(child.isMesh)
                child.frustumCulled = false
        })

        this.mixer = new THREE.AnimationMixer(this.model)
        this.actions = {}
        // the robots hover: their walk and run glide, legs hanging still
        const floating = hovers(letter)
        const clips = gltf.animations.map((clip) => (floating && ['walk', 'sprint'].includes(clip.name) ? hoverClip(clip) : clip))
        for(const clip of clips)
            this.actions[clip.name] = this.mixer.clipAction(clip)
        // carrying something: standing, walking and running keep their legs and head, with the
        // arms held out in front (the holding pose), so the thing sits in the character's hands
        const hold = clips.find((clip) => clip.name === 'holding-both')
        for(const name of hold ? ['idle', 'walk', 'sprint'] : [])
        {
            const base = clips.find((clip) => clip.name === name)
            if(!base)
                continue
            const tracks = [...base.tracks.filter((track) => !track.name.startsWith('arm-')), ...hold.tracks.map((track) => track.clone())]
            this.actions[`${name}+carry`] = this.mixer.clipAction(new THREE.AnimationClip(`${name}+carry`, base.duration, tracks))
        }
        // swimming: the Blocky Characters have no swim clips, so two are made from their own parts
        this.actions.swim = this.mixer.clipAction(this.swimClip('swim'))
        this.actions.tread = this.mixer.clipAction(this.swimClip('tread'))
        this.actions.sink = this.mixer.clipAction(this.swimClip('sink'))
        this.modelBase = this.model.position.y
        this.tilt = 0
        this.current = null
        this.still = 0 // seconds standing still
        this.gesture = null // { name, until } a one-off animation playing now
        this.play('idle', 0)

        this.pivot.add(this.model)
        this.character = letter
    }

    /**
     * A swimming clip built from the model's rest pose: 'swim' is a front crawl (the arms turning
     * over one after the other, the legs fluttering, the head up to see ahead, for a body tipped
     * forward along the water); 'tread' is treading water upright (arms sculling out to the sides,
     * a slow kick).
     */
    swimClip(kind)
    {
        const X = new THREE.Vector3(1, 0, 0)
        const Z = new THREE.Vector3(0, 0, 1)
        const rest = (name) => this.model.getObjectByName(name)?.quaternion.clone() ?? new THREE.Quaternion()
        const duration = kind === 'swim' ? 1.2 : kind === 'sink' ? 2.4 : 2
        const steps = 16
        const times = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * duration)
        const track = (name, axis, angle) =>
        {
            const base = rest(name)
            const values = []
            for(const t of times)
                values.push(...base.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle(t / duration))).toArray())
            return new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values)
        }
        const turn = Math.PI * 2
        const tracks = kind === 'sink'
            ? [
                // sinking: arms drifting up overhead, waving slowly, legs trailing
                track('arm-right', X, (u) => Math.PI * 0.82 + Math.sin(u * turn) * 0.18),
                track('arm-left', X, (u) => Math.PI * 0.82 - Math.sin(u * turn) * 0.18),
                track('leg-right', X, (u) => 0.12 + Math.sin(u * turn) * 0.1),
                track('leg-left', X, (u) => -0.05 - Math.sin(u * turn) * 0.1),
                track('head', X, () => -0.25),
            ]
            : kind === 'swim'
            ? [
                // each arm all the way round (down, back, over the head, forward into the water), half a turn apart
                track('arm-right', X, (u) => u * turn),
                track('arm-left', X, (u) => u * turn + Math.PI),
                // a quick flutter kick, two beats to each stroke
                track('leg-right', X, (u) => Math.sin(u * turn * 2) * 0.35),
                track('leg-left', X, (u) => -Math.sin(u * turn * 2) * 0.35),
                track('head', X, () => -0.85),
            ]
            : [
                track('arm-right', Z, (u) => -0.9 + Math.sin(u * turn) * 0.3),
                track('arm-left', Z, (u) => 0.9 - Math.sin(u * turn) * 0.3),
                track('leg-right', X, (u) => Math.sin(u * turn) * 0.25),
                track('leg-left', X, (u) => -Math.sin(u * turn) * 0.25),
            ]
        return new THREE.AnimationClip(kind, duration, tracks)
    }

    /**
     * Play a one-off animation (a wave, a fidget) once, at `speed`, then go back to moving as usual.
     * `overMoving`: it plays out even while walking or running (a quick throw), rather than giving way.
     */
    playOnce(name, speed = 1, overMoving = false)
    {
        const action = this.actions?.[name]
        if(!action)
            return
        action.timeScale = speed
        this.gesture = { name, until: this.state.time.elapsed + action.getClip().duration / speed, overMoving }
        if(this.current === name)
            action.reset().play() // the same one again, from the start
        else
            this.play(name, Player.FADE, true)
    }

    play(name, fade = Player.FADE, once = false)
    {
        if(this.current === name || !this.actions?.[name])
            return
        const action = this.actions[name]
        action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity)
        action.clampWhenFinished = once
        const next = action.reset().play()
        if(this.current)
            this.actions[this.current].crossFadeTo(next, fade, false)
        this.current = name
    }

    update()
    {
        const playerState = this.state.player

        this.group.position.set(
            playerState.position.current[0],
            playerState.position.current[1],
            playerState.position.current[2]
        )
        // a robot floats a little off the ground, bobbing (not in the water, where it swims)
        if(hovers(this.character) && !playerState.swimming)
            this.group.position.y += HOVER.lift + Math.sin(this.state.time.elapsed * HOVER.speed) * HOVER.bob

        if(!this.model)
            return

        // The state's rotation is the direction of travel measured from -Z; the model faces +Z.
        // On a double jump the character also turns one full forward somersault.
        this.pivot.rotation.set(flipAngle(playerState.jump), playerState.rotation + Math.PI, 0)

        // Pick the animation from how the player is moving (holding a carried thing in both hands)
        const carrying = !!this.state.corners?.carrying
        const pose = (name) => (carrying && this.actions[`${name}+carry`] ? `${name}+carry` : name)
        const groundSpeed = playerState.groundSpeed
        const moving = groundSpeed > 0.3 || playerState.isJumping
        const now = this.state.time.elapsed
        if(playerState.swimming && !(this.gesture && now < this.gesture.until))
        {
            // swimming: a front crawl along the water, or treading water upright
            this.gesture = null
            this.still = 0
            const vy = playerState.verticalSpeed ?? 0
            if(playerState.underwater && vy < -0.4 && groundSpeed < 0.3)
                this.play('sink') // going down, arms up
            else
                this.play(groundSpeed > 0.3 ? 'swim' : 'tread')
        }
        else if(moving && this.gesture?.overMoving && now < this.gesture.until)
        {
            // a throw on the move: the swing plays out, then the legs carry on
        }
        else if(moving)
        {
            this.gesture = null
            this.still = 0
            this.play(pose(playerState.isRunning && groundSpeed > 0.3 ? 'sprint' : 'walk'))
        }
        else if(this.gesture && now < this.gesture.until)
        {
            // finishing a wave or a fidget
        }
        else
        {
            this.gesture = null
            this.still += this.state.time.delta
            // After standing still a while, each character does their own habit
            const habit = profile(this.character).idle
            if(this.still > Player.IDLE_HABIT && habit && !carrying) // no fidgets with full hands
            {
                if(habit === 'sit')
                    this.play('sit') // sits until moving again
                else
                {
                    this.playOnce(habit)
                    this.still = - Math.random() * 6 // and again a while later
                }
            }
            else if(this.current !== 'sit' || this.still <= Player.IDLE_HABIT || carrying)
                this.play(pose('idle'))
        }

        // Feet keep pace with the ground: speed up the walk cycle with the actual speed
        if(this.current?.startsWith('walk'))
            this.actions[this.current].timeScale = Math.max(0.6, groundSpeed / playerState.inputSpeed) * 1.1
        if(this.current?.startsWith('sprint'))
            this.actions[this.current].timeScale = Math.max(0.8, groundSpeed / playerState.inputBoostSpeed) * 1.1
        if(this.current === 'swim')
            this.actions.swim.timeScale = Math.max(0.7, groundSpeed / Math.max(0.1, playerState.inputSpeed))
        // swimming along: the body tips forward round the waist to lie along the water (head and
        // shoulders out), and rights itself to tread water or step out
        // head down to dive, head up to rise, flat along the surface otherwise
        const vy = playerState.verticalSpeed ?? 0
        const lying = this.current !== 'swim' ? 0 : vy < -0.4 ? Swim.DIVE : vy > 0.4 && playerState.underwater ? Swim.RISE : Swim.TILT
        this.tilt += (lying - this.tilt) * Math.min(1, this.state.time.delta * 6)
        this.model.rotation.x = this.tilt
        this.model.position.y = this.modelBase * Math.cos(this.tilt) + Math.min(1, this.tilt / Swim.TILT) * (playerState.underwater ? 0 : Swim.LIFT)
        this.model.position.z = this.modelBase * Math.sin(this.tilt)
        // bobbing gently while afloat
        if(playerState.swimming && !playerState.underwater)
            this.group.position.y += Math.sin(now * 2.2) * 0.05

        this.mixer.update(this.state.time.delta)
    }
}
