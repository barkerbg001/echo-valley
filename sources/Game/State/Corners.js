import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

import { LETTERS } from '@/characterProfiles.js'
import { terrainSampler } from './campLogic.js'
import { CORNER, THINGS, corner, thingsAround, starterThings, findCorners, tastesFor, claims, dropSpot } from './cornersLogic.js'
import { THROW, canThrow, launch, stepFlight } from './throwLogic.js'
import { REACT, whoReacts, reactionLine, reactionPose } from './reactionLogic.js'
import { SLOTS, emptyInventory, hasRoom, addThing, held, takeHeld, select, cycle, readInventory } from './inventoryLogic.js'

/**
 * Camp corners (cornersLogic.js): the found things lying about, the one the player carries, the
 * ones set down, the corners they make at camp, and the friends who claim the corner they wanted.
 * Found things go in the hotbar (inventoryLogic.js): walking over one tucks it in, and Q picks up
 * one set down (with empty hands). The selected slot is what the player holds: Q sets one down, R
 * throws a mushroom (throwLogic.js), which lands to be picked up again and startles animals. The
 * wheel or 1-5 choose the slot. All of it is kept
 * per seed; the Corner Journal (every kind of corner ever made) is kept for every valley.
 *
 * Events: 'pick' (thing), 'drop' (thing), 'wet' (can't set it down in water), 'full' (no room),
 * 'select' (index),
 * 'made' (corner, first: new to the journal), 'claim' (letter, corner),
 * 'windup' (thing: the arm swings back), 'throw' (thing: let go), 'bounce' (flight), 'land' (thing, startled: herds frightened), 'splash' (thing),
 * 'react' (person, kind: 'bonk' | 'near', line): a friend hit by it, or close to where it landed.
 */
export default class Corners
{
    static REACH = 1.7 // metres to pick something up
    static COLLECT = 1.1 // metres: walking this close to a found thing picks it up
    static RANGE = 70 // metres: found things this close are looked at
    static REFRESH = 0.5
    static JOURNAL_KEY = 'echo-valley:corner-journal'

    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.storageKey = `echo-valley:corners:${this.game.seed}`
        this.events = new EventsEmitter()
        this.elevation = terrainSampler(this.game.seed)
        this.camp = this.state.camp
        this.starters = starterThings(this.camp, this.elevation)
        this.tastes = tastesFor(this.game.seed, LETTERS)

        this.taken = new Set()
        this.placed = [] // [{ id, kind, x, z, turn }]
        this.inventory = emptyInventory() // the hotbar; the selected slot's top thing is `carrying`
        this.flying = null // a thrown thing in the air: { id, kind, x, y, z, vx, vy, vz, spin, bounced, age }
        this.winding = 0 // seconds left of the swing before the carried thing is let go
        this.claimed = {} // letter -> corner key
        this.load()
        this.journal = new Set()
        try
        {
            const list = JSON.parse(localStorage.getItem(Corners.JOURNAL_KEY) ?? '[]')
            if(Array.isArray(list))
                list.filter((key) => corner(key)).forEach((key) => this.journal.add(key))
        }
        catch {}

        this.loose = [] // found things near the player, not yet taken
        this.nearest = null // the thing Q would pick up now
        this.sinceRefresh = Infinity
        this.sinceClaims = 0
        this.corners = []
        this.recount(false)
        this.state.controls.events.on('carryDown', () => this.act())
        this.state.controls.events.on('throwDown', () => this.throw())
        // out of breath under the water, a stone slips from your hands and settles on the bottom
        this.state.player.events.on('letGo', () => this.letGo())
        this.state.controls.events.on('hotbar', (step) => this.choose(cycle, step))
        for(let i = 0; i < SLOTS; i++)
            this.state.controls.events.on(`slot${i + 1}Down`, () => this.choose(select, i))
    }

    /** What the player holds now: the top of the selected stack ({ id, kind, turn }), or null. */
    get carrying()
    {
        const thing = held(this.inventory)
        return thing && { ...thing, turn: 0 }
    }

    /** null: the held thing leaves the hotbar (set down, thrown); a thing: it goes in, and is held. */
    set carrying(thing)
    {
        if(!thing)
            takeHeld(this.inventory)
        else
        {
            const index = addThing(this.inventory, thing)
            if(index >= 0)
                select(this.inventory, index)
        }
    }

    /** Change the selected slot (not in the middle of a throw). */
    choose(how, value)
    {
        if(this.state.time.paused || this.winding)
            return
        const before = this.inventory.selected
        how(this.inventory, value)
        if(this.inventory.selected !== before)
        {
            this.save()
            this.events.emit('select', this.inventory.selected)
        }
    }

    load()
    {
        try
        {
            const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? 'null')
            if(!saved || typeof saved !== 'object')
                return
            const isThing = (t) => t && typeof t.id === 'string' && THINGS[t.kind] && Number.isFinite(t.x) && Number.isFinite(t.z)
            if(Array.isArray(saved.taken))
                saved.taken.filter((id) => typeof id === 'string').forEach((id) => this.taken.add(id))
            if(Array.isArray(saved.placed))
                this.placed = saved.placed.filter(isThing).map(({ id, kind, x, z, turn }) => ({ id, kind, x, z, turn: Number.isFinite(turn) ? turn : 0 }))
            // the hotbar (older saves carried a single thing: it goes in the first slot)
            this.inventory = readInventory(saved.inventory, (kind) => !!THINGS[kind], saved.carrying)
            if(saved.claimed && typeof saved.claimed === 'object')
                for(const [letter, key] of Object.entries(saved.claimed))
                    if(LETTERS.includes(letter) && corner(key))
                        this.claimed[letter] = key
        }
        catch {}
    }

    save()
    {
        try
        {
            // something in the air when the valley is left is back in the hotbar next time
            const inventory = { selected: this.inventory.selected, slots: this.inventory.slots.map((slot) => slot && { kind: slot.kind, ids: [...slot.ids] }) }
            if(this.flying)
                addThing(inventory, this.flying)
            localStorage.setItem(this.storageKey, JSON.stringify({ taken: [...this.taken], placed: this.placed, inventory, claimed: this.claimed }))
            localStorage.setItem(Corners.JOURNAL_KEY, JSON.stringify([...this.journal]))
        }
        catch {}
    }

    /** The friends at camp now (the player's own character aside). */
    get crew()
    {
        return [...this.state.favours.arrived].filter((letter) => letter !== this.state.player.character)
    }

    /** Where the carried thing would land now. */
    get dropAt()
    {
        const [x, , z] = this.state.player.position.current
        return dropSpot(x, z, this.state.player.rotation)
    }

    atCamp(thing)
    {
        return Math.hypot(thing.x - this.camp.x, thing.z - this.camp.z) <= CORNER.zone
    }

    /** Pick up the nearest thing, or set down the one carried. */
    act()
    {
        if(this.state.time.paused || this.state.player.jump.airborne || this.state.builds?.mode)
            return
        // empty hands beside a built piece (closer than any loose thing): take it apart
        const piece = !this.carrying ? this.state.builds?.near : null
        if(piece)
        {
            const [px, , pz] = this.state.player.position.current
            const d = (t) => Math.hypot(t.x - px, t.z - pz)
            if(!this.nearest || d(piece) <= d(this.nearest))
            {
                this.state.builds.takeApart(piece)
                return
            }
        }
        if(this.carrying)
        {
            const spot = this.dropAt
            const ground = this.state.chunks.getElevationForPosition(spot.x, spot.z)
            // in the water you can't set things down, unless you're down on the bottom with them
            if(typeof ground !== 'number' || (ground < 0.15 && !this.state.player.underwater))
            {
                this.events.emit('wet', this.carrying)
                return
            }
            const thing = { id: this.carrying.id, kind: this.carrying.kind, x: spot.x, z: spot.z, turn: this.state.player.rotation }
            this.placed.push(thing)
            this.carrying = null
            this.save()
            this.events.emit('drop', thing)
            this.recount(true)
            return
        }
        const thing = this.nearest
        if(!thing)
            return
        this.collect(thing)
    }

    /** Put a found thing (or one set down) into the hotbar. */
    collect(thing)
    {
        if(!hasRoom(this.inventory, thing.kind))
        {
            this.events.emit('full', thing)
            return false
        }
        const was = this.placed.indexOf(thing)
        if(was >= 0)
            this.placed.splice(was, 1)
        else
            this.taken.add(thing.id)
        const empty = !held(this.inventory)
        const index = addThing(this.inventory, thing)
        if(empty) // empty hands: hold what was just picked up
            select(this.inventory, index)
        this.loose = this.loose.filter((t) => t.id !== thing.id)
        this.nearest = null
        this.save()
        this.events.emit('pick', thing, empty) // empty: it went straight into empty hands
        this.recount(true)
        return true
    }

    /** The held thing slips from the player's hands and settles on the lake bed, where they are. */
    letGo()
    {
        const held = this.carrying
        if(!held)
            return
        const [x, , z] = this.state.player.position.current
        const thing = { id: held.id, kind: held.kind, x, z, turn: this.state.player.rotation }
        this.carrying = null
        this.placed.push(thing)
        this.save()
        this.events.emit('sank', thing)
    }

    /** Can the carried thing be thrown now? */
    get canThrowNow()
    {
        return !!this.carrying && canThrow(this.carrying.kind) && !this.flying && !this.winding
    }

    /** Throw the carried mushroom ahead, in an arc: the arm swings, and a moment later lets go. */
    throw()
    {
        if(this.state.time.paused || !this.canThrowNow || this.state.builds?.mode)
            return
        this.winding = THROW.windup
        this.events.emit('windup', this.carrying)
    }

    /** Let go of the carried thing, from where the player is now and the way they face now. */
    release()
    {
        this.winding = 0
        if(!this.carrying)
            return
        const player = this.state.player
        const [x, y, z] = player.position.current
        this.flying = { id: this.carrying.id, kind: this.carrying.kind, ...launch(x, y, z, player.rotation, player.groundSpeed) }
        const thing = this.carrying
        this.carrying = null
        this.events.emit('throw', thing)
    }

    /** A thrown thing has come to rest: on dry ground it lies there; in water it is gone. */
    land()
    {
        const flight = this.flying
        this.flying = null
        const ground = this.state.chunks.getElevationForPosition(flight.x, flight.z)
        const thing = { id: flight.id, kind: flight.kind, x: flight.x, z: flight.z, turn: flight.spin % (Math.PI * 2) }
        if(typeof ground === 'number' && ground < 0.15)
        {
            this.save()
            this.events.emit('splash', thing)
            return
        }
        this.placed.push(thing)
        this.save()
        if(!flight.reacted)
            this.react(thing, false)
        let startled = 0
        for(const herd of this.state.wildlife.herds.values())
            if(Math.hypot(herd.x - thing.x, herd.z - thing.z) < THROW.startle)
            {
                herd.panic = Math.max(herd.panic ?? 0, THROW.fright)
                startled++
            }
        this.events.emit('land', thing, startled)
        this.recount(true)
    }

    /**
     * A friend reacts to a thrown thing coming down at (x, z) (reactionLogic.js): bonked, or curious.
     * `bonksOnly` (its bounce) only counts a direct hit. Returns whether anyone reacted.
     */
    react(at, bonksOnly)
    {
        const people = [...(this.state.wanderers?.people.values() ?? [])]
            .filter((person) => person.character && person.clock - (person.lastReact ?? -Infinity) > REACT.cooldown)
        const found = whoReacts(people, at.x, at.z)
        if(!found || (bonksOnly && found.kind !== 'bonk'))
            return false
        const { person, kind } = found
        const again = kind === 'bonk' && person.clock - (person.lastBonk ?? -Infinity) < REACT.memory
        if(kind === 'bonk')
            person.lastBonk = person.clock
        person.lastReact = person.clock
        // they stop, turn to the thrower and strike a pose (the greeting's turn, with its own pose)
        person.mode = 'greet'
        person.timer = REACT.time
        person.lastGreet = person.clock
        person.reactPose = reactionPose(kind)
        person.reactUntil = person.clock + REACT.time
        this.events.emit('react', person, kind, reactionLine(person.character, kind, again))
        return true
    }

    /** Work out the corners at camp again; `tell` says whether a newly made one is news. */
    recount(tell)
    {
        const before = new Set(this.corners.map((c) => `${c.key}@${c.things[0]}`))
        this.corners = findCorners(this.placed.filter((thing) => this.atCamp(thing)))
        let changed = false
        for(const made of this.corners)
        {
            const first = !this.journal.has(made.key)
            if(first)
            {
                this.journal.add(made.key)
                changed = true
            }
            if(tell && !before.has(`${made.key}@${made.things[0]}`))
                this.events.emit('made', made, first)
        }
        if(changed)
            this.save()
        this.checkClaims()
    }

    checkClaims()
    {
        const found = claims(this.corners, this.tastes, this.crew, this.claimed)
        for(const { letter, corner: made } of found)
        {
            this.claimed[letter] = made.key
            this.events.emit('claim', letter, made) // told first, then the echoes arrive
            const collectibles = this.state.collectibles
            for(let i = 0; i < CORNER.reward; i++)
                collectibles.collected.add(`corner:${letter}:${i}`)
            collectibles.save()
            collectibles.events.emit('bundle', collectibles.count, CORNER.reward)
            this.save()
        }
    }

    /** The corner a friend has claimed, if it (or at least its group of things) still stands. */
    cornerOf(letter)
    {
        const key = this.claimed[letter]
        if(!key)
            return null
        // the same corner, or the same group with something else now beside it
        return this.corners.find((c) => c.key === key) ?? this.corners.find((c) => c.base === corner(key).base) ?? null
    }

    update()
    {
        if(this.winding && !this.state.time.paused)
        {
            this.winding = Math.max(0, this.winding - this.state.time.delta)
            if(!this.winding)
                this.release()
        }
        if(this.flying && !this.state.time.paused)
        {
            const result = stepFlight(this.flying, this.state.time.delta, (fx, fz) => this.state.chunks.getElevationForPosition(fx, fz))
            if(result === 'bounced')
            {
                // it may come down on someone before it hops on
                if(this.react(this.flying, true))
                    this.flying.reacted = true
                this.events.emit('bounce', this.flying)
            }
            else if(result === 'landed')
                this.land()
        }
        const [x, , z] = this.state.player.position.current
        this.sinceRefresh += this.state.time.delta
        if(this.sinceRefresh >= Corners.REFRESH)
        {
            this.sinceRefresh = 0
            const near = [...thingsAround(this.game.seed, this.camp, x, z, Corners.RANGE, this.elevation), ...this.starters]
            this.loose = near.filter((thing) => !this.taken.has(thing.id) && (!this.carrying || this.carrying.id !== thing.id))
        }
        // friends who come home later may find their corner already there
        this.sinceClaims += this.state.time.delta
        if(this.sinceClaims > 1)
        {
            this.sinceClaims = 0
            this.checkClaims()
        }

        // walking over a found thing tucks it into the hotbar (things set down wait for Q)
        if(!this.state.time.paused)
            for(const thing of this.loose)
                if(Math.hypot(thing.x - x, thing.z - z) < Corners.COLLECT)
                {
                    if(!hasRoom(this.inventory, thing.kind))
                    {
                        if(!this.toldFull)
                            this.events.emit('full', thing)
                        this.toldFull = true
                        continue
                    }
                    this.collect(thing)
                    break // one a frame
                }
                else
                    this.toldFull = this.toldFull && Math.hypot(thing.x - x, thing.z - z) < Corners.REACH

        this.nearest = null
        if(this.carrying)
            return
        let best = Corners.REACH
        for(const thing of [...this.loose, ...this.placed])
        {
            const d = Math.hypot(thing.x - x, thing.z - z)
            if(d < best)
            {
                best = d
                this.nearest = thing
            }
        }
    }
}
