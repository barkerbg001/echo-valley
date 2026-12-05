// The Dev room: a panel for trying everything in the valley, and pushing it to its limits, while the
// game runs behind it. Open it with F4, or from Options → Dev room. It is there in development, and in
// any build opened with ?dev in the address.
//
//   Look     frames a second, frame time, draw calls, triangles, memory
//   Time     hold the valley still, run it fast or slow, any time of day, any weather
//   Visitors call the karate cow or Bigfoot, make Bigfoot wave or run, ducks (with ducklings) by the
//            dozen on the nearest water
//   Go to    camp, the dojo, Kage's hideout, Grut's cave, Bigfoot's home, a lookout, any friend's home
//   You      fly camera, run fast, echoes, meet everyone (fills the showcase)
//   Models   the Animation room: every model and clip, scrubbed frame by frame
//   Sounds   every sound the game makes
//   Valley   draw the grass and the trees or not; forget this valley (its saves) and start it afresh
import { PROFILES } from '@/characterProfiles.js'
import { terrainSampler } from '@/State/campLogic.js'
import { createFlock, DUCK } from '@/State/duckLogic.js'
import { ORDER, KINDS } from '@/State/weatherTimeline.js'
import { SHOTS } from './Audio/mix.js'
import { ENTRIES as SHOWCASE_ENTRIES } from './showcase.js'

/** Whether the Dev room is offered: in development, or with ?dev in the address. */
export const devRoomWanted = () => import.meta.env.DEV || new URLSearchParams(location.search).has('dev')

export function setUpDevRoom(game, { audio, showcase, notify, menu })
{
    if(!devRoomWanted())
        return null
    const state = game.state
    const view = game.view
    const elevation = terrainSampler(game.seed)

    const panel = document.createElement('aside')
    panel.className = 'dev-room'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', 'Dev room')
    panel.hidden = true
    const homes = Object.entries(state.favours?.residents ?? {}).map(([letter, home]) => ({ letter, name: PROFILES[letter]?.name ?? letter, x: home.homeX, z: home.homeZ }))
    panel.innerHTML = `
        <div class="dev-head"><strong>Dev room</strong><span class="dev-key">F4</span><button class="close" type="button" aria-label="Close">✕</button></div>
        <section><h3>Look</h3><p class="dev-stats">–</p><p class="dev-where">–</p></section>
        <section><h3>Time</h3>
            <div class="dev-row"><label>Speed <select data-dev="speed">${[0, 0.25, 0.5, 1, 2, 4, 8].map((v) => `<option value="${v}"${v === 1 ? ' selected' : ''}>${v === 0 ? 'Still' : `${v}×`}</option>`).join('')}</select></label>
            <label>Day <select data-dev="day">${[30, 120, 600, 3600].map((v) => `<option value="${v}"${v === 120 ? ' selected' : ''}>${v < 120 ? `${v} s` : `${v / 60} min`}</option>`).join('')}</select></label></div>
            <label class="dev-wide">Time of day <input type="range" data-dev="clock" min="0" max="1" step="0.005" /></label>
            <div class="dev-row">${ORDER.map((kind) => `<button type="button" data-weather="${kind}">${KINDS[kind].label}</button>`).join('')}</div>
        </section>
        <section><h3>Visitors</h3>
            <div class="dev-row"><button type="button" data-dev="cow">Karate cow</button><button type="button" data-dev="bigfoot">Bigfoot here</button><button type="button" data-dev="wave">Bigfoot waves</button><button type="button" data-dev="flee">Bigfoot runs</button></div>
            <div class="dev-row"><button type="button" data-ducks="1">Ducks + ducklings</button><button type="button" data-ducks="10">10 flocks</button><button type="button" data-ducks="40">40 flocks</button></div>
        </section>
        <section><h3>Go to</h3>
            <select data-dev="goto" class="dev-wide"><option value="">Choose a place…</option>
                <option value="camp">Camp</option><option value="dojo">The dojo</option><option value="hideout">Kage's hideout</option><option value="cave">Grut's cave</option><option value="bigfoot">Bigfoot's home</option>
                ${(state.lookouts?.list ?? []).map((l, i) => `<option value="lookout:${i}">Lookout ${i + 1}</option>`).join('')}
                ${homes.map((h) => `<option value="home:${h.letter}">${h.name}'s home</option>`).join('')}
            </select>
        </section>
        <section><h3>You</h3>
            <div class="dev-row"><button type="button" data-dev="fly" aria-pressed="false">Fly camera</button>
            <label>Run <select data-dev="run">${[1, 2, 4, 8].map((v) => `<option value="${v}">${v}×</option>`).join('')}</select></label></div>
            <div class="dev-row"><button type="button" data-dev="echoes">+25 echoes</button><button type="button" data-dev="meet">Meet everyone</button></div>
        </section>
        <section><h3>Models</h3><button type="button" data-dev="animations" class="dev-wide">Animation room</button></section>
        <section><h3>Sounds</h3><div class="dev-row">${SHOTS.map((name) => `<button type="button" data-sound="${name}">${name}</button>`).join('')}</div></section>
        <section><h3>Valley</h3>
            <div class="dev-row"><button type="button" data-dev="grass" aria-pressed="true">Grass</button><button type="button" data-dev="trees" aria-pressed="true">Trees</button></div>
            <button type="button" data-dev="forget" class="dev-wide dev-danger">Forget this valley…</button>
        </section>`
    document.querySelector('.ui').append(panel)
    const $ = (selector) => panel.querySelector(selector)

    // ---------------------------------------------------------------- opening
    const open = () =>
    {
        panel.hidden = false
        document.exitPointerLock?.()
        if(menu?.isOpen())
            menu.close()
        $('[data-dev="clock"]').value = `${state.day.progress}`
    }
    const close = () => { panel.hidden = true }
    const toggle = () => (panel.hidden ? open() : close())
    $('.close').addEventListener('click', close)
    window.addEventListener('keydown', (event) =>
    {
        if(event.code === 'F4')
        {
            toggle()
            event.preventDefault()
        }
        else if(event.code === 'Escape' && !panel.hidden)
        {
            close()
            event.stopImmediatePropagation()
        }
    }, { capture: true })
    const button = document.querySelector('.devroom-open')
    if(button)
    {
        button.hidden = false
        button.addEventListener('click', open)
    }

    // ---------------------------------------------------------------- look: numbers, every half second
    let frames = 0
    let since = performance.now()
    let worst = 0
    let last = performance.now()
    const count = () =>
    {
        const now = performance.now()
        worst = Math.max(worst, now - last)
        last = now
        frames++
        if(now - since > 500 && !panel.hidden)
        {
            const fps = (frames * 1000) / (now - since)
            const info = view.renderer?.instance?.info
            const memory = performance.memory ? ` · ${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB` : ''
            $('.dev-stats').textContent = `${fps.toFixed(0)} fps · worst ${worst.toFixed(0)} ms · ${info?.render.calls ?? '?'} draws · ${Math.round((info?.render.triangles ?? 0) / 1000)}k tris${memory}`
            const [x, y, z] = state.player.position.current
            const ducks = [...(state.ducks?.flocks.values() ?? [])].reduce((n, f) => n + f.ducks.length + (f.brood?.ducklings.length ?? 0), 0)
            $('.dev-where').textContent = `x ${x.toFixed(1)} · y ${y.toFixed(1)} · z ${z.toFixed(1)} · ${ducks} ducks · ${state.wildlife?.herds.size ?? 0} herds · ${state.wanderers?.people.size ?? 0} people`
            frames = 0
            since = now
            worst = 0
        }
        requestAnimationFrame(count)
    }
    requestAnimationFrame(count)

    // ---------------------------------------------------------------- time and weather
    $('[data-dev="speed"]').addEventListener('change', (event) => { state.time.scale = Number(event.target.value) })
    $('[data-dev="day"]').addEventListener('change', (event) => { state.day.duration = Number(event.target.value) })
    $('[data-dev="clock"]').addEventListener('input', (event) =>
    {
        const day = state.day
        day.timeProgress = Math.floor(day.timeProgress) + Number(event.target.value)
        day.progress = day.timeProgress % 1
    })
    for(const weather of panel.querySelectorAll('[data-weather]'))
        weather.addEventListener('click', () =>
        {
            const w = state.weather
            w.forced = { kind: weather.dataset.weather, at: state.time.elapsed, from: w.values() }
            w.update()
        })

    // ---------------------------------------------------------------- visitors
    const here = () => state.player.position.current
    const ahead = (metres) =>
    {
        const [x, , z] = here()
        const r = state.player.rotation
        return { x: x - Math.sin(r) * metres, z: z - Math.cos(r) * metres }
    }
    $('[data-dev="cow"]').addEventListener('click', () =>
    {
        state.karateCow?.summon()
        if(!state.karateCow?.cow)
            notify('She won’t come: you need to be on dry ground 80–420 m from her dojo', { kind: 'info' })
    })
    const bigfoot = () => state.bigfoot?.bigfoot
    $('[data-dev="bigfoot"]').addEventListener('click', () =>
    {
        const b = bigfoot()
        if(!b)
            return notify('No Bigfoot in this valley', { kind: 'info' })
        const spot = ahead(9)
        const [px, , pz] = here()
        Object.assign(b, spot, { mode: 'idle', timer: 6, target: { ...spot }, speed: 0, calm: 0, heading: Math.atan2(px - spot.x, pz - spot.z) })
    })
    $('[data-dev="wave"]').addEventListener('click', () =>
    {
        const b = bigfoot()
        if(b)
            Object.assign(b, { mode: 'wave', timer: 3.2 })
    })
    $('[data-dev="flee"]').addEventListener('click', () =>
    {
        const b = bigfoot()
        if(!b)
            return
        const [px, , pz] = here()
        const away = Math.atan2(b.x - px, b.z - pz)
        Object.assign(b, { mode: 'flee', timer: 6, target: { x: b.x + Math.sin(away) * 60, z: b.z + Math.cos(away) * 60 } })
    })
    let made = 0
    for(const ducks of panel.querySelectorAll('[data-ducks]'))
        ducks.addEventListener('click', () =>
        {
            const flocks = state.ducks?.flocks
            if(!flocks)
                return
            const [px, , pz] = here()
            const wet = (x, z) => { const h = elevation(x, z); return typeof h === 'number' && h < DUCK.deep - 0.4 }
            const many = Number(ducks.dataset.ducks)
            let placed = 0
            for(let ring = 6; ring < 160 && placed < many; ring += 4)
                for(let a = 0; a < Math.PI * 2 && placed < many; a += 0.35)
                {
                    const x = px + Math.sin(a) * ring
                    const z = pz + Math.cos(a) * ring
                    if(!wet(x, z))
                        continue
                    // one with ducklings first (the ids are the dice: try a few for a brood)
                    let flock = null
                    for(let tries = 0; tries < 40; tries++)
                    {
                        flock = createFlock({ id: `dev:${made++}`, x, z, size: 3 + (made % 4) }, `${game.seed}`)
                        if(placed > 0 || flock.brood)
                            break
                    }
                    flocks.set(flock.id, flock)
                    placed++
                    a += 0.6
                }
            notify(placed ? `${placed} duck flock${placed === 1 ? '' : 's'} on the water` : 'No water within 160 m', { kind: 'info' })
        })

    // ---------------------------------------------------------------- go to
    const go = (x, z, lift = 1.2) =>
    {
        const ground = elevation(x, z)
        const p = state.player.position
        p.current[0] = x
        p.current[2] = z
        p.current[1] = (typeof ground === 'number' ? Math.max(ground, 0) : 30) + lift
        p.previous[0] = x
        p.previous[1] = p.current[1]
        p.previous[2] = z
    }
    $('[data-dev="goto"]').addEventListener('change', (event) =>
    {
        const [what, which] = event.target.value.split(':')
        event.target.value = ''
        const dojo = state.dojo
        const cave = state.cave
        const b = bigfoot()
        if(what === 'camp')
            go(state.camp.x + 4, state.camp.z + 4)
        else if(what === 'dojo' && dojo)
        {
            const s = Math.sin(dojo.facing)
            const c = Math.cos(dojo.facing)
            go(dojo.x + 17 * s, dojo.z + 17 * c) // out by the gate
        }
        else if(what === 'hideout' && state.hideout)
            go(state.hideout.door.x, state.hideout.door.z)
        else if(what === 'cave' && cave)
            go(cave.entrance?.x ?? cave.x + Math.sin(cave.facing) * (cave.radius + 4), cave.entrance?.z ?? cave.z + Math.cos(cave.facing) * (cave.radius + 4))
        else if(what === 'bigfoot' && b)
            go(b.home.x + 6, b.home.z + 6)
        else if(what === 'lookout')
        {
            const l = state.lookouts.list[Number(which)]
            go(l.foot.x, l.foot.z)
        }
        else if(what === 'home')
        {
            const h = homes.find((home) => home.letter === which)
            go(h.x + 3, h.z + 3)
        }
    })

    // ---------------------------------------------------------------- you
    const fly = $('[data-dev="fly"]')
    fly.addEventListener('click', () =>
    {
        state.controls.events.emit('cameraModeDown')
        fly.setAttribute('aria-pressed', `${state.player.camera.mode === 2}`)
    })
    $('[data-dev="run"]').addEventListener('change', (event) => { state.player.devSpeed = Number(event.target.value) })
    $('[data-dev="echoes"]').addEventListener('click', () =>
    {
        const c = state.collectibles
        const start = c.count
        for(let i = 0; c.count < start + 25; i++)
            c.collected.add(`dev:${Date.now()}:${i}`)
        c.save()
        c.events.emit('bundle', c.count, 25)
    })
    $('[data-dev="meet"]').addEventListener('click', () =>
    {
        const s = state.sightings
        for(const entry of SHOWCASE_ENTRIES)
            if(!s.met.has(entry.id))
            {
                s.met.add(entry.id)
                s.events.emit('met', entry.id)
            }
        s.save()
        notify('Met everyone: the showcase is full', { kind: 'info' })
    })
    $('[data-dev="animations"]').addEventListener('click', () =>
    {
        close()
        showcase.open({ dev: true })
    })

    // ---------------------------------------------------------------- sounds
    for(const sound of panel.querySelectorAll('[data-sound]'))
        sound.addEventListener('click', () => audio.play(sound.dataset.sound, { volume: 0.8, gap: 0 }))

    // ---------------------------------------------------------------- the valley
    const shown = (button, things) => button.addEventListener('click', () =>
    {
        const on = button.getAttribute('aria-pressed') !== 'true'
        button.setAttribute('aria-pressed', `${on}`)
        for(const thing of things())
            if(thing)
                thing.visible = on
    })
    shown($('[data-dev="grass"]'), () => [view.grass?.mesh])
    shown($('[data-dev="trees"]'), () => [view.scenery?.group, ...(view.scenery?.meshes ?? [])])
    $('[data-dev="forget"]').addEventListener('click', () =>
    {
        const seed = `${game.seed}`
        const keys = Object.keys(localStorage).filter((key) => key.startsWith('echo-valley:') && key.endsWith(`:${seed}`))
        if(!confirm(`Forget everything saved for the valley “${seed}” (${keys.length} saves: friends, echoes, finds, builds)? This cannot be undone.`))
            return
        for(const key of keys)
            localStorage.removeItem(key)
        location.reload()
    })

    // ?animations in the address: straight into the Animation room
    if(new URLSearchParams(location.search).has('animations'))
        setTimeout(() => showcase.open({ dev: true }), 600)

    return { open, close, toggle, isOpen: () => !panel.hidden }
}
