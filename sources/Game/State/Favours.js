import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { terrainSampler } from './campLogic.js'
import { memberOffset } from './wildlifeLogic.js'
import { LETTERS, TALK_DISTANCE, residentsFor, planFavour, startProgress, stepProgress } from './favoursLogic.js'
import { packProgress, unpackProgress } from './saveLogic.js'

/**
 * The favours: where each character lives, which favours the player has taken on, how they are
 * going, and who has finished and moved to camp. What has been finished is remembered per seed.
 *
 * Events: 'accept' (letter), 'complete' (letter, plan), 'fail' (letter, plan), 'progress' (letter),
 * 'arrive' (letter) when someone who finished a favour reaches their seat at camp.
 */
export default class Favours
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.time = this.state.time
        this.seed = `${this.game.seed}`
        this.storageKey = `echo-valley:favours:${this.seed}`

        const camp = this.state.camp
        const elevation = terrainSampler(this.seed)
        this.residents = residentsFor(this.seed, camp, elevation)
        this.plans = {}
        for(const letter of LETTERS)
            this.plans[letter] = planFavour(this.seed, this.residents[letter], camp, elevation)

        this.events = new EventsEmitter()
        this.atCamp = [] // letters, in the order they arrived
        this.active = {} // letter -> progress
        this.load()
        this.arrived = new Set(this.atCamp) // those already at camp when the game starts are there

        this.lastBumped = null
        this.lastSunY = this.state.sun.position.y
        this.listen()
    }

    load()
    {
        try
        {
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}')
            this.atCamp = (saved.atCamp ?? []).filter((letter) => LETTERS.includes(letter))
            // how each favour is going: { letter: progress } (an older save kept only the letters)
            const active = Array.isArray(saved.active) ? Object.fromEntries(saved.active.map((letter) => [letter, null])) : saved.active ?? {}
            for(const [letter, progress] of Object.entries(active))
                if(LETTERS.includes(letter) && !this.atCamp.includes(letter))
                    this.active[letter] = unpackProgress(progress, this.plans[letter], this.time.elapsed)
        }
        catch {}
    }

    save()
    {
        try
        {
            const active = Object.fromEntries(Object.entries(this.active).map(([letter, progress]) => [letter, packProgress(progress)]))
            localStorage.setItem(this.storageKey, JSON.stringify({ atCamp: this.atCamp, active }))
        }
        catch {}
    }

    /** 'new', 'active', 'failed' or 'camp'. */
    status(letter)
    {
        if(this.atCamp.includes(letter))
            return 'camp'
        const progress = this.active[letter]
        if(!progress)
            return 'new'
        return progress.failed ? 'failed' : 'active'
    }

    /** Everyone except the character being played: you cannot do yourself a favour. */
    get others()
    {
        return LETTERS.filter((letter) => letter !== this.state.player.character)
    }

    get campCount()
    {
        return this.atCamp.filter((letter) => letter !== this.state.player.character).length
    }

    /** Take on a favour (or try a failed one again). */
    accept(letter)
    {
        if(this.status(letter) === 'camp')
            return
        this.active[letter] = startProgress(this.plans[letter], this.time.elapsed)
        this.save()
        this.events.emit('accept', letter)
    }

    giveUp(letter)
    {
        delete this.active[letter]
        this.save()
    }

    /** The resident close enough to talk to, or null. */
    nearestResident()
    {
        const [px, , pz] = this.state.player.position.current
        let best = null
        for(const person of this.state.wanderers.people.values())
        {
            if(!person.resident)
                continue
            const d = Math.hypot(person.x - px, person.z - pz)
            if(d < TALK_DISTANCE && (!best || d < best.d))
                best = { person, d }
        }
        return best?.person ?? null
    }

    listen()
    {
        const night = () => this.state.sun.position.y < -0.05
        this.state.collectibles.events.on('echo', (count, echo) => this.feed({ type: 'echo', high: !!echo.high, night: night() }))
        this.state.collectibles.events.on('power', (kind) => this.feed({ type: 'power', kind }))
        this.state.wanderers.events.on('greet', (person) => this.feed({ type: 'greet', who: person.resident ? person.character : person.id }))
    }

    feed(event)
    {
        for(const [letter, progress] of Object.entries(this.active))
        {
            if(progress.done || progress.failed)
                continue
            const before = progress.count
            stepProgress(progress, this.plans[letter], event)
            if(progress.done)
                this.complete(letter)
            else if(progress.failed)
            {
                this.save()
                this.events.emit('fail', letter, this.plans[letter])
            }
            else if(progress.count !== before)
            {
                this.save()
                this.events.emit('progress', letter)
            }
        }
    }

    complete(letter)
    {
        delete this.active[letter]
        if(!this.atCamp.includes(letter))
            this.atCamp.push(letter)
        this.save()
        this.state.wanderers.sendToCamp(letter)
        this.events.emit('complete', letter, this.plans[letter])
    }

    /** Someone has reached their seat at camp. */
    arrive(letter)
    {
        if(this.arrived.has(letter) || !this.atCamp.includes(letter))
            return
        this.arrived.add(letter)
        this.events.emit('arrive', letter)
    }

    /** How close the player is to each kind of animal that is not running away. */
    calmNear(px, pz)
    {
        const out = {}
        for(const herd of this.state.wildlife.herds.values())
        {
            if(herd.mode === 'flee' || herd.panic > 0)
                continue
            for(let m = 0; m < (herd.species === 'bird' ? 1 : herd.size); m++)
            {
                const offset = memberOffset(herd, m)
                const d = Math.hypot(herd.x + offset.x - px, herd.z + offset.z - pz)
                if(!(d >= out[herd.species]))
                    out[herd.species] = d
            }
        }
        return out
    }

    update()
    {
        const dt = Math.min(this.time.delta, 0.1)
        const player = this.state.player
        const [px, , pz] = player.position.current

        // bumping into someone new
        const bumped = typeof player.bumped === 'object' ? player.bumped : null
        if(bumped && bumped !== this.lastBumped)
            this.feed({ type: 'bump', who: bumped.id ?? bumped, species: bumped.species })
        this.lastBumped = bumped

        if(!Object.keys(this.active).length)
            return

        const sunY = this.state.sun.position.y
        const rising = sunY > this.lastSunY
        this.lastSunY = sunY
        const ground = this.state.chunks.getElevationForPosition(px, pz)
        const spotting = Object.keys(this.active).some((letter) => ['spot', 'befriend'].includes(this.plans[letter].task.type))
        this.feed({
            type: 'tick',
            now: this.time.elapsed,
            dt,
            x: px,
            z: pz,
            airborne: player.jump.airborne,
            inWater: typeof ground === 'number' && ground < 0,
            rainy: this.state.weather.rain > 0.3,
            dawn: rising && sunY > -0.15 && sunY < 0.5,
            still: player.groundSpeed < 0.3,
            calmNear: spotting ? this.calmNear(px, pz) : {},
        })
    }
}

export { LETTERS }
