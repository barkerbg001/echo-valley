import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import Game from '@/Game.js'
import View from '@/View/View.js'
import State from '@/State/State.js'
import { flipAngle } from '@/State/jumpLogic.js'
import { profile } from '@/characterProfiles.js'

/**
 * The player: one of Kenney's Blocky Characters (CC0, public/characters/), animated by how it
 * moves: idle when standing, walking, running; a forward flip on the double jump.
 */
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
        for(const clip of gltf.animations)
            this.actions[clip.name] = this.mixer.clipAction(clip)
        // carrying something: standing, walking and running keep their legs and head, with the
        // arms held out in front (the holding pose), so the thing sits in the character's hands
        const hold = gltf.animations.find((clip) => clip.name === 'holding-both')
        for(const name of hold ? ['idle', 'walk', 'sprint'] : [])
        {
            const base = gltf.animations.find((clip) => clip.name === name)
            if(!base)
                continue
            const tracks = [...base.tracks.filter((track) => !track.name.startsWith('arm-')), ...hold.tracks.map((track) => track.clone())]
            this.actions[`${name}+carry`] = this.mixer.clipAction(new THREE.AnimationClip(`${name}+carry`, base.duration, tracks))
        }
        this.current = null
        this.still = 0 // seconds standing still
        this.gesture = null // { name, until } a one-off animation playing now
        this.play('idle', 0)

        this.pivot.add(this.model)
        this.character = letter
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
            // swimming: a slow paddle (the run's arm pumping, unhurried) or treading water
            this.gesture = null
            this.still = 0
            this.play(groundSpeed > 0.3 ? 'sprint' : 'idle')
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
            this.actions[this.current].timeScale = playerState.swimming ? 0.55 : Math.max(0.8, groundSpeed / playerState.inputBoostSpeed) * 1.1
        // bobbing gently while afloat
        if(playerState.swimming)
            this.group.position.y += Math.sin(now * 2.2) * 0.05

        this.mixer.update(this.state.time.delta)
    }
}
