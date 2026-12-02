import * as THREE from 'three'
import { hovers, hoverClip, HOVER } from '@/characterProfiles.js'
import { jobOf } from '@/State/jobsLogic.js'
import { dancePlace } from '@/State/finaleLogic.js'

import View from '@/View/View.js'
import State from '@/State/State.js'

/**
 * Draws the wanderers: each is its own copy of a Blocky Character with its own animation mixer,
 * walking, standing or waving to match what it is doing. Models load once per character and are
 * shared with the player's loader.
 */
export default class Wanderers
{
    static FADE = 0.25
    // metres: the sit pose holds the thighs 0.4 m above the model's base; a log's top is 0.36 m up
    static SIT_LIFT = -0.04

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.scene = this.view.scene

        this.group = new THREE.Group()
        this.scene.add(this.group)
        this.drawn = new Map() // id -> { root, mixer, actions, current }
    }

    add(person)
    {
        const entry = { root: new THREE.Group(), mixer: null, actions: null, current: null }
        this.drawn.set(person.id, entry)
        this.group.add(entry.root)

        this.view.player.load(person.character).then((gltf) =>
        {
            if(this.drawn.get(person.id) !== entry) // left range before it loaded
                return
            const model = gltf.scene.clone(true)
            const box = new THREE.Box3().setFromObject(model)
            const scale = person.height / ((box.max.y - box.min.y) || 1)
            model.scale.setScalar(scale)
            model.position.y = - box.min.y * scale
            model.traverse((child) =>
            {
                if(child.isMesh)
                    child.frustumCulled = false
            })
            entry.root.add(model)
            entry.mixer = new THREE.AnimationMixer(model)
            entry.actions = {}
            entry.hovers = hovers(person.character)
            // flying a kite: the left arm raised high, holding the string, with a little tug now and then
            entry.actions.kite = entry.mixer.clipAction(kiteClip(model))
            for(const clip of gltf.animations)
                entry.actions[clip.name] = entry.mixer.clipAction(entry.hovers && ['walk', 'sprint'].includes(clip.name) ? hoverClip(clip) : clip)
            this.play(entry, 'idle', 0)
            // start each person at a different point in the cycle so a group does not move in step
            entry.mixer.update(person.random() * 2)
        }).catch(() => {})
    }

    remove(id)
    {
        const entry = this.drawn.get(id)
        entry.mixer?.stopAllAction()
        this.group.remove(entry.root)
        this.drawn.delete(id)
    }

    play(entry, name, fade = Wanderers.FADE)
    {
        if(entry.current === name || !entry.actions?.[name])
            return
        const next = entry.actions[name].reset().play()
        if(entry.current)
            entry.actions[entry.current].crossFadeTo(next, fade, false)
        entry.current = name
    }

    update()
    {
        const wanderers = this.state.wanderers
        const delta = this.state.time.delta
        const elapsed = this.state.time.elapsed
        const party = this.state.festival?.status === 'on'

        for(const id of [...this.drawn.keys()])
            if(!wanderers.people.has(id))
                this.remove(id)

        for(const person of wanderers.people.values())
        {
            if(!this.drawn.has(person.id))
                this.add(person)
            const entry = this.drawn.get(person.id)

            const ground = wanderers.elevation(person.x, person.z)
            entry.root.visible = typeof ground === 'number'
            if(!entry.root.visible)
                continue
            // friends at camp sit on their log by the fire, even while saying hello; at the
            // festival they take turns to jump up and cheer
            let pose = person.settled ? 'sit' : person.mode === 'greet' ? 'emote-yes' : person.moving ? 'walk' : 'idle'
            // hit by a thrown mushroom, or curious about one: a head-shake or a nod (even jumping up from the log)
            const reacting = person.reactUntil > person.clock
            if(reacting)
                pose = person.reactPose
            // at a piece the player built: sitting on the bench, tending the planter, by the lamp
            if(person.visitPose && person.settled && !reacting)
                pose = person.visitPose
            // by day, friends at camp take turns to get up and do their job for a while
            const job = person.settled && person.resident && !party && !person.visitPose ? jobOf(person.character) : null
            if(job && !reacting && this.state.sun.position.y > 0.05)
            {
                const offset = [...person.id].reduce((sum, c) => sum + c.charCodeAt(0), 0) * 3.1
                if((elapsed * 0.5 + offset) % 30 < 9)
                    pose = job.pose
            }
            if(person.settled && party)
            {
                const offset = [...person.id].reduce((sum, c) => sum + c.charCodeAt(0), 0) * 1.37
                if((elapsed * 0.8 + offset) % 5 < 1.8)
                    pose = 'emote-yes'
            }
            // a quick bend or a nod (gathering echoes, admiring the cairn) now and then, not over and
            // over: the gesture once, then a few seconds standing easy
            if((pose === 'pick-up' || pose === 'emote-yes') && (job || person.visitPose) && !reacting)
            {
                const offset = [...person.id].reduce((sum, c) => sum + c.charCodeAt(0), 0) * 0.71
                if((elapsed + offset) % 4.5 > (pose === 'pick-up' ? 1 : 0.8))
                    pose = 'idle'
            }
            // the festival's finale: everyone gets up to dance in a ring round the bonfire
            const since = party ? this.state.festival.since : -1
            if(person.settled && person.resident && since >= 0)
            {
                const dancers = this.state.favours.atCamp.filter((letter) => letter !== this.state.player.character)
                const place = dancePlace(this.state.camp, { x: person.x, z: person.z, heading: person.heading }, Math.max(0, dancers.indexOf(person.character)), dancers.length, since)
                if(place.dancing)
                {
                    const floor = wanderers.elevation(place.x, place.z)
                    entry.root.position.set(place.x, typeof floor === 'number' ? floor : ground, place.z)
                    entry.root.rotation.y = place.heading
                    if(entry.mixer)
                    {
                        this.play(entry, place.pose)
                        entry.mixer.update(delta)
                    }
                    continue
                }
            }
            // standing up to work: a step back from the log, away from the fire
            const step = job && pose === job.pose ? 0.7 : 0
            const seat = pose === 'sit' ? (person.visitPose === 'sit' ? person.visitLift : Wanderers.SIT_LIFT) : 0
            // the robots float a little off the ground, bobbing, unless sitting down
            const float = entry.hovers && pose !== 'sit' ? HOVER.lift + Math.sin(elapsed * HOVER.speed + person.x) * HOVER.bob : 0
            entry.root.position.set(person.x - Math.sin(person.heading) * step, ground + seat + float, person.z - Math.cos(person.heading) * step)
            entry.root.rotation.y = person.heading

            if(!entry.mixer)
                continue
            this.play(entry, pose)
            // the bend is quick in the model; unhurried, it reads as reaching down for something
            if(entry.current === 'pick-up')
                entry.actions['pick-up'].timeScale = 0.5
            entry.mixer.update(delta)
        }
    }
}

/** Flying a kite: the left arm up high, tugging gently; the rest standing easy. */
function kiteClip(model)
{
    const arm = model.getObjectByName('arm-left')
    const base = arm ? arm.quaternion.clone() : new THREE.Quaternion()
    const times = [0, 0.6, 1.2, 1.8, 2.4]
    const values = []
    for(const t of times)
    {
        const lift = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.78 + Math.sin(t / 2.4 * Math.PI * 2) * 0.12)
        values.push(...base.clone().multiply(lift).toArray())
    }
    return new THREE.AnimationClip('kite', 2.4, [new THREE.QuaternionKeyframeTrack('arm-left.quaternion', times, values)])
}
