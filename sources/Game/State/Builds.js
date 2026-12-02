import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { THINGS } from './cornersLogic.js'
import { PIECES, BUILD, canAfford, spend, roomFor, buildSpot, placeProblem, nearestPiece, builtLine, readBuilt } from './buildLogic.js'
import { addThing } from './inventoryLogic.js'
import { REACT } from './reactionLogic.js'

/**
 * Camp pieces the player builds from the hotbar (buildLogic.js). `mode` is the piece being placed
 * ({ piece, turn }) while build mode is open, or null: then Q puts it down where the see-through
 * one shows and R turns it. Outside build mode, with empty hands, Q beside a piece takes it apart.
 * Kept per seed.
 *
 * Events: 'mode' (mode), 'built' (piece, first), 'blocked' (reason), 'short' (piece),
 * 'apart' (piece), 'full' (piece: no room in the hotbar to take it apart).
 */
export default class Builds
{
    static FRIEND_REACH = 25 // metres: a friend this close comments on a new piece

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:builds:${this.game.seed}`
        this.events = new EventsEmitter()
        this.built = []
        this.mode = null
        this.near = null // the piece Q would take apart now
        this.load()

        const controls = this.state.controls.events
        controls.on('carryDown', () => this.mode && this.place())
        controls.on('throwDown', () => this.mode && this.rotate())
    }

    load()
    {
        try { this.built = readBuilt(JSON.parse(localStorage.getItem(this.storageKey) ?? 'null'), (kind) => !!THINGS[kind]) }
        catch { this.built = [] }
    }

    save()
    {
        try { localStorage.setItem(this.storageKey, JSON.stringify(this.built)) }
        catch {}
    }

    get inventory()
    {
        return this.state.corners.inventory
    }

    /** The bodies the player can't walk through (benches, fences, lamps...), for collisions. */
    get solid()
    {
        return this.built.filter((p) => PIECES[p.piece].solid).map((p) => ({ x: p.x, z: p.z, radius: PIECES[p.piece].radius, height: PIECES[p.piece].height, who: 'piece' }))
    }

    /** Start placing a piece (build mode), or change which one. */
    enter(piece)
    {
        if(!PIECES[piece])
            return
        this.mode = { piece, turn: this.mode?.turn ?? 0 }
        this.events.emit('mode', this.mode)
    }

    leave()
    {
        if(!this.mode)
            return
        this.mode = null
        this.events.emit('mode', null)
    }

    rotate()
    {
        if(this.mode && !this.state.time.paused)
            this.mode.turn = (this.mode.turn + BUILD.turn) % (Math.PI * 2)
    }

    /** Where the piece being placed would go now: { x, z, turn, problem }. */
    get preview()
    {
        if(!this.mode)
            return null
        const player = this.state.player
        const [x, , z] = player.position.current
        const spot = buildSpot(x, z, player.rotation)
        const ground = (px, pz) => this.state.chunks.getElevationForPosition(px, pz)
        let problem = placeProblem(this.mode.piece, spot.x, spot.z, ground, this.built, this.state.camp)
        if(!problem && !canAfford(this.inventory, this.mode.piece))
            problem = 'Not enough in your hotbar'
        return { x: spot.x, z: spot.z, turn: player.rotation + this.mode.turn, problem }
    }

    /** Put the piece down where the preview shows, paying for it from the hotbar. */
    place()
    {
        if(this.state.time.paused || this.state.player.jump.airborne)
            return
        const at = this.preview
        if(!at)
            return
        const piece = this.mode.piece
        if(at.problem)
        {
            this.events.emit(at.problem === 'Not enough in your hotbar' ? 'short' : 'blocked', at.problem === 'Not enough in your hotbar' ? piece : at.problem)
            return
        }
        const made = spend(this.inventory, piece)
        if(!made)
        {
            this.events.emit('short', piece)
            return
        }
        const collectibles = this.state.collectibles
        const first = ![...collectibles.collected].some((key) => key.startsWith(`build:${piece}:`))
        const built = { id: `build:${piece}:${Date.now().toString(36)}:${this.built.length}`, piece, x: at.x, z: at.z, turn: at.turn, made }
        this.built.push(built)
        this.save()
        this.state.corners.save()
        if(first)
        {
            for(let i = 0; i < BUILD.reward; i++)
                collectibles.collected.add(`build:${piece}:${i}`)
            collectibles.save()
            collectibles.events.emit('bundle', collectibles.count, BUILD.reward)
        }
        this.events.emit('built', built, first)
        this.cheer(built)
        // carry on placing while there's enough for another
        if(!canAfford(this.inventory, piece))
            this.leave()
    }

    /** Take a piece apart, its things back into the hotbar. */
    takeApart(piece)
    {
        if(!roomFor(this.inventory, piece.made))
        {
            this.events.emit('full', piece)
            return false
        }
        for(const thing of piece.made)
            addThing(this.inventory, thing)
        this.built = this.built.filter((p) => p !== piece)
        this.save()
        this.state.corners.save()
        this.events.emit('apart', piece)
        return true
    }

    /** The nearest friend has a word about a new piece (through the camp corners' reaction bubble). */
    cheer(built)
    {
        let best = null
        let bestD = Builds.FRIEND_REACH
        for(const person of this.state.wanderers?.people.values() ?? [])
        {
            const d = Math.hypot(person.x - built.x, person.z - built.z)
            if(person.character && d < bestD)
            {
                best = person
                bestD = d
            }
        }
        if(!best)
            return
        best.mode = 'greet'
        best.timer = REACT.time
        best.lastGreet = best.clock
        best.lastReact = best.clock
        best.reactPose = 'emote-yes'
        best.reactUntil = best.clock + REACT.time
        this.state.corners.events.emit('react', best, 'near', builtLine(built.piece, this.built.length))
    }

    update()
    {
        this.near = null
        if(this.mode || this.state.corners.carrying)
            return
        const [x, , z] = this.state.player.position.current
        this.near = nearestPiece(this.built, x, z)
    }
}
