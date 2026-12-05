// The model showcase: every creature and character in the valley, one at a time on a little patch of
// grass, turning slowly, with buttons for each of its animations. Opened from Options; the valley
// stays paused behind it. It has its own small renderer, made when it opens and let go when it
// closes, so it costs nothing while you play.
//
// The Animation room is the same showcase for working on the models (open({ dev: true }), from
// Options in development or ?animations in the address): everything unlocked, every clip listed by
// its own name and length, and a bar to play, pause, scrub, step frame by frame, slow down, loop
// or play once, show the skeleton, and look from the front, side, back or top.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'

import { PROFILES } from '@/characterProfiles.js'
import { foundCount } from '@/State/sightingsLogic.js'
import { COW, pose } from '@/State/karateCowLogic.js'

const people = Object.entries(PROFILES).map(([letter, profile]) => ({
    id: `person-${letter}`,
    group: 'People',
    name: profile.name,
    about: `${profile.role ?? 'A friend'} of the valley.`,
    file: `characters/character-${letter}.glb`,
    hint: 'Lives somewhere near camp. Go and say hello.',
}))

/** What the showcase shows: each a model file (under public/), or a blob built in code. */
export const ENTRIES = [
    { id: 'doe', group: 'Animals', name: 'Doe', about: 'Grazes in the meadows with the herd. Walk up slowly, or she bolts.', file: 'animals/Deer.glb', hint: 'Deer graze in open meadows. Walk, don’t run.' },
    { id: 'stag', group: 'Animals', name: 'Stag', about: 'Leads the deer herds. Keeps watch while the others graze.', file: 'animals/Stag.glb', hint: 'Deer graze in open meadows. Walk, don’t run.' },
    { id: 'rabbit', group: 'Animals', name: 'Rabbit', about: 'Nibbles the grass in open ground and darts off if you run.', file: 'animals/animal-bunny.glb', hint: 'Look in the open grass near camp.' },
    { id: 'fox', group: 'Animals', name: 'Fox', about: 'Trots along the woods’ edges. One might follow you home.', file: 'animals/animal-fox.glb', hint: 'Watch the edges of the woods.' },
    { id: 'goat', group: 'Animals', name: 'White goat', about: 'Up on the hills, grazing and bleating. Made in Blender.', file: 'creatures/goat-white.glb', hint: 'Goats keep to the hills.' },
    { id: 'goat-brown', group: 'Animals', name: 'Brown goat', about: 'The white goats’ cousin, with a dark stripe down the back.', file: 'creatures/goat-brown.glb', hint: 'Goats keep to the hills.' },
    { id: 'drake', group: 'Animals', name: 'Mallard drake', about: 'Paddles the lakes, dabbles for weed and quacks. Made in Blender.', file: 'creatures/duck-drake.glb', hint: 'Ducks paddle on the ponds and lakes.' },
    { id: 'hen', group: 'Animals', name: 'Mallard hen', about: 'Scalloped brown and always with the flock on the water.', file: 'creatures/duck-hen.glb', hint: 'Ducks paddle on the ponds and lakes.' },
    { id: 'duckling', group: 'Animals', name: 'Mallard duckling', about: 'A ball of brown and yellow fluff that paddles after its mother in a line. Too little to fly, so she hurries them away instead. Made in Blender.', file: 'creatures/duck-duckling.glb', hint: 'Some hens on the lakes have little ones in tow.' },
    { id: 'blob-water', group: 'Creatures', name: 'Water blob', about: 'Lives on the lake shores and floats out onto the water.', blob: 'water', hint: 'Something wobbles at the water’s edge.' },
    { id: 'blob-moss', group: 'Creatures', name: 'Moss blob', about: 'Hops about the lowland meadows with a flower on top.', blob: 'moss', hint: 'Something hops about the low meadows.' },
    { id: 'blob-breeze', group: 'Creatures', name: 'Breeze blob', about: 'Bounces high on the hills and drifts slowly down.', blob: 'breeze', hint: 'Something bounces on the windy hills.' },
    { id: 'blob-ember', group: 'Creatures', name: 'Ember blob', about: 'Flickers up on the high rocks, warm even at night.', blob: 'ember', hint: 'Something glows on the high rocks.' },
    { id: 'karate-cow', group: 'Creatures', name: 'Karate cow', about: 'A black belt. Now and then she charges up behind you, bows, chops the air and knocks you into a hop. Run: she can’t keep up.', cow: 'mother', hint: 'Something charges up behind you now and then…' },
    { id: 'karate-calf', group: 'Creatures', name: 'Karate calf', about: 'One of her four yellow-belt students. Copies her every move a beat late, tongue out.', cow: 'calf', hint: 'Little hooves, running after something bigger.' },
    { id: 'bigfoot', group: 'Creatures', name: 'Bigfoot', about: 'Shy and gentle. Creep up slowly and he might wave.', file: 'creatures/bigfoot.glb', hint: 'Big footprints in the woods… follow them.' },
    ...people,
]

// animations by their names in the files, in the game's own words
const WORDS = {
    idle: 'Idle', walk: 'Walk', run: 'Run', sprint: 'Run', graze: 'Graze', eat: 'Graze', look: 'Look about',
    bleat: 'Bleat', hop: 'Hop', swim: 'Swim', dabble: 'Dabble', fly: 'Fly', quack: 'Quack', preen: 'Preen',
    flap: 'Flap', wave: 'Wave', jump: 'Jump', sit: 'Sit', sniff: 'Sniff', yawn: 'Yawn',
}

/** An animation's name for the buttons: "Armature|walk_cycle" is "Walk cycle". */
export function animationWord(name)
{
    const bare = `${name}`.replace(/^.*\|/, '').trim()
    const known = WORDS[bare.toLowerCase()]
    if(known)
        return known
    const words = bare.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
    return words.charAt(0).toUpperCase() + words.slice(1)
}

// animations the files carry that the valley never plays: no fighting or falling down here
export const HIDDEN = /shoot|attack|death|\bdie\b|hit ?react|^static$/i

/** Whether an animation gets a button. */
export const shown = (name) => !HIDDEN.test(`${name}`.replace(/^.*\|/, '').replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'))

// the blobs have no animation files: their moves are worked out here
const BLOB_MOVES = ['idle', 'hop', 'squash', 'spin']
// nor have the karate cows: theirs are View/KarateCow.js's poses
const COW_MOVES = ['idle', 'run', 'bow', 'chop']

// a sound for some animations, as they start
const SOUNDS = { quack: ['quack', 1], hop: ['plop', 1.2], flap: ['whoosh', 1.4], squash: ['plop', 0.8] }

/** The box round a model, its transforms brought up to date first (a fresh clone's are not). */
function posedBox(root)
{
    root.updateMatrixWorld(true)
    return new THREE.Box3().setFromObject(root)
}

/** The silhouette of something not met yet: one flat dark shape. */
const SHADOW_LOOK = new THREE.MeshBasicMaterial({ color: '#1d2230' })

/**
 * Set up the showcase. `blobs` makes a blob (View/Blobs.js make()), `cows` a karate cow or calf and
 * poses her (View/KarateCow.js make(), animate()); `audio` plays the game's sounds;
 * `met()` gives the ids met so far (State/Sightings.js): the rest show as silhouettes.
 * Returns { open, close, isOpen }.
 */
export function setUpShowcase({ blobs, cows, audio, met = () => new Set(ENTRIES.map((e) => e.id)) })
{
    const panel = document.querySelector('.showcase')
    const list = panel.querySelector('.showcase-list')
    const stage = panel.querySelector('.showcase-stage')
    const title = panel.querySelector('.showcase-name')
    const about = panel.querySelector('.showcase-about')
    const moves = panel.querySelector('.showcase-moves')
    const turn = panel.querySelector('.showcase-turn')
    const reset = panel.querySelector('.showcase-reset')
    const count = panel.querySelector('.showcase-count')
    const loader = new GLTFLoader()
    const cache = new Map() // file -> gltf promise
    const base = import.meta.env.BASE_URL

    let world = null // renderer, scene, camera, controls while open
    let dev = false // the Animation room
    const room = { paused: false, speed: 1, loop: true, skeleton: null, fps: 24 }
    const heading = panel.querySelector('.panel-head h2')
    const headingWords = heading.firstChild.textContent
    const bar = makeRoomBar()
    let current = null // { entry, root, mixer, actions, blob, move, moveTime }
    let chosen = ENTRIES[0].id

    // the list, in groups
    let group = null
    for(const entry of ENTRIES)
    {
        if(entry.group !== group)
        {
            group = entry.group
            const heading = document.createElement('li')
            heading.className = 'showcase-group'
            heading.textContent = group
            list.append(heading)
        }
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'showcase-pick'
        button.dataset.id = entry.id
        button.addEventListener('click', () => show(entry.id))
        item.append(button)
        list.append(item)
    }

    // names for what has been met, question marks for the rest, and the count
    let known = new Set()
    const refresh = () =>
    {
        known = dev ? new Set(ENTRIES.map((e) => e.id)) : met()
        for(const button of list.querySelectorAll('.showcase-pick'))
        {
            const entry = ENTRIES.find((e) => e.id === button.dataset.id)
            const isKnown = known.has(entry.id)
            button.textContent = isKnown ? entry.name : '???'
            button.classList.toggle('is-unknown', !isKnown)
            button.setAttribute('aria-label', isKnown ? entry.name : `Not met yet (${entry.group.toLowerCase()})`)
        }
        const { found, total } = foundCount(ENTRIES.map((e) => e.id), known)
        count.textContent = dev ? '' : found === total ? `All ${total} found!` : `${found} / ${total} found`
    }

    const load = (file) =>
    {
        if(!cache.has(file))
            cache.set(file, new Promise((resolve, reject) => loader.load(`${base}${file}`, resolve, undefined, reject)))
        return cache.get(file)
    }

    // the game's look: flat-shaded Lambert, textures as they are (the game draws without sRGB output)
    const toGameLook = (root, shadow = false) =>
    {
        root.traverse((child) =>
        {
            if(!child.isMesh)
                return
            const swap = (material) =>
            {
                if(shadow)
                    return SHADOW_LOOK
                if(material.map)
                    material.map.encoding = THREE.LinearEncoding
                return new THREE.MeshLambertMaterial({ map: material.map ?? null, color: material.color, transparent: material.transparent, opacity: material.opacity, flatShading: true })
            }
            child.material = Array.isArray(child.material) ? child.material.map(swap) : swap(child.material)
            child.frustumCulled = false
        })
    }

    const makeWorld = () =>
    {
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
        stage.append(renderer.domElement)
        const scene = new THREE.Scene()
        scene.add(new THREE.HemisphereLight('#fff6e0', '#4a5a3a', 0.75))
        const sun = new THREE.DirectionalLight('#ffffff', 0.7)
        sun.position.set(3, 6, 4)
        scene.add(sun)
        // a round patch of grass to stand on, with a soft shadow
        const ground = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.7, 0.16, 28), new THREE.MeshLambertMaterial({ color: '#79a84e', flatShading: true }))
        ground.position.y = -0.08
        scene.add(ground)
        const soil = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.55, 0.3, 28), new THREE.MeshLambertMaterial({ color: '#7a5a3c', flatShading: true }))
        soil.position.y = -0.31
        scene.add(soil)
        const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.2, depthWrite: false }))
        shadow.position.y = 0.005
        scene.add(shadow)
        const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200)
        const controls = new OrbitControls(camera, renderer.domElement)
        controls.enableDamping = true
        controls.enablePan = false
        controls.maxPolarAngle = Math.PI * 0.55
        controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches
        controls.autoRotateSpeed = 1.2
        // dragging stops the turntable; the button starts it again
        controls.addEventListener('start', () =>
        {
            controls.autoRotate = false
            turn.setAttribute('aria-pressed', 'false')
        })
        turn.setAttribute('aria-pressed', `${controls.autoRotate}`)
        const clock = new THREE.Clock()
        const resize = () =>
        {
            const { width, height } = stage.getBoundingClientRect()
            renderer.setSize(Math.max(1, width), Math.max(1, height), false)
            camera.aspect = Math.max(1, width) / Math.max(1, height)
            camera.updateProjectionMatrix()
        }
        const observer = new ResizeObserver(resize)
        observer.observe(stage)
        resize()
        world = { renderer, scene, camera, controls, clock, observer, shadow, frame: 0 }
        const tick = () =>
        {
            if(!world)
                return
            world.frame = requestAnimationFrame(tick)
            const delta = Math.min(world.clock.getDelta(), 0.1)
            animate(delta)
            controls.update()
            renderer.render(scene, camera)
        }
        tick()
    }

    /** Put the camera where the model fits the view, whatever its size. */
    const frame = (root) =>
    {
        const box = posedBox(root)
        const size = box.getSize(new THREE.Vector3())
        const centre = box.getCenter(new THREE.Vector3())
        const reach = Math.max(size.y, size.x * 0.8, size.z * 0.8, 0.4)
        const distance = reach / (2 * Math.tan(THREE.MathUtils.degToRad(world.camera.fov / 2))) * 1.35 + Math.max(size.x, size.z) * 0.5
        world.controls.target.set(0, centre.y * 0.9, 0)
        world.camera.position.set(distance * 0.6, centre.y + reach * 0.35, distance * 0.8)
        world.controls.minDistance = distance * 0.4
        world.controls.maxDistance = distance * 2.5
        world.controls.update()
        world.home = { position: world.camera.position.clone(), target: world.controls.target.clone() }
        world.shadow.scale.setScalar(Math.max(0.6, Math.max(size.x, size.z) * 0.8))
    }

    const play = (name) =>
    {
        if(!current)
            return
        for(const button of moves.querySelectorAll('button'))
            button.setAttribute('aria-pressed', `${button.dataset.move === name}`)
        const sound = SOUNDS[name.replace(/^.*\|/, '').toLowerCase()]
        if(sound && known.has(current.entry.id))
            audio.play(sound[0], { volume: 0.6, rate: sound[1], gap: 0.05 })
        if(current.blob || current.cow)
        {
            current.move = name
            current.moveTime = 0
            return
        }
        const next = current.actions.get(name)
        current.playing = name
        if(dev)
        {
            // no blending in the room: just this clip, from the start, so what you see is the clip
            current.mixer.stopAllAction()
            next.reset()
            next.setLoop(room.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity)
            next.clampWhenFinished = true
            next.play()
            current.mixer.update(0)
            return
        }
        for(const action of current.actions.values())
            if(action !== next)
                action.fadeOut(0.3)
        next.reset().fadeIn(0.3).play()
    }

    const animate = (delta) =>
    {
        if(!current)
            return
        if(dev)
        {
            delta = room.paused ? 0 : delta * room.speed
            showTime()
        }
        current.mixer?.update(delta)
        if(current.cow)
        {
            animateCow(delta)
            return
        }
        if(!current.blob)
            return
        // a blob's moves, by hand
        current.moveTime += delta
        const t = current.moveTime
        const { body, core } = current.root.userData.parts
        body.position.y = 0
        body.rotation.y = 0
        let squash = Math.sin(t * 2.4) * 0.03 // breathing
        if(current.move === 'hop')
        {
            const p = (t % 1.1) / 1.1
            body.position.y = Math.max(0, Math.sin(p * Math.PI)) * 0.6
            squash = p < 0.12 ? -0.2 * (1 - p / 0.12) : p > 0.9 ? -0.25 * ((p - 0.9) / 0.1) : 0.1 * Math.sin(p * Math.PI)
        }
        else if(current.move === 'squash')
            squash = Math.sin(t * 7) * 0.22
        else if(current.move === 'spin')
            body.rotation.y = t * 5
        body.scale.set(1 - squash * 0.6, 1 + squash, 1 - squash * 0.6)
        core.scale.setScalar(1 + Math.sin(t * 3) * 0.08)
        for(const pivot of current.root.userData.parts.rings ?? [])
            pivot.rotation.y += delta * 2.5
        for(const [i, flame] of (current.root.userData.parts.flames ?? []).entries())
            flame.scale.y = (i === 2 ? 1.1 : 0.8) * (1 + Math.sin(t * 13 + i * 2) * 0.18)
        for(const [i, bubble] of (current.root.userData.parts.bubbles ?? []).entries())
            bubble.position.y = ((t * 0.25 + i * 0.33) % 1) * 0.5
    }

    // a karate cow's moves: running on the spot, a bow now and then, three chops and a breather
    const animateCow = (delta) =>
    {
        current.moveTime += delta
        const t = current.moveTime
        const { parts, actor, calf } = current.cow
        const move = current.move
        actor.speed = move === 'run' ? 7.5 : 0
        actor.gait += delta * actor.speed * (calf ? 2.6 : 1.6)
        let posed = { bow: 0, chop: 0 }
        if(move === 'bow')
        {
            const at = t % (COW.bow + 0.8)
            posed = at < COW.bow ? pose({ mode: 'bow', timer: at }) : posed
        }
        else if(move === 'chop')
        {
            const at = t % (COW.chop * COW.chops + 0.9)
            if(at < COW.chop * COW.chops)
            {
                posed = pose({ mode: 'chop', timer: at })
                const landed = Math.floor((at + COW.chop / 2) / COW.chop)
                if(landed !== current.cow.landed && landed >= 1 && landed <= COW.chops)
                    audio.play('knock', { volume: 0.45, rate: (calf ? 2.1 : 1.3) + landed * 0.12, gap: 0.05 })
                current.cow.landed = landed
            }
            else
                current.cow.landed = 0
        }
        cows.animate(parts, actor, move === 'run' ? 'chase' : move, posed, t)
    }

    async function show(id)
    {
        chosen = id
        const entry = ENTRIES.find((e) => e.id === id) ?? ENTRIES[0]
        const isKnown = known.has(entry.id)
        for(const button of list.querySelectorAll('.showcase-pick'))
            button.setAttribute('aria-current', `${button.dataset.id === id}`)
        title.textContent = isKnown ? entry.name : '???'
        about.textContent = isKnown ? entry.about : entry.hint ?? 'Not met yet.'
        stage.classList.toggle('is-unknown', !isKnown)
        moves.replaceChildren()
        if(!world)
            return
        if(current)
        {
            world.scene.remove(current.root)
            current.mixer?.stopAllAction()
            current = null
        }
        showSkeleton(false, true)
        let root
        let clips = []
        let cowParts = null
        if(entry.blob)
        {
            root = blobs.make(entry.blob)
            root.scale.setScalar(2.2)
            if(!isKnown)
                toGameLook(root, true)
        }
        else if(entry.cow)
        {
            const parts = cows.make(entry.cow)
            // in a holder, so her bows and chops move her and not where she stands
            root = new THREE.Group()
            root.add(parts.root)
            if(!isKnown)
                toGameLook(root, true)
            const size = posedBox(root).getSize(new THREE.Vector3())
            root.scale.setScalar(1.7 / Math.max(size.x, size.y, size.z, 1e-6))
            cowParts = { parts, actor: { speed: 0, gait: 0 }, calf: entry.cow === 'calf', landed: 0 }
        }
        else
        {
            stage.classList.add('is-loading')
            let gltf
            try { gltf = await load(entry.file) }
            catch { stage.classList.remove('is-loading'); about.textContent = 'This model could not be loaded.'; return }
            stage.classList.remove('is-loading')
            if(chosen !== id || !world)
                return // chose another while this one loaded
            root = cloneSkinned(gltf.scene) // a plain clone would leave its skin on the file's own bones
            toGameLook(root, !isKnown)
            clips = gltf.animations
            // a sensible size for the patch of grass (the files come in all scales), standing on it
            const size = posedBox(root).getSize(new THREE.Vector3())
            root.scale.multiplyScalar(1.7 / Math.max(size.x, size.y, size.z, 1e-6))
            const fitted = posedBox(root)
            root.position.y -= fitted.min.y
            root.position.x -= (fitted.min.x + fitted.max.x) / 2
            root.position.z -= (fitted.min.z + fitted.max.z) / 2
        }
        world.scene.add(root)
        current = { entry, root, blob: !!entry.blob, cow: cowParts, move: 'idle', moveTime: 0, actions: new Map() }
        if(clips.length)
        {
            current.mixer = new THREE.AnimationMixer(root)
            for(const clip of clips)
                current.actions.set(clip.name, current.mixer.clipAction(clip))
        }
        frame(root)

        const names = entry.blob ? BLOB_MOVES : entry.cow ? COW_MOVES : clips.map((clip) => clip.name).filter((name) => dev || shown(name))
        if(dev && room.skeleton)
            showSkeleton(true)
        const idle = names.find((name) => /idle/i.test(name)) ?? names[0]
        if(!isKnown)
        {
            // not met yet: it stands idle in shadow, its moves still a secret
            moves.textContent = 'Meet it in the valley to see its moves.'
            if(idle)
                play(idle)
            return
        }
        const seen = new Set()
        moves.replaceChildren(...names.filter((name) =>
        {
            const word = animationWord(name)
            if(seen.has(word) && !dev)
                return false
            seen.add(word)
            return true
        }).map((name) =>
        {
            const button = document.createElement('button')
            button.type = 'button'
            button.dataset.move = name
            const clip = clips.find((c) => c.name === name)
            button.textContent = dev ? `${name}${clip ? ` · ${clip.duration.toFixed(2)} s` : ''}` : animationWord(name)
            button.addEventListener('click', () => play(name))
            return button
        }))
        if(!names.length)
            moves.textContent = 'No animations: it stands still.'
        if(idle)
            play(idle)
    }

    // ---------------------------------------------------------------- the Animation room's bar
    function makeRoomBar()
    {
        const bar = document.createElement('div')
        bar.className = 'showcase-room'
        bar.hidden = true
        bar.innerHTML = `
            <div class="room-row">
                <button type="button" data-room="back" title="A frame back (,)" aria-label="A frame back">⏮</button>
                <button type="button" data-room="play" title="Play or pause (Space)" aria-label="Pause">⏸</button>
                <button type="button" data-room="next" title="A frame on (.)" aria-label="A frame on">⏭</button>
                <input type="range" class="room-time" min="0" max="1" step="0.001" value="0" aria-label="Time in the clip" />
                <span class="room-clock" aria-live="off">0.00 s</span>
            </div>
            <div class="room-row">
                <label>Speed <select class="room-speed">${[0.1, 0.25, 0.5, 1, 1.5, 2].map((v) => `<option value="${v}"${v === 1 ? ' selected' : ''}>${v}×</option>`).join('')}</select></label>
                <button type="button" data-room="loop" aria-pressed="true">Loop</button>
                <button type="button" data-room="skeleton" aria-pressed="false">Skeleton</button>
                <span class="room-views">${['front', 'side', 'back', 'top'].map((v) => `<button type="button" data-view="${v}">${v[0].toUpperCase()}${v.slice(1)}</button>`).join('')}</span>
            </div>`
        panel.querySelector('.showcase-moves').before(bar)
        bar.querySelector('[data-room="play"]').addEventListener('click', () => pause(!room.paused))
        bar.querySelector('[data-room="back"]').addEventListener('click', () => step(-1))
        bar.querySelector('[data-room="next"]').addEventListener('click', () => step(1))
        bar.querySelector('.room-time').addEventListener('input', (event) =>
        {
            pause(true)
            seek(Number(event.target.value))
        })
        bar.querySelector('.room-speed').addEventListener('change', (event) => { room.speed = Number(event.target.value) })
        bar.querySelector('[data-room="loop"]').addEventListener('click', (event) =>
        {
            room.loop = !room.loop
            event.currentTarget.setAttribute('aria-pressed', `${room.loop}`)
            if(current?.playing)
                play(current.playing)
        })
        bar.querySelector('[data-room="skeleton"]').addEventListener('click', () => showSkeleton(!room.skeleton))
        for(const button of bar.querySelectorAll('[data-view]'))
            button.addEventListener('click', () => look(button.dataset.view))
        return bar
    }

    /** The clip playing now, and how long it is (for the scrubber); hand-made moves loop every few seconds. */
    const playingNow = () =>
    {
        if(!current)
            return null
        const action = current.playing && current.actions.get(current.playing)
        if(action)
            return { duration: action.getClip().duration, time: () => action.time, set: (t) => { action.paused = false; action.enabled = true; action.time = t; current.mixer.update(0) } }
        if(current.blob || current.cow)
            return { duration: 4, time: () => current.moveTime % 4, set: (t) => { current.moveTime = t - 1e-6; animate(1e-6) } }
        return null
    }

    const showTime = () =>
    {
        const now = playingNow()
        const slider = bar.querySelector('.room-time')
        const clock = bar.querySelector('.room-clock')
        if(!now)
        {
            clock.textContent = '–'
            return
        }
        const t = now.time()
        slider.max = `${now.duration}`
        if(document.activeElement !== slider)
            slider.value = `${t}`
        const frame = Math.round(t * room.fps)
        clock.textContent = `${t.toFixed(2)} / ${now.duration.toFixed(2)} s · frame ${frame} / ${Math.round(now.duration * room.fps)}`
    }

    const pause = (paused) =>
    {
        room.paused = paused
        const button = bar.querySelector('[data-room="play"]')
        button.textContent = paused ? '▶' : '⏸'
        button.setAttribute('aria-label', paused ? 'Play' : 'Pause')
    }

    const seek = (t) =>
    {
        const now = playingNow()
        if(!now)
            return
        now.set(Math.min(now.duration, Math.max(0, t)))
        showTime()
    }

    const step = (frames) =>
    {
        const now = playingNow()
        if(!now)
            return
        pause(true)
        const t = now.time() + frames / room.fps
        seek(((t % now.duration) + now.duration) % now.duration)
    }

    /** The bones drawn over the model, for checking what each one does. */
    function showSkeleton(on, keep = false)
    {
        if(world && room.skeleton && typeof room.skeleton === 'object')
        {
            world.scene.remove(room.skeleton)
            room.skeleton.dispose?.()
        }
        room.skeleton = on || (keep && room.skeleton) ? true : null
        bar.querySelector('[data-room="skeleton"]').setAttribute('aria-pressed', `${!!room.skeleton}`)
        if(!on || !world || !current)
            return
        let bones = false
        current.root.traverse((child) => { bones ||= child.isBone })
        if(!bones)
            return
        const helper = new THREE.SkeletonHelper(current.root)
        helper.material.depthTest = false
        helper.material.transparent = true
        helper.renderOrder = 10
        world.scene.add(helper)
        room.skeleton = helper
    }

    /** Look from the front, side, back or top, as far off as the model's framing. */
    const look = (view) =>
    {
        if(!world?.home)
            return
        const target = world.home.target
        const reach = world.home.position.distanceTo(target)
        const at = { front: [0, 0.15, 1], side: [1, 0.15, 0], back: [0, 0.15, -1], top: [0, 1, 0.001] }[view]
        world.camera.position.set(target.x + at[0] * reach, target.y + at[1] * reach, target.z + at[2] * reach)
        world.controls.autoRotate = false
        turn.setAttribute('aria-pressed', 'false')
        world.controls.update()
    }

    const open = ({ dev: room = false } = {}) =>
    {
        dev = room
        panel.classList.toggle('is-dev', dev)
        heading.firstChild.textContent = dev ? 'Animation room ' : headingWords
        panel.setAttribute('aria-label', dev ? 'Animation room' : 'Model showcase')
        bar.hidden = !dev
        panel.hidden = false
        refresh()
        if(!world)
            makeWorld()
        if(dev)
        {
            world.controls.autoRotate = false
            turn.setAttribute('aria-pressed', 'false')
        }
        show(chosen)
        panel.querySelector(`.showcase-pick[data-id="${chosen}"]`)?.focus()
    }

    const close = () =>
    {
        panel.hidden = true
        if(!world)
            return
        showSkeleton(false, true)
        cancelAnimationFrame(world.frame)
        world.observer.disconnect()
        world.controls.dispose()
        if(current)
            world.scene.remove(current.root)
        current = null
        world.renderer.dispose()
        world.renderer.forceContextLoss()
        world.renderer.domElement.remove()
        world = null
    }

    turn.addEventListener('click', () =>
    {
        if(!world)
            return
        world.controls.autoRotate = !world.controls.autoRotate
        turn.setAttribute('aria-pressed', `${world.controls.autoRotate}`)
    })
    reset.addEventListener('click', () =>
    {
        if(!world?.home)
            return
        world.camera.position.copy(world.home.position)
        world.controls.target.copy(world.home.target)
        world.controls.update()
    })
    panel.querySelector('.close').addEventListener('click', close)
    // a tap on the dimmed space round it closes it
    panel.addEventListener('click', (event) =>
    {
        if(event.target === panel)
            close()
    })
    // on phones it is a bottom sheet: drag its handle or title bar down to put it away
    const card = panel.querySelector('.showcase-card')
    let drag = null
    const grip = (event) =>
    {
        if(!matchMedia('(max-width: 640px)').matches || event.target.closest('button'))
            return
        drag = { id: event.pointerId, y: event.clientY, by: 0 }
        card.setPointerCapture(event.pointerId)
        card.classList.add('is-dragging')
        card.classList.remove('is-settling')
    }
    for(const handle of panel.querySelectorAll('.showcase-handle, .showcase-card > .panel-head'))
        handle.addEventListener('pointerdown', grip)
    card.addEventListener('pointermove', (event) =>
    {
        if(drag?.id !== event.pointerId)
            return
        drag.by = Math.max(0, event.clientY - drag.y)
        card.style.transform = `translateY(${drag.by}px)`
    })
    const letGo = (event) =>
    {
        if(drag?.id !== event.pointerId)
            return
        const far = drag.by > Math.min(140, card.offsetHeight * 0.25)
        drag = null
        card.classList.remove('is-dragging')
        card.classList.add('is-settling')
        card.style.transform = ''
        if(far)
            close()
    }
    card.addEventListener('pointerup', letGo)
    card.addEventListener('pointercancel', letGo)
    // keys: Esc closes; up and down pick the next or last; nothing reaches the game behind
    window.addEventListener('keydown', (event) =>
    {
        if(panel.hidden)
            return
        if(event.code === 'Escape')
            close()
        else if(dev && event.code === 'Space' && !(event.target instanceof HTMLButtonElement || event.target instanceof HTMLSelectElement))
        {
            pause(!room.paused)
            event.preventDefault()
        }
        else if(dev && (event.code === 'Comma' || event.code === 'Period'))
            step(event.code === 'Comma' ? -1 : 1)
        else if(event.code === 'ArrowDown' || event.code === 'ArrowUp')
        {
            const i = ENTRIES.findIndex((e) => e.id === chosen)
            const next = ENTRIES[(i + (event.code === 'ArrowDown' ? 1 : ENTRIES.length - 1)) % ENTRIES.length]
            show(next.id)
            panel.querySelector(`.showcase-pick[data-id="${next.id}"]`)?.focus()
            event.preventDefault()
        }
        event.stopImmediatePropagation()
    }, { capture: true })

    if(import.meta.env.DEV)
        window.__showcase = { open, get world() { return world }, get current() { return current } } // for looking inside while developing
    return { open, close, isOpen: () => !panel.hidden }
}
