import { WATER, waterMode, floorFor, waterSpeeds, createDive, stepDive, dipFor, DIVE, HEAVY } from './waterLogic.js'
import { vec3 } from 'gl-matrix'
import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'
import Camera from './Camera.js'
import { JUMP, createJump, pressJump, stepJump } from './jumpLogic.js'
import { profile, speeds, jumpSettings, BASE } from '@/characterProfiles.js'
import { createRun, pressForward, releaseForward } from './runLogic.js'
import { PLAYER_RADIUS, BODIES, resolve } from './collisionLogic.js'
import { memberOffset } from './wildlifeLogic.js'
import { upgradeJump } from './upgradesLogic.js'
import { SEATED_HEIGHT, terrainSampler } from './campLogic.js'
import { key, packPlace, unpackPlace } from './saveLogic.js'
import { STEP_UP } from './lookoutsLogic.js'
import { knackJump } from './knacksLogic.js'

export default class Player {
    constructor() {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.time = this.state.time
        this.controls = this.state.controls

        this.rotation = 0
        // metres per second: a brisk walk, and a run (double-tap forward, or hold Shift).
        // Each character changes these (characterProfiles.js); they are worked out every frame.
        this.inputSpeed = BASE.walk
        this.inputBoostSpeed = BASE.run
        this.run = createRun()
        this.events = new EventsEmitter()
        this.groundSpeed = 0
        this.speed = 0

        this.position = {}
        // start where you left off in this valley, or else beside the camp's fire, looking at it
        this.placeKey = key('place', this.game.seed)
        let saved = null
        try { saved = unpackPlace(JSON.parse(localStorage.getItem(this.placeKey) ?? 'null'), terrainSampler(this.game.seed)) } catch {}
        const spawn = saved ?? this.state.camp.spawn
        this.position.current = vec3.fromValues(spawn.x, spawn.y, spawn.z)
        this.rotation = saved ? saved.rotation : this.state.camp.facing
        this.resumed = !!saved
        this.position.previous = vec3.clone(this.position.current)
        this.position.delta = vec3.create()

        this.camera = new Camera(this)
        // looking a little past the shoulder, so the fire and its smoke are in view
        this.camera.thirdPerson.theta = saved ? saved.theta : this.rotation + 0.35

        // Jumping: Space jumps, and Space again in mid-air jumps a second time
        this.jump = createJump()
        this.dive = createDive() // under the water: crouch dives, jump swims up
        this.setCharacter(this.game.character)
        this.controls.events.on('jumpDown', () =>
        {
            if(this.dive.depth > 0.3) // under water, jump swims up instead
                return
            if(!this.time.paused && this.camera.mode !== Camera.MODE_FLY && pressJump(this.jump, this.jumpNow()))
                this.events.emit('jump', this.jump.jumps)
        })
        this.controls.events.on('forwardDown', () => pressForward(this.run, this.time.elapsed, this.profile.quirks.doubleTapWindow ?? BASE.doubleTapWindow))
        this.controls.events.on('forwardUp', () => releaseForward(this.run))
    }

    /** Remember where the player is, for next time (only standing on the ground, and not flying the camera). */
    savePlace()
    {
        if(this.jump.airborne || this.camera.mode === Camera.MODE_FLY || this.aloft) // not on a lookout's stones
            return
        try { localStorage.setItem(this.placeKey, JSON.stringify(packPlace(this))) } catch {}
    }

    /** Become another character: their speeds, jumps and quirks apply from now on. */
    setCharacter(letter)
    {
        this.character = letter
        this.profile = profile(letter)
        this.jumpSettings = jumpSettings(letter, JUMP)
    }

    /** The character's jump, with upgrades from the echo stone and any power-up active now (feather, spring). */
    jumpNow()
    {
        const levels = this.state.upgrades?.levels
        let settings = levels ? upgradeJump(this.jumpSettings, levels) : this.jumpSettings;
        // knacks taught by friends: an extra leap, a kite glide
        const knacks = this.state.knacks?.effects
        if (knacks)
            settings = knackJump(settings, knacks);
        const effects = this.state.collectibles?.effects
        if (!effects)
            return settings;
        return {
            ...settings,
            gravity: settings.gravity * effects.gravity,
            max: settings.max + effects.extraJumps,
        };
    }

    /** What the world is like here, for the quirks that depend on it. */
    context(elevation)
    {
        const weather = this.state.weather
        return {
            night: this.state.sun.position.y < -0.05,
            stormy: !!weather && weather.rain > 0.3,
            inWater: typeof elevation === 'number' && elevation < WATER.level,
        }
    }

    /** The bodies near the player that it cannot walk through. */
    obstacles()
    {
        const [px, , pz] = this.position.current
        const near = (x, z, range) => Math.abs(x - px) < range && Math.abs(z - pz) < range
        const out = []
        for (const body of this.state.camp.solid)
            if (near(body.x, body.z, 5))
                out.push(body);
        for (const body of this.state.bigfoot?.solid ?? []) // Bigfoot, if he's about
            if (near(body.x, body.z, 4))
                out.push(body);
        for (const body of this.state.builds?.solid ?? []) // benches, fences and lamps the player built
            if (near(body.x, body.z, 4))
                out.push(body);
        if (!this.state.cave?.at) // the sides of the cut into the hill before Grut's cave (inside, its own walls hold you)
            for (const body of this.state.cave?.bodies ?? [])
                if (near(body.x, body.z, 3))
                    out.push(body);
        const dojo = this.state.dojo;
        if (dojo && near(dojo.x, dojo.z, 30)) // the karate cow's dojo: its walls, posts and props
            for (const body of dojo.bodies)
                if (near(body.x, body.z, 2))
                    out.push(body);
        for (const body of this.state.hideout?.bodiesNear(px, pz, this.position.current[1]) ?? []) // Kage's hideout, at your level
            out.push(body);
        for (const body of this.state.scenery?.bodiesNear(px, pz) ?? []) // tree trunks, rocks, standing stones
            out.push(body);
        for (const person of this.state.wanderers?.people.values() ?? [])
            if (near(person.x, person.z, 3))
                out.push({ x: person.x, z: person.z, radius: BODIES.person.radius, height: person.settled ? SEATED_HEIGHT : person.height ?? BODIES.person.height, who: person });
        for (const herd of this.state.wildlife?.herds.values() ?? [])
        {
            const body = BODIES[herd.species];
            if (!body || !near(herd.x, herd.z, 15)) // birds have no body here, and far herds cannot touch us
                continue;
            for (let m = 0; m < herd.size; m++)
            {
                const offset = memberOffset(herd, m);
                const x = herd.x + offset.x;
                const z = herd.z + offset.z;
                if (near(x, z, 3))
                    out.push({ x, z, radius: body.radius, height: body.height, who: herd });
            }
        }
        return out;
    }

    collide()
    {
        const position = this.position.current;
        const ground = this.state.chunks.getElevationForPosition(position[0], position[2]);
        const feet = typeof ground === 'number' ? position[1] - ground : 0;
        const result = resolve(position[0], position[2], PLAYER_RADIUS, this.obstacles(), feet);
        position[0] = result.x;
        position[2] = result.z;
        this.bumped = result.hit?.who ?? null;
        // Grut's cave: through its open sides, stopped by its walls
        this.state.cave?.walk(this.position.previous, position);
        // the lookouts' floating stones and islands are solid from the side and from below
        const lookouts = this.state.lookouts;
        if (lookouts) {
            const out = lookouts.pushOut(position[0], position[2], position[1], PLAYER_RADIUS);
            position[0] = out.x;
            position[2] = out.z;
            if (out.bonk && this.jump.velocity > 0)
                this.jump.velocity = 0;
        }
    }

    /** How much further a mid-air jump carries you: the character's own lunge, or a long jump learned from Maya. */
    get airDash()
    {
        return this.profile.quirks.airDash ?? (this.state.knacks?.effects.airDash || 0)
    }

    get isJumping()
    {
        return this.jump.airborne
    }

    get isRunning()
    {
        return this.run.running || !!this.controls.keys.down.boost
    }

    update() {
        const here = this.state.chunks.getElevationForPosition(this.position.current[0], this.position.current[2]);
        const context = this.context(here);
        const pace = speeds(this.character, context);
        const boost = (this.state.collectibles?.effects.speed ?? 1) * (this.devSpeed ?? 1); // swift boots (and the Dev room's run speed)
        // knacks: quick feet when running, sea legs in water (for anyone without their own)
        const knacks = this.state.knacks?.effects;
        const water = context.inWater && knacks && !this.profile.quirks.seaLegs ? knacks.seaLegs : 1;
        // wading is slower, swimming slower still (waterLogic.js)
        this.waterMode = waterMode(here);
        const wet = waterSpeeds(this.waterMode, pace.walk, pace.run * (knacks?.run ?? 1));
        // sneaking (crouch held on land): a slow, quiet creep, for getting near shy things
        this.sneaking = !!this.controls.keys.down.crouch && this.waterMode !== 'swim';
        const sneak = this.sneaking ? 0.4 : 1;
        this.inputSpeed = wet.walk * boost * water * sneak;
        this.inputBoostSpeed = wet.run * boost * water * sneak;

        if (this.camera.mode !== Camera.MODE_FLY && (this.controls.keys.down.forward || this.controls.keys.down.backward || this.controls.keys.down.strafeLeft || this.controls.keys.down.strafeRight)) {
            this.rotation = this.camera.thirdPerson.theta;

            if (this.controls.keys.down.forward) {
                if (this.controls.keys.down.strafeLeft)
                    this.rotation += Math.PI * 0.25;
                else if (this.controls.keys.down.strafeRight)
                    this.rotation -= Math.PI * 0.25;
            } else if (this.controls.keys.down.backward) {
                if (this.controls.keys.down.strafeLeft)
                    this.rotation += Math.PI * 0.75;
                else if (this.controls.keys.down.strafeRight)
                    this.rotation -= Math.PI * 0.75;
                else
                    this.rotation -= Math.PI;
            } else if (this.controls.keys.down.strafeLeft) {
                this.rotation += Math.PI * 0.5;
            } else if (this.controls.keys.down.strafeRight) {
                this.rotation -= Math.PI * 0.5;
            }

            let speed = this.isRunning ? this.inputBoostSpeed : this.inputSpeed;
            // a long jumper lunges forward on mid-air jumps
            if (this.jump.airborne && this.jump.jumps >= 2 && this.airDash)
                speed *= this.airDash;

            const x = Math.sin(this.rotation) * this.time.delta * speed;
            const z = Math.cos(this.rotation) * this.time.delta * speed;

            this.position.current[0] -= x;
            this.position.current[2] -= z;
        }

        // People and animals are solid: step out of any we walked into (unless jumping over them)
        if (this.camera.mode !== Camera.MODE_FLY)
            this.collide();

        const terrain = this.state.chunks.getElevationForPosition(this.position.current[0], this.position.current[2]);
        // the ground underfoot: the terrain, or a lookout's stone or island
        let elevation = typeof terrain === 'number' && this.state.lookouts
            ? this.state.lookouts.groundAt(this.position.current[0], this.position.current[2], this.position.current[1], terrain)
            : terrain;
        this.aloft = typeof terrain === 'number' && elevation > terrain + 0.01;
        // the dojo's raised floor, veranda and steps
        if (this.state.dojo && typeof elevation === 'number')
            elevation = this.state.dojo.groundAt(this.position.current[0], this.position.current[2], elevation);
        // Kage's hideout: its cellar, floor, loft and steps
        if (this.state.hideout && typeof elevation === 'number')
            elevation = this.state.hideout.groundAt(this.position.current[0], this.position.current[2], this.position.current[1], elevation);
        // Grut's cave: its floors and ramps, under the mountain
        if (this.state.cave?.at)
            elevation = this.state.cave.groundAt(this.position.current[0], this.position.current[2], elevation);
        // in deep water the player floats: their feet rest on the float line, not the lake bed
        const ground = elevation;
        elevation = floorFor(elevation);
        const swimming = !this.aloft && waterMode(ground) === 'swim';
        if (swimming !== !!this.swimming) {
            this.swimming = swimming;
            this.events.emit(swimming ? 'swimStart' : 'swimEnd');
        }
        // under the water: hold crouch to dive, jump to swim up; you float up on your own
        if (swimming && !this.jump.airborne) {
            const keys = this.controls.keys.down;
            const wasUnder = this.underwater;
            // a stone in your hands drags you down; out of breath, you let go of it
            const heavy = HEAVY.has(this.state.corners?.carrying?.kind);
            const wasGasping = this.dive.gasping;
            stepDive(this.dive, Math.min(this.time.delta, 0.1), { down: !!keys.crouch, up: !!keys.jump, heavy, ground });
            if (heavy && !this.heavy)
                this.events.emit('sinkStart');
            this.heavy = heavy;
            if (heavy && this.dive.gasping && !wasGasping)
                this.events.emit('letGo');
            this.underwater = this.dive.depth > DIVE.under;
            if (this.underwater !== !!wasUnder)
                this.events.emit(this.underwater ? 'diveStart' : 'diveEnd');
        } else if (!swimming) {
            this.heavy = false;
            this.dive.depth = 0;
            if (this.underwater) {
                this.underwater = false;
                this.events.emit('diveEnd');
            }
        }
        if (swimming && typeof elevation === 'number')
            elevation -= this.dive.depth;
        // walking off the edge of a stone: fall (with any jumps left after the first)
        if (!this.jump.airborne && typeof elevation === 'number' && elevation < this.position.current[1] - STEP_UP && this.camera.mode !== Camera.MODE_FLY) {
            this.jump.airborne = true;
            this.jump.velocity = 0;
            this.jump.jumps = Math.max(this.jump.jumps, 1);
        }

        const falling = this.jump.velocity;
        if (this.jump.airborne || this.jump.flipping) {
            this.position.current[1] = stepJump(this.jump, this.position.current[1], elevation, this.time.delta, this.jumpNow(), !!this.controls.keys.down.jump);
            // under the cave's roof: bump your head and come down
            const roof = (this.state.cave?.ceiling ?? Infinity) - 1.9;
            if (this.position.current[1] > roof) {
                this.position.current[1] = roof;
                this.jump.velocity = Math.min(0, this.jump.velocity);
            }
            if (this.jump.landing) {
                this.events.emit('land', this.jump.landing);
                this.jump.landing = null;
                // into deep water: sink a little, then bob back up
                if (swimming)
                    this.dive.depth = Math.max(this.dive.depth, dipFor(falling));
            }
        } else if (typeof elevation === 'number') {
            // Smoothly adjust to the terrain height to prevent jittering
            const elevationDifference = elevation - this.position.current[1];
            const adjustmentSpeed = 0.1; // Factor to smooth the adjustment
            if (Math.abs(elevationDifference) > 0.01) {
                this.position.current[1] += elevationDifference * adjustmentSpeed;
            } else {
                this.position.current[1] = elevation; // Snap if close enough
            }
        }

        // Update position delta and speed
        vec3.sub(this.position.delta, this.position.current, this.position.previous);
        vec3.copy(this.position.previous, this.position.current);

        this.speed = vec3.len(this.position.delta);
        this.verticalSpeed = this.time.delta > 0 ? this.position.delta[1] / this.time.delta : 0;
        // horizontal speed in metres per second, for picking the walk or sprint animation
        this.groundSpeed = this.time.delta > 0 ? Math.hypot(this.position.delta[0], this.position.delta[2]) / this.time.delta : 0;

        // Update view
        this.camera.update();
    }
}