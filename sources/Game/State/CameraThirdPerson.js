import { vec3, quat2, mat4 } from 'gl-matrix'

import State from '@/State/State.js'
import { ORBIT, createOrbit, stepOrbit, follow, damp } from './cameraLogic.js'
import { roomBehind } from './caveLogic.js'

/**
 * The camera behind the player. Dragging (or a locked pointer) turns it; it turns smoothly, glides
 * on a little after a flick and eases into its limits (cameraLogic.js). The wheel or a pinch zooms.
 * It follows the player softly and rises smoothly over hills rather than popping up through them.
 */
export default class CameraThirdPerson
{
    constructor(player)
    {
        this.state = State.getInstance()
        this.viewport = this.state.viewport
        this.controls = this.state.controls

        this.player = player

        this.active = false
        this.gameUp = vec3.fromValues(0, 1, 0)
        this.position = vec3.create()
        this.quaternion = quat2.create()
        this.orbit = createOrbit(-Math.PI * 0.25, Math.PI * 0.38, ORBIT.distance)
        this.aboveOffset = 1.6
        this.focus = null
        this.lift = 0
        this.options = { sensitivity: 1, invert: false, calm: false } // set from the pause menu's settings
    }

    /** Where the camera looks round from: setting it turns it there at once (loading a place, say). */
    get theta()
    {
        return this.orbit.theta
    }

    set theta(value)
    {
        this.orbit.theta = this.orbit.targetTheta = value
        this.orbit.velocity.theta = 0
    }

    get phi()
    {
        return this.orbit.phi
    }

    set phi(value)
    {
        this.orbit.phi = this.orbit.targetPhi = value
        this.orbit.velocity.phi = 0
    }

    get distance()
    {
        return this.orbit.distance
    }

    set distance(value)
    {
        this.orbit.distance = this.orbit.targetDistance = value
    }

    activate()
    {
        this.active = true
        this.focus = null // pick up from wherever the player is now
    }

    deactivate()
    {
        this.active = false
    }

    update()
    {
        if(!this.active)
            return
        const dt = this.state.time.delta
        const pointer = this.controls.pointer
        const locked = this.viewport.pointerLock.active

        stepOrbit(this.orbit, {
            drag: { x: pointer.delta.x, y: pointer.delta.y, touch: pointer.touch, held: pointer.down || locked || pointer.follow },
            zoom: pointer.zoom,
            invert: this.options.invert,
            sensitivity: this.options.sensitivity,
            calm: this.options.calm,
        }, dt)

        // the point looked at: just above the player's head, followed softly
        const player = this.player.position.current
        const to = [player[0], player[1] + this.aboveOffset, player[2]]
        if(!this.focus)
            this.focus = [...to]
        follow(this.focus, to, dt, ORBIT, this.options.calm)

        // portrait screens see less to the sides, so the camera stands further back
        const aspect = this.viewport.width / this.viewport.height
        let distance = this.orbit.distance * (aspect < 1 ? Math.min(1.6, 1 / Math.sqrt(aspect)) : 1)
        const { theta, phi } = this.orbit
        // inside Grut's cave the camera tucks in, so it sees the den rather than the outside of the wall
        const cave = this.state.cave
        let limit = 1e4
        const room = cave ? roomBehind(cave, this.focus, Math.sin(theta), Math.cos(theta)) : Infinity
        if(room !== Infinity)
        {
            // within the wall sideways, and under the roof
            limit = room / Math.max(0.2, Math.sin(phi))
            const headroom = cave.y + cave.height - 0.6 - (this.focus[1] - this.aboveOffset)
            if(Math.cos(phi) > 0.05)
                limit = Math.min(limit, headroom / Math.cos(phi))
            limit = Math.max(1.5, limit)
        }
        // eased both ways, so walking in or out of the cave never makes the camera jump
        const reach = Math.min(limit, distance)
        this.squeeze = damp(this.squeeze ?? reach, reach, 8, Math.min(dt, 0.1))
        distance = this.squeeze
        const sinPhiRadius = Math.sin(phi) * distance
        vec3.set(
            this.position,
            this.focus[0] + sinPhiRadius * Math.sin(theta),
            this.focus[1] - this.aboveOffset + Math.cos(phi) * distance,
            this.focus[2] + sinPhiRadius * Math.cos(theta),
        )

        // keep above the ground: rise smoothly over a hill behind the player, checking halfway too
        const chunks = this.state.chunks
        let need = 0
        for(const t of [1, 0.6])
        {
            const x = this.focus[0] + (this.position[0] - this.focus[0]) * t
            const z = this.focus[2] + (this.position[2] - this.focus[2]) * t
            const terrain = chunks.getElevationForPosition(x, z)
            const ground = typeof terrain === 'number' ? Math.max(terrain, 0.25) : terrain // the water's surface too
            const y = this.focus[1] + (this.position[1] - this.focus[1]) * t
            if(typeof ground === 'number')
                need = Math.max(need, (ground + ORBIT.clearance - y) / t)
        }
        // rise quickly, settle back slowly
        this.lift = damp(this.lift, need, need > this.lift ? ORBIT.liftDamping * 2 : ORBIT.liftDamping * 0.4, Math.min(dt, 0.1))
        this.lift = Math.max(this.lift, need - 0.4) // never far below the ground, however fast
        this.position[1] += Math.max(0, this.lift)

        const target = vec3.fromValues(this.focus[0], this.focus[1], this.focus[2])
        const toTargetMatrix = mat4.create()
        mat4.targetTo(toTargetMatrix, this.position, target, this.gameUp)
        quat2.fromMat4(this.quaternion, toTargetMatrix)
    }
}
