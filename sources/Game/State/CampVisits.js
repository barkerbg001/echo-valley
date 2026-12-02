import Game from '@/Game.js'
import State from '@/State/State.js'

import { VISIT, seatAt, pickVisit, arriveLine, between } from './visitLogic.js'
import { sendTo } from './wanderersLogic.js'

/**
 * Friends using what the player builds (visitLogic.js): every so often, while the player is near
 * camp, a friend sitting by the fire gets up, walks to a piece near camp and uses it for a while,
 * then walks back to their seat. Nothing is saved: it is just camp life.
 *
 * Each visit: { letter, pieceId, seat, phase: 'going' | 'at' | 'back', until, home: { x, z, face } }.
 * The friend's wanderer carries `visitPose` and `visitLift` while they are at the piece.
 */
export default class CampVisits
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.visits = new Map() // letter -> visit
        this.timer = between(VISIT.every) * 0.5 // the first one fairly soon
        this.count = 0
    }

    person(letter)
    {
        return this.state.wanderers.people.get(`res:${letter}`)
    }

    /** Send a visiting friend back to their seat by the fire. */
    goHome(visit, person)
    {
        visit.phase = 'back'
        person.visitPose = null
        person.visitLift = null
        sendTo(person, visit.home)
    }

    update()
    {
        if(this.state.time.paused)
            return
        const dt = Math.min(this.state.time.delta, 0.1)
        const now = this.state.time.elapsed
        const camp = this.state.camp
        const built = this.state.builds.built
        const festival = this.state.festival?.status
        const party = festival === 'on' || festival === 'ready'

        for(const [letter, visit] of this.visits)
        {
            const person = this.person(letter)
            if(!person)
            {
                this.visits.delete(letter) // out of range: they'll be back at their seat next time
                continue
            }
            const piece = built.find((p) => p.id === visit.pieceId)
            if(visit.phase !== 'back' && (!piece || party))
            {
                this.goHome(visit, person) // taken apart, or the festival is starting
                continue
            }
            if(visit.phase === 'going' && person.settled && !person.goal)
            {
                const seat = seatAt(piece, visit.seat)
                visit.phase = 'at'
                visit.until = now + between(VISIT.stay)
                person.visitPose = seat.pose
                person.visitLift = seat.lift
                const [px, , pz] = this.state.player.position.current
                if(Math.hypot(person.x - px, person.z - pz) < VISIT.talk && Math.random() < 0.6)
                    this.state.corners.events.emit('react', person, 'near', arriveLine(piece.piece, this.count))
            }
            else if(visit.phase === 'at' && now > visit.until)
                this.goHome(visit, person)
            else if(visit.phase === 'back' && person.settled && !person.goal)
                this.visits.delete(letter)
        }

        // someone new sets off?
        this.timer -= dt
        if(this.timer > 0)
            return
        this.timer = between(VISIT.every)
        const [px, , pz] = this.state.player.position.current
        if(party || this.visits.size >= VISIT.most || Math.hypot(px - camp.x, pz - camp.z) > VISIT.watch)
            return
        const near = built.filter((p) => Math.hypot(p.x - camp.x, p.z - camp.z) < VISIT.reach)
        if(!near.length)
            return
        const free = []
        for(const person of this.state.wanderers.people.values())
            if(person.resident && person.settled && !person.goal && person.mode !== 'greet' && !this.visits.has(person.character)
                && person.character !== this.state.player.character)
                free.push(person.character)
        const taken = new Set([...this.visits.values()].filter((v) => v.phase !== 'back').map((v) => `${v.pieceId}#${v.seat}`))
        const night = this.state.sun.position.y < -0.05
        const pick = pickVisit(near, free, taken, night)
        if(!pick)
            return
        const person = this.person(pick.letter)
        const seat = seatAt(pick.piece, pick.seat)
        this.visits.set(pick.letter, {
            letter: pick.letter,
            pieceId: pick.piece.id,
            seat: pick.seat,
            phase: 'going',
            until: 0,
            home: { x: person.x, z: person.z, face: person.face ?? person.heading },
        })
        this.count++
        sendTo(person, { x: seat.x, z: seat.z, face: seat.face })
    }
}
