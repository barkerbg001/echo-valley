import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { toWorld } from './dojoLogic.js'
import { CHALLENGES, rivalOf, noteFor, createRivalry, noteWaiting, current, allWon, startChallenge, stepChallenge, boast, winWords } from './kageLogic.js'

/**
 * Kage and Sensei Moo's friendly rivalry (kageLogic.js). After each belt a note waits on the dojo
 * gate; reading it starts that belt's challenge, and winning it is a lesson at the dojo. Notes read
 * and challenges won go with you to every valley, like your belt.
 *
 * Events: 'note' (index, note) when one is read, 'heard', 'ready', 'start' (seconds), 'late',
 * 'star' (got, of), 'won' (index, words).
 */
export default class Kage
{
    static KEY = 'echo-valley:kage'
    static READ = 2.4 // metres from the note to read it
    static RUNNING = 6.2 // metres a second that counts as running, for sneaking
    static TELEPORT = 25 // and faster than this is a jump from place to place

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.events = new EventsEmitter()
        this.rivalry = createRivalry()
        try
        {
            const saved = JSON.parse(localStorage.getItem(Kage.KEY) ?? 'null')
            if(saved)
            {
                this.rivalry.won = Math.max(0, Math.min(CHALLENGES.length, Number(saved.won) || 0))
                this.rivalry.read = Math.max(this.rivalry.won, Math.min(CHALLENGES.length, Number(saved.read) || 0))
            }
        }
        catch {}
        this.progress = current(this.rivalry) ? startChallenge(current(this.rivalry)) : null
        this.boasts = { moo: 0, kage: 0, mooToKage: 0 }
        this.last = null // the player's last spot, for how fast they are going
        const dojo = this.state.dojo
        this.note = toWorld(dojo, 2.7, 15.4) // pinned beside the dojo gate
    }

    save()
    {
        try { localStorage.setItem(Kage.KEY, JSON.stringify(this.rivalry)) }
        catch {}
    }

    /** Your rival: 'kage', or 'moo' when you are playing Kage. */
    get rival()
    {
        return rivalOf(this.state.player.character)
    }

    /** The challenge under way, or null. */
    get challenge()
    {
        return current(this.rivalry)
    }

    get index()
    {
        return this.rivalry.won
    }

    get allWon()
    {
        return allWon(this.rivalry)
    }

    /** The note waiting on the dojo gate (its index), or -1. */
    get waiting()
    {
        return noteWaiting(this.rivalry, this.state.dojo.belt.index)
    }

    /** Close enough to the waiting note to read it. */
    nearNote()
    {
        if(this.waiting < 0)
            return false
        const [x, , z] = this.state.player.position.current
        return Math.hypot(this.note.x - x, this.note.z - z) < Kage.READ
    }

    /** Read the waiting note: its challenge starts. Returns the note. */
    readNote()
    {
        const index = this.waiting
        if(index < 0)
            return null
        this.rivalry.read = index + 1
        this.save()
        this.progress = startChallenge(CHALLENGES[index])
        const note = noteFor(index, this.rival)
        this.events.emit('note', index, note)
        return note
    }

    /** A boast about the other one, from `speaker` ('moo', 'kage' or 'mooToKage'). */
    boast(speaker)
    {
        return boast(speaker, this.rivalry, this.boasts[speaker]++)
    }

    /** Whether the rivalry has started (a note has been read). */
    get started()
    {
        return this.rivalry.read > 0
    }

    /** Where your rival is right now, or null if they are nowhere to be sneaked up on. */
    rivalSpot()
    {
        if(this.rival === 'moo')
        {
            const dojo = this.state.dojo
            return dojo.senseiHome ? dojo.sensei : null
        }
        const kage = this.state.wanderers?.people.get('res:r')
        return kage ? { x: kage.x, z: kage.z } : null
    }

    /** Where the star for the challenge under way is to be found (for the map and the pointer), or null. */
    target()
    {
        const challenge = this.challenge
        if(!challenge || !this.progress)
            return null
        const hideout = this.state.hideout
        if(challenge.type === 'race')
        {
            const key = this.progress.running ? challenge.to : challenge.from
            return key === 'falls' ? hideout.falls : this.state.dojo.gate
        }
        if(challenge.type === 'sneak')
            return this.rivalSpot() ?? (this.rival === 'moo' ? this.state.dojo.sensei : { x: this.state.favours.residents.r.homeX, z: this.state.favours.residents.r.homeZ })
        return { x: hideout.x, z: hideout.z }
    }

    update()
    {
        const challenge = this.challenge
        const [x, y, z] = this.state.player.position.current
        const dt = Math.max(1e-3, Math.min(this.state.time.delta, 0.1))
        const speed = this.last ? Math.hypot(x - this.last.x, z - this.last.z) / dt : 0
        this.last = { x, z }
        if(!challenge || !this.progress)
            return
        const hideout = this.state.hideout
        const world = {
            // (much faster than anyone runs is a jump through a secret door or a ladder, not running)
            player: { x, z, y, running: speed > Kage.RUNNING && speed < Kage.TELEPORT && !this.state.player.jump?.airborne, level: hideout.levelAt(x, z, y) },
            rival: challenge.type === 'sneak' ? this.rivalSpot() : null,
            points: { falls: hideout.falls, gate: this.state.dojo.gate },
            stars: hideout.stars,
            now: this.state.time.elapsed,
        }
        const result = stepChallenge(this.progress, challenge, world)
        if(!result)
            return
        if(result === 'won')
        {
            const index = this.rivalry.won
            this.rivalry.won++
            this.save()
            this.progress = null
            this.state.dojo.lesson('kage')
            this.events.emit('won', index, winWords(index, this.rival))
        }
        else if(result === 'start')
            this.events.emit('start', Math.round(this.progress.deadline - world.now))
        else if(result.star !== undefined)
            this.events.emit('star', this.progress.got.filter(Boolean).length, this.progress.got.length)
        else
            this.events.emit(result)
    }
}
