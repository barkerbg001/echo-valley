// Echo Valley: an endless procedurally generated valley, explored on foot in third person.
import Game from '@/Game.js'
import Debug from '@/Debug/Debug.js'
import { audio } from './Audio/audio.js'
import { ambientMix } from './Audio/mix.js'
import { strikesBetween } from '@/State/weatherTimeline.js'
import { SPECIES } from '@/State/wildlifeLogic.js'
import { PROFILES, LETTERS, profile } from '@/characterProfiles.js'
import { POWER_UPS } from '@/State/collectiblesLogic.js'
import { progressText } from '@/State/favoursLogic.js'
import { UPGRADES, KINDS, PRICES } from '@/State/upgradesLogic.js'
import { LAST_SEED_KEY, hasProgress, startingSeed } from '@/State/saveLogic.js'
import { nextSeed } from '@/State/festivalLogic.js'
import { shareLink, shareText, readShared, sharedWelcome } from '@/State/shareLogic.js'
import { KNACKS } from '@/State/knacksLogic.js'
import { campGreeting } from '@/State/chatLogic.js'
import { jobOf, festivalThanks } from '@/State/jobsLogic.js'
import { scrapbook } from '@/State/finaleLogic.js'
import { friendLines, firstNudge } from '@/State/friendsLogic.js'
import { corner as cornerOf, THINGS as CORNER_THINGS, KINDS as CORNER_KINDS, ALL_CORNERS, CORNER } from '@/State/cornersLogic.js'
import { canThrow, THROW } from '@/State/throwLogic.js'
import { NAMES_KEY, PLAYED_KEY, valleyList, keysOf, cleanName, whenPlayed, updated, SEARCH_FROM, prettyName, newValley, againFrom, matching, pickAfter, loadingStep } from './worldsLogic.js'
import { version as VERSION } from '../package.json'
import { DIVE } from '@/State/waterLogic.js'
import { MAP, frame as mapFrame, paint as paintMap, isSeen, area as seenArea } from '@/State/mapLogic.js'
import { terrainSampler } from '@/State/campLogic.js'
import { VALLEY_TYPES, typeOf, nameOf, seedFor } from '@/State/valleyTypes.js'
import { PIECES as BUILD_PIECES, PIECE_KINDS, canAfford, missing, recipeText } from '@/State/buildLogic.js'
import { Vector3 as THREE_VECTOR, DefaultLoadingManager } from 'three'
import { takeUpPostcard, setUpPostcards } from './postcard.js'
import { nextHint, HINT_GAP, ZOOM_PATIENCE } from './hintsLogic.js'
import { createToasts } from './toasts.js'
import { packSaves, unpackSaves, valleysIn } from './saveFileLogic.js'
import { setUpGamepad } from './gamepad.js'
import { createPortraits } from './portraits.js'
import { createIcons } from './icons.js'
import { setUpShowcase, ENTRIES as SHOWCASE_ENTRIES } from './showcase.js'
import { DOJO, senseiWords } from '@/State/dojoLogic.js'
import { HIDEOUT } from '@/State/hideoutLogic.js'
import { setUpDevRoom } from './devRoom.js'
import { petWords } from '@/State/foxFriendLogic.js'
import { MOODS, birdsong, liftWords } from '@/State/moodLogic.js'
import { SETTINGS_KEY, OLD_MUTED_KEY, readSettings, audioSettings, describe } from './settingsLogic.js'

const DEFAULT_SEED = 'p'


// toasts: little cards at the top right that say what just happened (toasts.js)
const notify = createToasts(document.querySelector('.toasts'))

// Settings from the pause menu, kept in this browser for every valley
const settings = (() =>
{
    try { return readSettings(localStorage.getItem(SETTINGS_KEY), localStorage.getItem(OLD_MUTED_KEY)) }
    catch { return readSettings(null) }
})()
const settingsChanged = new Set() // called after any change
function saveSettings()
{
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)) } catch {}
    for(const listener of settingsChanged)
        listener(settings)
}

// The HUD keeps three things on screen; the rest (weather, animals spotted, lookouts) come up for a
// few seconds when they change, unless "Show every count" is on
const hudTimers = new WeakMap()
function flashHud(element)
{
    element.classList.add('is-flashing')
    clearTimeout(hudTimers.get(element))
    hudTimers.set(element, setTimeout(() => element.classList.remove('is-flashing'), 4500))
}
const showHudAll = () => document.querySelector('.ui').classList.toggle('hud-all', !!settings.hudAll)
settingsChanged.add(showHudAll)
showHudAll()
const showBigText = () => document.querySelector('.ui').classList.toggle('is-big-text', !!settings.bigText)
settingsChanged.add(showBigText)
showBigText()
/**
 * Put a character's face on an element (a `.face`): their colour and initial at once, and their
 * portrait as soon as it is drawn.
 */
function showFace(game, element, letter)
{
    element.dataset.letter = letter
    element.style.setProperty('--portrait', PORTRAIT_COLOURS[LETTERS.indexOf(letter) % PORTRAIT_COLOURS.length])
    element.textContent = profile(letter).name.replace(/^(Old|Grandpa|Officer|Captain|Mr\.|Unit)\s+/, '')[0]
    const url = game.portraits?.peek(letter)
    const put = (image) =>
    {
        if(element.dataset.letter !== letter)
            return
        element.style.backgroundImage = `url(${image})`
        element.classList.add('has-portrait')
    }
    if(url)
        put(url)
    else
    {
        element.style.backgroundImage = ''
        element.classList.remove('has-portrait')
        game.portraits?.get(letter).then(put).catch(() => {})
    }
}

/** A compass pointer's words: where it points, and how far (whole metres, or km when far). */
function wayWords(label, name, metres)
{
    label.querySelector('.way-name').textContent = name
    label.querySelector('.way-distance').textContent = metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres)} m`
}
const PORTRAIT_COLOURS = ['#e98d3d', '#5bc8e8', '#7bd389', '#ff7aa2', '#c9a0ff', '#f2b134', '#8fcf6a', '#ff9e5e', '#a9c7e8']

const SKIP_TITLE_KEY = 'echo-valley:skip-title'
/** Go to another valley from inside the game: straight in, without the title screen. */
function goTo(href)
{
    try { sessionStorage.setItem(SKIP_TITLE_KEY, '1') } catch {}
    location.href = href
}

/** The seed in the address, or else the valley played last time, or else the default. */
function readSeed()
{
    let last = null
    try { last = localStorage.getItem(LAST_SEED_KEY) } catch {}
    return startingSeed(new URLSearchParams(location.search).get('seed'), last, DEFAULT_SEED)
}

function hasWebGL()
{
    try
    {
        const canvas = document.createElement('canvas')
        return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'))
    }
    catch
    {
        return false
    }
}

const CHARACTER_KEY = 'echo-valley:character'
// Sensei Moo's portrait on the talk card: a little pixel cow in her headband
const COW_FACE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' shape-rendering='crispEdges'%3E%3Crect width='16' height='16' fill='%23a9d3e8'/%3E%3Crect x='3' y='2' width='2' height='2' fill='%23f0c49a'/%3E%3Crect x='11' y='2' width='2' height='2' fill='%23f0c49a'/%3E%3Crect x='1' y='5' width='2' height='2' fill='%236b4f2b'/%3E%3Crect x='13' y='5' width='2' height='2' fill='%236b4f2b'/%3E%3Crect x='3' y='4' width='10' height='11' fill='%236b4f2b'/%3E%3Crect x='6' y='4' width='4' height='7' fill='%23ffffff'/%3E%3Crect x='3' y='5' width='10' height='1' fill='%23d32f2f'/%3E%3Crect x='4' y='7' width='2' height='2' fill='%23111111'/%3E%3Crect x='10' y='7' width='2' height='2' fill='%23111111'/%3E%3Crect x='4' y='10' width='8' height='4' fill='%23f7a1a8'/%3E%3Crect x='5' y='11' width='1' height='1' fill='%234a3520'/%3E%3Crect x='10' y='11' width='1' height='1' fill='%234a3520'/%3E%3C/svg%3E"
const root = document.querySelector('.game')
const loading = document.querySelector('.loading')
const seed = readSeed()
// carrying on with the last valley: put it in the address, so the link shares this valley
if(!new URLSearchParams(location.search).get('seed') && seed !== DEFAULT_SEED)
{
    const url = new URL(location.href)
    url.searchParams.set('seed', seed)
    history.replaceState(null, '', url)
}

// Seed box (in the pause menu's Valley tab, as games keep the seed out of the way): changing it
// reloads the valley with another seed (shareable URL)
const seedForm = document.querySelector('.seed')
const seedInput = seedForm.querySelector('input')
seedInput.value = seed
seedInput.placeholder = DEFAULT_SEED
seedForm.addEventListener('submit', (event) =>
{
    event.preventDefault()
    const next = seedInput.value.trim()
    const url = new URL(location.href)
    if(next) url.searchParams.set('seed', next)
    else url.searchParams.delete('seed')
    goTo(url.toString())
})
// Typing a seed must not move the player
seedInput.addEventListener('keydown', (event) => event.code !== 'Escape' && event.stopPropagation()) // Esc still closes the menu
seedInput.addEventListener('keyup', (event) => event.stopPropagation())

if(!hasWebGL())
{
    loading.textContent = '3D graphics are not available in this browser, so the valley cannot be shown.'
}
else
{
    // debug tools are downloaded only when debug is on
    (Debug.wanted ? Debug.load() : Promise.resolve()).then(start)
}

function start()
{
    const postcard = takeUpPostcard(seed) // opened from a postcard: start where it was taken
    const game = new Game({ seed, character: localStorage.getItem(CHARACTER_KEY) ?? 'a' })
    // your valleys: this one was played just now
    try { localStorage.setItem(PLAYED_KEY, updated(localStorage.getItem(PLAYED_KEY), `${seed}`, Date.now())) } catch {}
    root.append(game.view.renderer.instance.domElement)
    game.portraits = createPortraits(game) // every character's face, drawn once (portraits.js)
    game.icons = createIcons(game) // found things and camp pieces, drawn once (icons.js)
    window.__valley = game

    // The loading bar fills as the ground is laid, and goes once there is ground underfoot
    let shownFraction = 0
    const showLoading = (step) =>
    {
        shownFraction = Math.max(shownFraction, step.fraction) // it only ever fills up
        loading.dataset.words = step.words
        loading.dataset.fraction = `${shownFraction}`
        loading.setAttribute('aria-valuenow', `${Math.round(shownFraction * 100)}`)
        loading.querySelector('.loading-words').textContent = step.words
        loading.querySelector('.loading-bar span').style.width = `${shownFraction * 100}%`
    }
    // Every shader compiled behind the veil (Renderer.warmUp), and again once late models are in
    const warmUpShaders = () => game.view.renderer.warmUp(Object.values(game.view.ducks?.sources ?? {}).map((gltf) => gltf.scene))
    let modelsLoading = 0
    let modelsWaited = 0
    let warmTimer = null
    DefaultLoadingManager.onStart = DefaultLoadingManager.onProgress = (url, loaded, total) => { modelsLoading = total - loaded }
    DefaultLoadingManager.onLoad = () =>
    {
        modelsLoading = 0
        // a moment for the loaded models to be put in the scene first
        clearTimeout(warmTimer)
        warmTimer = setTimeout(warmUpShaders, 300)
    }
    const waitForTerrain = () =>
    {
        const elevation = game.state.chunks.getElevationForPosition(game.state.player.position.current[0], game.state.player.position.current[2])
        const chunks = [...game.state.chunks.allChunks.values()]
        const here = typeof elevation === 'number'
        showLoading(loadingStep({ total: chunks.length, ready: chunks.filter((chunk) => chunk.ready).length, here }))
        // and the models still on their way (dojo, ducks, Bigfoot...), for a few seconds at most, so
        // their shaders are made now rather than in a stutter as each comes into sight
        if(here && !modelsWaited)
            modelsWaited = performance.now()
        const modelsDone = !modelsLoading || performance.now() - modelsWaited > 4000
        if((here && modelsDone) || performance.now() > 15000)
        {
            warmUpShaders()
            showLoading(loadingStep({ here: true }))
            loading.classList.add('is-hidden')
            // a moment more for the ground round about, then the veil lifts (no bare sky first)
            setTimeout(() => document.querySelector('.valley-veil')?.classList.add('is-hidden'), 350)
        }
        else
            setTimeout(waitForTerrain, 120)
    }
    waitForTerrain()

    setUpTouchPad(game)
    setUpWeatherLabel(game)
    setUpSpotted(game)
    setUpCharacter(game)
    setUpCollectibles(game)
    setUpCamp(game)
    setUpFavours(game, setUpStone(game))
    setUpFestival(game)
    setUpSound(game)
    setUpSaving(game)
    setUpSharing(game)
    setUpLookouts(game)
    setUpCave(game)
    setUpDojo(game)
    setUpHideout(game)
    setUpKnacks(game)
    setUpCampChat(game)
    setUpCampJobs(game)
    setUpVoices(game)
    setUpMood(game)
    setUpCorners(game)
    setUpHotbar(game)
    setUpSwimming(game)
    setUpBigfoot(game)
    setUpDucks(game)
    setUpBlobs(game)
    setUpBuilds(game)
    setUpFriends(game)
    setUpSaveFiles(game)
    game.state.foxFriend.events.on('pet', (name, times) =>
    {
        game.view.player.playOnce('pick-up') // reaching down for a scratch
        audio.play('place', { volume: 0.5, rate: 1.9, gap: 0.05 })
        setTimeout(() => audio.play('place', { volume: 0.45, rate: 2.3, gap: 0.05 }), 160)
        notify(petWords(name, times), { kind: 'friend', key: 'pet' })
    })
    game.state.foxFriend.events.on('befriend', (name) =>
    {
        setTimeout(() => notify({ title: `${name} the fox is your friend now`, detail: 'It will follow you about the valley' }, { kind: 'wildlife' }), 1800)
    })
    setUpPostcards(game, postcard, audio)
    setUpHelp(game)
    const menu = setUpMenu(game)
    setUpMouseLook(game, menu)
    setUpTitle(game, menu)
    setUpGamepad(game, menu, notify)
    setUpCamera(game)
    setUpMap(game, menu)
    setUpValleyTypes(game, menu)
    const showcase = setUpShowcase({ blobs: game.view.blobs, cows: game.view.karateCow, audio, met: () => game.state.sightings.met })
    // the first duck or blob ever met says so (animals have their own "spotted", Bigfoot his wave)
    game.state.sightings.events.on('met', (id) =>
    {
        const entry = SHOWCASE_ENTRIES.find((e) => e.id === id)
        if(entry && (entry.blob || id === 'drake' || id === 'hen'))
            notify({ title: `You met a ${entry.name.toLowerCase()}`, detail: 'See it in Options → Model showcase' }, { kind: 'wildlife' })
    })
    document.querySelector('.showcase-open').addEventListener('click', () => showcase.open())
    setUpDevRoom(game, { audio, showcase, notify, menu })

    // the karate cow's moos, chops and the big HI-YAH
    const cow = game.state.karateCow
    cow.events.on('moo', () => audio.play('moo', { volume: 0.7, gap: 1 }))
    cow.events.on('chop', ({ count }) =>
    {
        audio.play('whoosh', { volume: 0.4, rate: 2, gap: 0.05 })
        setTimeout(() => audio.play('knock', { volume: 0.55, rate: 1.2 + count * 0.15, gap: 0.05 }), 60)
        // and her four calves, a beat late, with their little hooves
        for(const [i, late] of [100, 180, 260, 340].entries())
            setTimeout(() => audio.play('knock', { volume: 0.18, rate: 2.1 + i * 0.12, gap: 0.02 }), 60 + late)
    })
    cow.events.on('hiyah', () =>
    {
        if(localStorage.getItem('echo-valley:met-cow') !== '1')
        {
            localStorage.setItem('echo-valley:met-cow', '1')
            notify({ title: 'HI-YAH!', detail: 'The karate cow got you. Find her dojo to train, or run next time: she can’t keep up' }, { kind: 'wildlife' })
        }
    })
    if(import.meta.env.DEV)
        window.__karateCow = { summon: () => cow.summon(), get cow() { return cow.cow } } // for trying her out while developing
}

function setUpTouchPad(game)
{
    const down = game.state.controls.keys.down
    for(const button of document.querySelectorAll('.touch-pad [data-key]'))
    {
        const key = button.dataset.key
        const press = (event) =>
        {
            event.preventDefault()
            event.stopPropagation()
            down[key] = true
            game.state.controls.events.emit(`${key}Down`) // so a tap on Jump jumps, and a second tap double-jumps
        }
        const release = (event) =>
        {
            event.preventDefault()
            event.stopPropagation()
            if(!down[key])
                return
            down[key] = false
            game.state.controls.events.emit(`${key}Up`) // letting go of ▲ ends a double-tap run
        }
        button.addEventListener('pointerdown', press)
        button.addEventListener('pointerup', release)
        button.addEventListener('pointerleave', release)
        button.addEventListener('pointercancel', release)
    }
}

function setUpWeatherLabel(game)
{
    const label = document.querySelector('.weather-label')
    const weather = game.state.weather
    label.addEventListener('pointerdown', (event) => event.stopPropagation())
    label.addEventListener('click', () => weather.next())
    let shown = ''
    setInterval(() =>
    {
        if(weather.label !== shown)
        {
            const first = shown === ''
            shown = weather.label
            label.querySelector('.weather-text').textContent = shown
            if(!first)
                flashHud(label)
        }
    }, 250)
}

/**
 * The sky lookouts: a counter in the top bar, a word at the foot of each trail about whether you
 * can climb it yet (and what would help), and the echoes waiting at the top.
 */
function setUpLookouts(game)
{
    const lookouts = game.state.lookouts
    const counter = document.querySelector('.lookouts')
    const total = lookouts.list.length
    const show = () =>
    {
        counter.querySelector('.lookouts-text').textContent = `Lookouts ${lookouts.count} / ${total}`
        flashHud(counter)
        counter.classList.toggle('is-done', lookouts.count === total)
    }
    show()

    const upgrades = game.state.upgrades
    lookouts.events.on('foot', (lookout, can) =>
    {
        if(can)
        {
            notify(`${lookout.name}: hop up the floating stones to the lookout at the top`, { kind: 'place' })
            return
        }
        // what would get you up: the next jump upgrade, a Spring, or the Feather
        const reach = (extra) => lookouts.canClimb(lookout, extra)
        const jumpLevel = upgrades.levels.jump ?? 0
        let help = 'come back once your jumps have grown'
        const knacks = game.state.knacks
        if(knacks.wouldTeach('r') && reach({ leap: true }))
            help = `help ${profile('r').name}: their ${KNACKS.r.name.toLowerCase()} would get you up`
        else if(lookout.tier.feather && reach({ feather: true }))
            help = 'grab the Feather by the first stone, then climb before it wears off'
        else if(jumpLevel < 2 && reach({ jump: 2 }))
            help = 'springier jumps from the echo stone would get you up'
        else if(reach({ spring: true }))
            help = 'a Spring power-up would get you up'
        else if(jumpLevel < 2 && reach({ jump: 2, spring: true }))
            help = 'springier jumps and a Spring together would get you up'
        else if(lookout.tier.feather && reach({ jump: 2, feather: true }))
            help = 'springier jumps and the Feather by the first stone would get you up'
        else if(reach({ jump: 2, spring: true, feather: true }))
            help = 'it will take springier jumps, a Spring and a Feather'
        notify(`${lookout.name}: too high for now. ${help[0].toUpperCase()}${help.slice(1)}`, { kind: 'place' })
    })

    lookouts.events.on('reach', (lookout, echoes) =>
    {
        show()
        audio.play('place', { volume: 0.9, rate: 1.2, gap: 0.1 })
        setTimeout(() => audio.play('place', { volume: 0.8, rate: 1.6, gap: 0.1 }), 140)
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 2.1, gap: 0.1 }), 280)
        notify(lookouts.count === total
            ? `Every lookout climbed! +${echoes} echoes, and the whole valley below you`
            : `Lookout reached: +${echoes} echoes. What a view`, { kind: 'place' })
    })
}

/**
 * Controls, the cosy way: one small hint at a time (walk, then look, jump, zoom), each ticking off
 * as it is tried, then a last line saying where every control lives (the menu's Controls page, or
 * H). Learned hints are not shown again; Options can turn them off, and turning them back on
 * shows them again from the start.
 */
function setUpHelp(game)
{
    const LEARNED_KEY = 'echo-valley:learned'
    const touch = matchMedia('(pointer: coarse)').matches
    const hint = document.querySelector('.first-steps')
    const steps = Object.fromEntries([...hint.querySelectorAll('.step')].map((step) => [step.dataset.step, step]))
    if(touch)
    {
        steps.walk.textContent = 'Use the pad to walk'
        steps.jump.textContent = 'Jump to hop'
        steps.look.textContent = 'Drag to look around'
        steps.zoom.textContent = 'Pinch to zoom'
        steps.more.textContent = 'Every control: tap your portrait, then Menu'
    }
    else if(settings.mouseLook)
        steps.look.textContent = 'Click, then move the mouse to look'

    const state = game.state
    const done = new Set()
    let showing = null
    let running = false
    let timer = 0
    let zoomWait = 0

    const show = (name) =>
    {
        showing = name
        for(const [key, step] of Object.entries(steps))
        {
            step.classList.toggle('is-now', key === name)
            step.classList.remove('is-done')
        }
        hint.classList.remove('is-leaving')
        hint.hidden = !name
    }
    const hide = () =>
    {
        hint.classList.add('is-leaving')
        setTimeout(() => { if(hint.classList.contains('is-leaving')) hint.hidden = true }, 1200)
    }
    const stop = () =>
    {
        running = false
        clearInterval(timer)
        clearTimeout(zoomWait)
        showing = null
        hint.hidden = true
    }
    const next = () =>
    {
        if(!running)
            return
        const name = nextHint(done)
        if(name)
        {
            show(name)
            if(name === 'zoom')
                zoomWait = setTimeout(() => tick('zoom'), ZOOM_PATIENCE)
            return
        }
        // all tried: say where the rest are, then go
        try { localStorage.setItem(LEARNED_KEY, '1') } catch {}
        show('more')
        setTimeout(() => { if(showing === 'more') { hide(); running = false; clearInterval(timer) } }, 5000)
    }
    const tick = (name) =>
    {
        if(!running || done.has(name))
            return
        done.add(name)
        if(showing !== name)
            return
        steps[name].classList.add('is-done')
        showing = null
        setTimeout(next, HINT_GAP)
    }
    const begin = () =>
    {
        let learned = false
        try { learned = localStorage.getItem(LEARNED_KEY) === '1' } catch {}
        if(learned || !settings.controlHints || running)
            return
        running = true
        done.clear()
        let walked = 0
        timer = setInterval(() =>
        {
            if(state.player.groundSpeed > 1 && !state.player.jump.airborne)
                walked += 0.25
            if(walked > 1.5)
                tick('walk')
            if(state.controls.pointer.dragged)
                tick('look')
            const orbit = state.player.camera.thirdPerson.orbit
            if(Math.abs(orbit.targetDistance - 8) > 0.6)
                tick('zoom')
        }, 250)
        setTimeout(next, 1000)
    }
    state.player.events.on('jump', () => tick('jump'))

    begin()
    // Options: off hides them; back on shows them again from the start
    let wanted = settings.controlHints
    settingsChanged.add(() =>
    {
        if(settings.controlHints === wanted)
            return
        wanted = settings.controlHints
        if(!wanted)
            stop()
        else
        {
            try { localStorage.removeItem(LEARNED_KEY) } catch {}
            begin()
        }
    })

    const panel = document.querySelector('.help-panel')
    const button = document.querySelector('.help-button')
    const toggle = (open = panel.hidden) =>
    {
        panel.hidden = !open
        button.setAttribute('aria-expanded', `${open}`)
    }
    button.addEventListener('click', () => toggle())
    panel.querySelector('.close').addEventListener('click', () => toggle(false))
    window.addEventListener('keydown', (event) =>
    {
        if(event.target instanceof HTMLInputElement || event.repeat)
            return
        if(event.code === 'KeyH')
            toggle()
        else if(event.code === 'Escape' && !panel.hidden)
            toggle(false)
    })
}

/**
 * The pause menu (Esc, or ☰): the valley holds still behind a warm card with the sound and camera
 * settings, and shortcuts to the character, sharing, a new valley and the controls. Settings are
 * kept in this browser for every valley.
 */
function setUpMenu(game)
{
    const menu = document.querySelector('.pause-menu')
    const form = menu.querySelector('.pause-settings')
    const button = document.querySelector('.menu-button')
    const resume = menu.querySelector('.pause-resume')
    const time = game.state.time

    // each bar shows its own words: "Music: 80%", "Calm camera: On"
    const show = () =>
    {
        for(const [name, value] of Object.entries(settings))
        {
            const input = form.elements[name]
            if(!input)
                continue
            const bar = input.closest('.bar')
            const label = bar.dataset.label
            if(input.type === 'checkbox')
            {
                input.checked = value
                bar.classList.toggle('is-on', value)
                bar.querySelector('.bar-text').textContent = `${label}: ${value ? 'On' : 'Off'}`
            }
            else
            {
                input.value = value
                const words = describe(name, value)
                const [min, max] = [Number(input.min), Number(input.max)]
                bar.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`)
                bar.querySelector('.bar-text').textContent = `${label}: ${words}`
                input.setAttribute('aria-valuetext', words)
            }
        }
    }
    // pages (the menu, the options) and the options' tabs
    const page = (name) =>
    {
        for(const section of menu.querySelectorAll('.pause-page'))
            section.hidden = section.dataset.page !== name
        menu.querySelector(`.pause-page[data-page="${name}"] .bar`)?.focus()
    }
    for(const link of menu.querySelectorAll('[data-page-to]'))
        link.addEventListener('click', () => page(link.dataset.pageTo))
    // each page's tabs switch that page's panels only
    for(const tab of menu.querySelectorAll('[role=tab]'))
        tab.addEventListener('click', () =>
        {
            const section = tab.closest('.pause-page')
            for(const other of section.querySelectorAll('[role=tab]'))
                other.setAttribute('aria-selected', `${other === tab}`)
            for(const panel of section.querySelectorAll('.pause-tab'))
                panel.hidden = panel.dataset.tab !== tab.dataset.tab
        })
    settingsChanged.add(show)

    const open = () =>
    {
        const state = game.state
        menu.querySelector('.pause-where').textContent =
            `${valleyLabel(game.seed)} · ${state.favours.campCount} / ${state.favours.others.length} friends at camp · ${state.lookouts.count} / ${state.lookouts.list.length} lookouts`
            + (state.weather.moodStrength > 0 ? ` · ${MOODS[state.weather.mood].name}, ${state.weather.moodStage ? 'lifting' : 'not lifted yet'}` : '')
        const knacks = state.knacks.list
        const known = menu.querySelector('.pause-knacks')
        known.textContent = knacks.length ? `Knacks: ${knacks.map((k) => `${k.name} (from ${profile(k.letter).name})`).join(' · ')}` : ''
        known.hidden = !knacks.length
        show()
        page('main')
        menu.hidden = false
        time.paused = true
        // let go of every key, so nothing carries on walking after the menu
        for(const name of Object.keys(state.controls.keys.down))
            state.controls.keys.down[name] = false
        resume.focus()
    }
    const resumed = new Set()
    const close = () =>
    {
        menu.hidden = true
        time.paused = false
    }

    form.addEventListener('input', (event) =>
    {
        const input = event.target
        settings[input.name] = input.type === 'checkbox' ? input.checked : Number(input.value)
        saveSettings()
    })
    // a switch flips with a click anywhere on its bar (the label does that), and with Enter too
    form.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Enter' && event.target.type === 'checkbox')
        {
            event.preventDefault()
            event.target.click()
        }
    })
    form.addEventListener('submit', (event) => event.preventDefault())
    resume.addEventListener('click', () =>
    {
        close()
        for(const listener of resumed)
            listener()
    })
    button.addEventListener('click', () => (menu.hidden ? open() : close()))
    // a click on the dimmed valley outside the card goes back to it
    menu.addEventListener('pointerdown', (event) =>
    {
        event.stopPropagation()
        if(event.target === menu)
            close()
    })
    menu.addEventListener('keydown', (event) =>
    {
        if(event.code !== 'Escape')
            event.stopPropagation() // typing in the menu does not move the player
    })
    // the Valley tab: copy the seed (the button says so), and sharing closes the menu to show its link
    const copy = menu.querySelector('.seed-copy')
    copy.addEventListener('click', async () =>
    {
        try
        {
            await navigator.clipboard.writeText(game.seed)
            copy.textContent = 'Copied!'
        }
        catch
        {
            const input = menu.querySelector('.seed input')
            input.focus()
            input.select()
            copy.textContent = 'Selected: press Ctrl+C'
        }
        setTimeout(() => { copy.textContent = 'Copy seed' }, 1800)
    })
    menu.querySelector('.seed-share').addEventListener('click', close)

    menu.querySelector('.pause-grid').addEventListener('click', (event) =>
    {
        const action = event.target.closest('[data-action]')?.dataset.action
        if(!action)
            return
        close()
        const click = (selector) => document.querySelector(selector)?.click()
        if(action === 'character') click('.character-button')
        if(action === 'share') click('.seed-share')
        if(action === 'random') click('.seed-random')
        if(action === 'help') click('.help-button')
        if(action === 'postcard') click('.postcard-button')
    })

    // Esc opens the menu, unless it is closing something else; Esc again goes back to the valley
    let otherOpen = false
    window.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Escape')
            otherOpen = [...document.querySelectorAll('.ui [role=dialog]')].some((dialog) => dialog !== menu && !dialog.hidden)
    }, { capture: true })
    window.addEventListener('keydown', (event) =>
    {
        if(event.code !== 'Escape' || event.repeat)
            return
        if(!menu.hidden && menu.querySelector('[data-page="main"]').hidden)
            page('main')
        else if(!menu.hidden)
            close()
        else if(!otherOpen && !(event.target instanceof HTMLInputElement))
            open()
    })
    // leaving the tab pauses too, so the valley waits
    document.addEventListener('visibilitychange', () =>
    {
        if(document.hidden && menu.hidden)
            open()
    })
    return { open, close, isOpen: () => !menu.hidden, onResume: (listener) => resumed.add(listener), openPage: (name) => { open(); page(name) } }
}

/**
 * Mouse look (the default with a mouse; off in the menu means drag to look instead): a click on
 * the valley takes the mouse, and from then on the camera follows it with no button held. Esc
 * frees the mouse and opens the pause menu, as in most 3D games; any card or panel that opens
 * frees it too, so its buttons can be clicked. Touch screens always drag.
 */
function setUpMouseLook(game, menu)
{
    const viewport = game.state.viewport
    const touch = matchMedia('(pointer: coarse)').matches
    const on = () => settings.mouseLook && !touch
    let releasing = false // freed on purpose: do not open the menu for it
    const free = () =>
    {
        if(!document.pointerLockElement)
            return
        releasing = true
        document.exitPointerLock()
    }
    const anyOpen = () => [...document.querySelectorAll('.ui [role=dialog]')].some((dialog) => !dialog.hidden)

    const show = () =>
    {
        document.body.classList.toggle('is-mouse-look', on())
        const help = document.querySelector('.help-look')
        if(help)
        {
            help.textContent = on() ? 'Mouse' : 'Drag'
            document.querySelector('.help-look-what').textContent = on() ? 'Look around (click the valley first; Esc frees the mouse)' : 'Look around'
        }
        if(!on())
            free()
        controls.pointer.follow = on() && refused
    }
    const controls = game.state.controls
    let refused = false // the browser will not lock the pointer here
    show()
    settingsChanged.add(show)
    document.addEventListener('pointerlockerror', () =>
    {
        if(refused || !on())
            return
        refused = true
        show()
        try
        {
            if(localStorage.getItem('echo-valley:told-follow') !== '1')
                notify('The camera follows your mouse while it is over the valley', { kind: 'info' })
            localStorage.setItem('echo-valley:told-follow', '1')
        }
        catch {}
    })

    window.addEventListener('pointerdown', (event) =>
    {
        if(on() && event.target?.tagName === 'CANVAS' && event.pointerType === 'mouse' && event.button === 0 && !document.pointerLockElement && !anyOpen())
            viewport.pointerLock.activate()
    })
    // P still toggles it by hand
    game.state.controls.events.on('pointerLockDown', () => { if(document.pointerLockElement) releasing = true })

    document.addEventListener('pointerlockchange', () =>
    {
        const locked = !!document.pointerLockElement
        document.body.classList.toggle('is-looking', locked)
        if(locked)
            return
        // let go by the browser (Esc): pause, as most games do
        if(!releasing && !menu.isOpen() && !anyOpen())
            menu.open()
        releasing = false
    })

    // a card or panel opening frees the mouse, so its buttons can be clicked
    const observer = new MutationObserver(() =>
    {
        if(document.pointerLockElement && anyOpen())
            free()
    })
    for(const dialog of document.querySelectorAll('.ui [role=dialog]'))
        observer.observe(dialog, { attributes: true, attributeFilter: ['hidden'] })

    // back to the valley from the menu: take the mouse again (a click there counts as the gesture it needs)
    menu.onResume(() =>
    {
        if(on())
            viewport.pointerLock.activate()
    })
}

/** The camera follows the pause menu's settings. */
function setUpCamera(game)
{
    const apply = () => Object.assign(game.state.player.camera.thirdPerson.options, {
        sensitivity: settings.sensitivity,
        invert: settings.invert,
        calm: settings.calm,
    })
    apply()
    settingsChanged.add(apply)
}

/**
 * Friends at camp chatting: a speech bubble over whoever is talking, while you are close enough to
 * see them. The conversations themselves are in CampChat.js.
 */
function setUpCampChat(game)
{
    const chat = game.state.campChat
    const bubble = document.querySelector('.chat-bubble')
    const who = bubble.querySelector('.chat-who')
    const text = bubble.querySelector('.chat-text')
    const point = new THREE_VECTOR()
    // a friend's word about a thrown mushroom comes first, over the camp chat, for a moment
    let reaction = null // { who, text, person, until }
    game.state.corners.events.on('react', (person, kind, line) =>
    {
        reaction = { who: person.character, text: line, person, until: performance.now() + 2600 }
        audio.play('place', { volume: kind === 'bonk' ? 0.5 : 0.3, rate: kind === 'bonk' ? 0.7 : 1.6, gap: 0.05 })
    })
    let shown = null
    const fill = (line) =>
    {
        if(shown === line)
            return
        shown = line
        who.textContent = profile(line.who).name
        showFace(game, bubble.querySelector('.chat-face'), line.who)
        text.textContent = line.text
    }
    const place = () =>
    {
        requestAnimationFrame(place)
        if(reaction && performance.now() > reaction.until)
            reaction = null
        const line = reaction ?? chat.current
        if(!line)
        {
            bubble.hidden = true
            return
        }
        fill(line)
        let speaker = reaction ? (game.state.wanderers.people.has(reaction.person.id) ? reaction.person : null) : null
        if(!reaction)
            for(const person of game.state.wanderers.people.values())
                if(person.resident && person.settled && person.character === line.who)
                    speaker = person
        const camera = game.view.camera.instance
        if(!speaker)
        {
            bubble.hidden = true
            return
        }
        const ground = game.state.chunks.getElevationForPosition(speaker.x, speaker.z) ?? game.state.camp.y
        point.set(speaker.x, ground + 2.1, speaker.z).project(camera)
        const far = camera.position.distanceTo({ x: speaker.x, y: ground, z: speaker.z }) > 45
        if(point.z > 1 || far)
        {
            bubble.hidden = true
            return
        }
        bubble.hidden = false
        bubble.style.left = `${(point.x * 0.5 + 0.5) * window.innerWidth}px`
        bubble.style.top = `${(-point.y * 0.5 + 0.5) * window.innerHeight}px`
    }
    place()
}

/**
 * Remembered voices: a card with the line when you walk into one, and the journal of every voice
 * heard (in every valley) on its own page of the pause menu.
 */
function setUpVoices(game)
{
    const voices = game.state.voices
    const card = document.querySelector('.voice-card')
    const chapter = card.querySelector('.voice-chapter')
    const text = card.querySelector('.voice-text')
    const count = card.querySelector('.voice-count')
    const open = document.querySelector('.voices-open')
    const where = document.querySelector('.voices-where')
    const list = document.querySelector('.voices-journal')
    let fadeTimer = 0
    let hideTimer = 0

    const hide = () =>
    {
        card.classList.add('is-fading')
        clearTimeout(hideTimer)
        hideTimer = setTimeout(() => { card.hidden = true }, 800)
    }
    card.addEventListener('click', hide)

    const render = () =>
    {
        const book = voices.journal
        open.textContent = 'Journal'
        const left = voices.left
        where.textContent = left.count
            ? `This valley still holds ${left.count} voice${left.count === 1 ? '' : 's'}: ${left.words}. Other valleys hold others.`
            : 'You have heard every voice this valley holds. Other valleys hold others.'
        list.replaceChildren(...book.chapters.flatMap((part) =>
        {
            const head = document.createElement('h3')
            head.classList.toggle('is-whole', part.whole)
            const name = document.createElement('span')
            name.textContent = part.title
            const got = document.createElement('span')
            got.textContent = part.whole ? 'all heard' : `${part.count} of ${part.lines.length}`
            head.append(name, got)
            const lines = document.createElement('ol')
            for(const [i, line] of part.lines.entries())
                if(line.heard)
                {
                    const item = document.createElement('li')
                    item.value = i + 1
                    item.textContent = `“${line.text}”`
                    lines.append(item)
                }
            const unheard = part.lines.length - part.count
            if(unheard)
            {
                const item = document.createElement('li')
                item.className = 'is-unheard'
                item.textContent = part.count ? `${unheard} more still to find` : `${unheard} voices still to find`
                lines.append(item)
            }
            return [head, lines]
        }))
    }
    render()
    open.addEventListener('click', render)

    voices.events.on('hear', (place, line, first) =>
    {
        // a soft falling chime
        audio.play('place', { volume: 0.7, rate: 1.8, gap: 0.05 })
        setTimeout(() => audio.play('place', { volume: 0.6, rate: 1.35, gap: 0.05 }), 220)
        setTimeout(() => audio.play('place', { volume: 0.55, rate: 1.0, gap: 0.05 }), 460)
        const book = voices.journal
        const left = voices.left.count
        chapter.textContent = `${line.title} · ${line.index + 1} of ${line.of}`
        text.textContent = `“${line.text}”`
        const part = book.chapters.find((c) => c.id === line.chapter)
        const news = !first ? 'Heard before' : part?.whole ? `You have heard all of “${line.title}”` : `Voices heard: ${book.count} of ${book.total}`
        count.textContent = `${news} · ${left ? `${left} more in this valley` : 'the last one in this valley'}`
        clearTimeout(fadeTimer)
        clearTimeout(hideTimer)
        card.hidden = false
        card.classList.remove('is-fading')
        fadeTimer = setTimeout(hide, 6000 + line.text.length * 45)
        render()
    })
}

/** What a friend at camp says about their corner: the one they would love, or the one that is theirs. */
function wishFor(game, letter)
{
    const corners = game.state.corners
    const name = profile(letter).name
    if(corners.claimed[letter])
        return `The ${cornerOf(corners.claimed[letter]).name} is ${name}’s corner now.`
    const wish = cornerOf(corners.tastes[letter])
    return wish ? `${name} would love a corner at camp: ${wish.name}, made of ${wish.recipe}.` : ''
}

/**
 * Building (State/Builds.js): B opens a panel of camp pieces with what each is made of; choosing one
 * starts placing it, with a bar saying how (R turns, Q places, B or Esc stops) and why it can't go
 * somewhere. Words and sounds for building, taking apart and running short.
 */
function setUpBuilds(game)
{
    const builds = game.state.builds
    const corners = game.state.corners
    const panel = document.querySelector('.build-panel')
    const list = panel.querySelector('.build-list')
    const bar = document.querySelector('.build-bar')
    const what = bar.querySelector('.build-what')
    const problem = bar.querySelector('.build-problem')
    const ICONS = { bench: '🪑', fence: '🚧', stones: '🪨', planter: '🪴', lamp: '🏮', chime: '🐚', stool: '🪵', table: '🍽️', cairn: '🗿', arch: '🌸', birdbath: '🐦', well: '🪣', signpost: '🪧', scarecrow: '🌾', rug: '🧺', toadstools: '🍄', rockpool: '💧', woodpile: '🪓' }

    const render = () =>
    {
        list.replaceChildren(...PIECE_KINDS.map((piece) =>
        {
            const spec = BUILD_PIECES[piece]
            const can = canAfford(corners.inventory, piece)
            const button = document.createElement('button')
            button.type = 'button'
            button.className = `build-item${can ? '' : ' is-short'}`
            button.innerHTML = `<span class="build-icon"></span><span class="build-name"></span><span class="build-needs"></span>`
            const icon = button.querySelector('.build-icon')
            const picture = game.icons?.piece(piece)
            if(picture)
                icon.style.backgroundImage = `url(${picture})`
            else
                icon.textContent = ICONS[piece] ?? '•'
            button.querySelector('.build-name').textContent = spec.name
            button.querySelector('.build-needs').textContent = can ? recipeText(piece) : `${recipeText(piece)} · need ${missing(corners.inventory, piece)}`
            button.title = spec.about
            button.addEventListener('click', () =>
            {
                if(!canAfford(corners.inventory, piece))
                {
                    notify(`${spec.name}: you need ${missing(corners.inventory, piece)}. Walk over found things to collect them`, { kind: 'corner', key: 'build' })
                    return
                }
                closePanel()
                builds.enter(piece)
            })
            return button
        }))
    }
    const openPanel = () =>
    {
        if(game.state.time.paused && !panel.hidden)
            return
        builds.leave()
        render()
        panel.hidden = false
        document.exitPointerLock?.()
        panel.querySelector('.build-item:not(.is-short)')?.focus()
    }
    const closePanel = () => { panel.hidden = true }
    panel.querySelector('.build-close').addEventListener('click', closePanel)

    game.state.controls.events.on('buildDown', () =>
    {
        if(document.querySelector('.title-screen')?.hidden === false || document.querySelector('.pause-menu')?.hidden === false)
            return
        if(builds.mode)
            builds.leave()
        else if(!panel.hidden)
            closePanel()
        else
            openPanel()
    })
    window.addEventListener('keydown', (event) =>
    {
        if(event.code !== 'Escape')
            return
        if(!panel.hidden)
            closePanel()
        else if(builds.mode)
            // a moment later: with mouse-look on, Esc also lets go of the mouse, and the pause
            // menu only stays shut while the placing bar is still up when that happens
            setTimeout(() => builds.leave(), 250)
    })
    bar.querySelector('.build-turn').addEventListener('click', () => builds.rotate())
    bar.querySelector('.build-place').addEventListener('click', () => builds.place())
    bar.querySelector('.build-done').addEventListener('click', () => builds.leave())

    builds.events.on('mode', (mode) =>
    {
        bar.hidden = !mode
        if(mode)
            what.textContent = `Placing: ${BUILD_PIECES[mode.piece].name}`
    })
    let shown = null
    const watch = () =>
    {
        requestAnimationFrame(watch)
        const reason = builds.preview?.problem ?? ''
        if(reason !== shown)
        {
            shown = reason
            problem.textContent = reason
            bar.classList.toggle('is-blocked', !!reason)
        }
    }
    watch()

    builds.events.on('built', (built, first) =>
    {
        audio.play('knock', { volume: 0.7, gap: 0.05 })
        game.view.player.playOnce('interact-right', 1, true)
        if(first)
            notify({ title: `You built a ${BUILD_PIECES[built.piece].name.toLowerCase()}!`, detail: `Your first one in this valley: +3 echoes` }, { kind: 'corner' })
    })
    builds.events.on('blocked', (reason) => notify(reason, { kind: 'corner', key: 'build' }))
    builds.events.on('short', (piece) => notify(`${BUILD_PIECES[piece].name}: you need ${missing(corners.inventory, piece)}`, { kind: 'corner', key: 'build' }))
    builds.events.on('apart', (piece) =>
    {
        audio.play('knock', { volume: 0.5, rate: 1.25, gap: 0.05 })
        game.view.player.playOnce('pick-up', 0.5)
        notify(`Took the ${BUILD_PIECES[piece.piece].name.toLowerCase()} apart: ${recipeText(piece.piece)} back in your hotbar`, { kind: 'corner', key: 'build' })
    })
    builds.events.on('full', () => notify('No room in your hotbar to take that apart', { kind: 'corner', key: 'build' }))
}

/**
 * Bigfoot: a word the first time you come across his footprints (and how to creep up on him), a
 * crash and a word when he runs off, and when you meet him, the news, the echoes and his gift.
 */
function setUpBigfoot(game)
{
    const bigfoot = game.state.bigfoot
    if(!bigfoot?.bigfoot)
        return
    const PRINTS_KEY = 'echo-valley:bigfoot-prints'
    let toldPrints = false
    try { toldPrints = localStorage.getItem(PRINTS_KEY) === '1' } catch {}
    setInterval(() =>
    {
        if(toldPrints || !bigfoot.prints.length)
            return
        const [x, , z] = game.state.player.position.current
        if(bigfoot.prints.some((p) => Math.hypot(p.x - x, p.z - z) < 7))
        {
            toldPrints = true
            try { localStorage.setItem(PRINTS_KEY, '1') } catch {}
            notify({ title: 'Huge footprints', detail: 'Something big walks these woods. Hold C to creep along quietly' }, { kind: 'info' })
        }
    }, 500)
    let lastStep = 0
    bigfoot.events.on('step', () =>
    {
        // heavy footfalls, when you're close enough to hear them
        const b = bigfoot.bigfoot
        const [x, , z] = game.state.player.position.current
        const d = Math.hypot(b.x - x, b.z - z)
        const now = performance.now()
        if(d < 30 && now - lastStep > 350)
        {
            lastStep = now
            audio.play('knock', { volume: Math.max(0.05, 0.35 * (1 - d / 30)), rate: 0.45, gap: 0.2 })
        }
    })
    bigfoot.events.on('flee', (event) =>
    {
        if(event?.running)
        {
            audio.play('knock', { volume: 0.5, rate: 0.4, gap: 0.3 })
            notify('Something big crashes off through the trees!', { kind: 'info', key: 'bigfoot' })
        }
        else if(!bigfoot.saved.met)
            notify('Something big slips away between the trees. Creep up slowly (hold C)', { kind: 'info', key: 'bigfoot' })
    })
    bigfoot.events.on('met', () =>
    {
        audio.play('place', { volume: 0.7, rate: 0.8, gap: 0.2 })
        notify({ title: 'You met Bigfoot!', detail: 'He waved, then ambled off into his woods. +10 echoes' }, { kind: 'corner' })
    })
    bigfoot.events.on('wave', () => audio.play('click', { volume: 0.4, rate: 0.7, gap: 0.5 }))
    bigfoot.events.on('gift', () =>
        notify({ title: 'A gift at camp', detail: 'Mushrooms and logs in a neat pile by the fire, and big footprints leading away' }, { kind: 'corner' }))
}

/** Ducks: quacks when you're near enough to hear, a flurry of wings when they take off. */
function setUpDucks(game)
{
    const ducks = game.state.ducks
    const heard = (x, z, reach) =>
    {
        const [px, , pz] = game.state.player.position.current
        const d = Math.hypot(x - px, z - pz)
        return d < reach ? 1 - d / reach : 0
    }
    ducks.events.on('quack', (at) =>
    {
        const near = heard(at.x, at.z, 45)
        if(near)
            audio.play('quack', { volume: 0.15 + near * 0.4, rate: 0.9 + Math.random() * 0.25, gap: 0.4 })
    })
    ducks.events.on('spook', (flock) =>
    {
        const near = heard(flock.ducks[0].x, flock.ducks[0].z, 40)
        if(!near)
            return
        audio.play('whoosh', { volume: 0.3 + near * 0.4, rate: 1.4, gap: 0.3 })
        setTimeout(() => audio.play('quack', { volume: 0.4 * near + 0.1, rate: 1.15, gap: 0.1 }), 120)
        setTimeout(() => audio.play('quack', { volume: 0.3 * near + 0.1, rate: 1.0, gap: 0.1 }), 330)
    })
    ducks.events.on('peep', (at) =>
    {
        const near = heard(at.x, at.z, 22)
        if(near)
            audio.play('peep', { volume: 0.08 + near * 0.3, rate: 0.9 + Math.random() * 0.3, gap: 0.12 })
    })
    ducks.events.on('scurry', (at) =>
    {
        const near = heard(at.x, at.z, 30)
        if(!near)
            return
        audio.play('quack', { volume: 0.2 + near * 0.35, rate: 0.85, gap: 0.2 })
        for(let i = 0; i < 4; i++)
            setTimeout(() => audio.play('peep', { volume: 0.1 + near * 0.25, rate: 1 + Math.random() * 0.35, gap: 0.02 }), 140 + i * 90)
    })
}

/** The elemental blobs: soft plops as they land (a bubble for a water blob), a little burble of
 * interest when they notice you, and a rush of air when they bounce away. */
function setUpBlobs(game)
{
    const blobs = game.state.blobs
    const heard = (x, z, reach) =>
    {
        const [px, , pz] = game.state.player.position.current
        const d = Math.hypot(x - px, z - pz)
        return d < reach ? 1 - d / reach : 0
    }
    const RATE = { water: 1.25, moss: 0.85, breeze: 1.5, ember: 1.05 }
    blobs.events.on('land', (at) =>
    {
        const near = heard(at.x, at.z, 22)
        if(near)
            audio.play(at.kind === 'water' ? 'bubble' : 'plop', { volume: (at.big ? 0.12 : 0.06) + near * 0.16, rate: RATE[at.kind] * (0.9 + Math.random() * 0.25), gap: 0.12 })
    })
    blobs.events.on('curious', (group) =>
    {
        const near = heard(group.blobs[0].x, group.blobs[0].z, 30)
        if(near)
            audio.play('bubble', { volume: 0.2 + near * 0.3, rate: 1.6, gap: 1 })
    })
    blobs.events.on('shy', (group) =>
    {
        const near = heard(group.blobs[0].x, group.blobs[0].z, 30)
        if(near)
            audio.play('whoosh', { volume: 0.15 + near * 0.3, rate: 1.7, gap: 0.5 })
    })
}

/** Swimming: a splash going in, and the first time, a word on how it works. */
function setUpSwimming(game)
{
    const SWAM_KEY = 'echo-valley:swam'
    const player = game.state.player
    player.events.on('swimStart', () =>
    {
        audio.play('splash', { volume: 0.7, gap: 0.3 })
        let told = false
        try { told = localStorage.getItem(SWAM_KEY) === '1' } catch {}
        if(told)
            return
        try { localStorage.setItem(SWAM_KEY, '1') } catch {}
        notify({ title: 'You’re swimming', detail: 'Paddle anywhere you like. Hold C to dive under (Space swims up), and walk out wherever the bank rises' }, { kind: 'info' })
    })
    // under the water: a row of bubbles for breath; out of breath, you simply float up
    const breath = document.querySelector('.breath')
    const bubbles = [...breath.children]
    player.events.on('diveStart', () => { breath.hidden = false; audio.play('bubble', { volume: 0.6, gap: 0.3 }) })
    player.events.on('diveEnd', () => { breath.hidden = true })
    const watchBreath = () =>
    {
        requestAnimationFrame(watchBreath)
        if(breath.hidden)
            return
        const left = player.dive.breath / DIVE.breath
        bubbles.forEach((bubble, i) => bubble.classList.toggle('is-gone', left <= i / bubbles.length))
        breath.classList.toggle('is-low', player.dive.gasping || left < 0.25)
    }
    watchBreath()
    player.events.on('swimEnd', () => audio.play('splash', { volume: 0.25, rate: 1.4, gap: 0.3 }))
    // swimming with a stone: down you go
    const SANK_KEY = 'echo-valley:sank'
    player.events.on('sinkStart', () =>
    {
        audio.play('bubble', { volume: 0.5, rate: 0.8, gap: 0.3 })
        let told = false
        try { told = localStorage.getItem(SANK_KEY) === '1' } catch {}
        if(told)
            return
        try { localStorage.setItem(SANK_KEY, '1') } catch {}
        notify({ title: 'The stone drags you down!', detail: 'Pick another hotbar slot, or set it down with Q, to float back up' }, { kind: 'info' })
    })
    game.state.corners.events.on('sank', () =>
    {
        audio.play('plop', { volume: 0.5, rate: 0.7, gap: 0.2 })
        notify('Out of breath, you let go: the stone settles on the lake bed', { kind: 'corner', key: 'sank' })
    })
}

/**
 * The hotbar along the bottom: five slots of found things, the selected one held in the hands. The
 * wheel or 1-5 choose (in Corners.js); a click or tap here does too. The name of what is now held
 * shows above it for a moment.
 */
function setUpHotbar(game)
{
    const corners = game.state.corners
    const bar = document.querySelector('.hotbar')
    const name = document.querySelector('.hotbar-name')
    const ICONS = { stone: '🪨', log: '🪵', flower: '🌼', mushroom: '🍄', shell: '🐚' }
    const slots = [...bar.querySelectorAll('.hotbar-slot')]
    slots.forEach((slot, i) => slot.addEventListener('click', () => corners.choose((inventory) => { inventory.selected = i }, i)))

    let drawn = ''
    let nameTimer = 0
    const showName = () =>
    {
        const thing = corners.carrying
        name.textContent = thing ? CORNER_THINGS[thing.kind].label.replace(/^./, (c) => c.toUpperCase()) : 'Empty hands'
        name.classList.remove('is-gone')
        name.hidden = false
        clearTimeout(nameTimer)
        nameTimer = setTimeout(() => name.classList.add('is-gone'), 1400)
    }
    corners.events.on('select', showName)
    const draw = () =>
    {
        requestAnimationFrame(draw)
        const { slots: held, selected } = corners.inventory
        const signature = `${selected}|${held.map((slot) => slot ? `${slot.kind}${slot.ids.length}` : '').join(',')}`
        if(signature === drawn)
            return
        drawn = signature
        slots.forEach((element, i) =>
        {
            const slot = held[i]
            element.classList.toggle('is-selected', i === selected)
            const icon = element.querySelector('.slot-icon')
            const picture = slot ? game.icons?.thing(slot.kind) : null
            icon.style.backgroundImage = picture ? `url(${picture})` : ''
            icon.textContent = slot && !picture ? ICONS[slot.kind] ?? '•' : ''
            element.querySelector('.slot-count').textContent = slot && slot.ids.length > 1 ? slot.ids.length : ''
            element.setAttribute('aria-label', `Slot ${i + 1}: ${slot ? `${slot.ids.length} × ${CORNER_THINGS[slot.kind].label}` : 'empty'}`)
            element.setAttribute('aria-pressed', i === selected ? 'true' : 'false')
        })
    }
    draw()
}

/**
 * Camp corners: the Q prompt (pick up, set down), a word when a corner is made or a friend claims
 * theirs, and the Corners tab of the journal: what friends would love, and every corner made.
 */
function setUpCorners(game)
{
    const corners = game.state.corners
    const prompt = document.querySelector('.carry-prompt')
    const label = prompt.querySelector('.carry-label')
    const where = document.querySelector('.corners-where')
    const list = document.querySelector('.corners-journal')
    prompt.addEventListener('click', () => corners.act())
    const throwPrompt = document.querySelector('.throw-prompt')
    throwPrompt.addEventListener('click', () => corners.throw())

    let said = ''
    const watch = () =>
    {
        requestAnimationFrame(watch)
        const builds = game.state.builds
        throwPrompt.hidden = !corners.canThrowNow || !!builds.mode
        let text = ''
        const [px, , pz] = game.state.player.position.current
        const far = (t) => (t ? Math.hypot(t.x - px, t.z - pz) : Infinity)
        if(builds.mode)
            text = ''
        else if(builds.near && far(builds.near) <= far(corners.nearest))
            text = `Take apart the ${BUILD_PIECES[builds.near.piece].name.toLowerCase()}`
        else if(corners.carrying)
            text = `Set down the ${CORNER_THINGS[corners.carrying.kind].label}`
        else if(corners.nearest)
            text = `Pick up the ${CORNER_THINGS[corners.nearest.kind].label}`
        if(text === said)
            return
        said = text
        label.textContent = text
        prompt.hidden = !text
    }
    watch()

    const render = () =>
    {
        const crew = corners.crew
        where.textContent = crew.length
            ? 'Carry found things to camp and set them down together. Your friends would love these corners:'
            : 'Carry found things to camp and set them down together: three of a kind make a corner. Friends who come home will tell you the corner they would love.'
        const items = []
        if(crew.length)
        {
            const wishes = document.createElement('ol')
            for(const letter of crew)
            {
                const item = document.createElement('li')
                const done = !!corners.claimed[letter]
                const wish = cornerOf(corners.claimed[letter] ?? corners.tastes[letter])
                item.className = `is-wish${done ? ' is-done' : ''}`
                item.textContent = `${profile(letter).name}: ${wish.name} (${wish.recipe})${done ? ': theirs now' : ''}`
                wishes.append(item)
            }
            const head = document.createElement('h3')
            head.innerHTML = '<span>Wishes</span>'
            const got = document.createElement('span')
            got.textContent = `${crew.filter((l) => corners.claimed[l]).length} of ${crew.length}`
            head.append(got)
            items.push(head, wishes)
        }
        const head = document.createElement('h3')
        head.innerHTML = '<span>Corner Journal</span>'
        const got = document.createElement('span')
        got.textContent = `${corners.journal.size} of ${ALL_CORNERS.length}`
        head.append(got)
        items.push(head)
        for(const base of CORNER_KINDS)
        {
            const group = document.createElement('ol')
            for(const key of ALL_CORNERS.filter((k) => k.startsWith(`${base}+`)))
            {
                const made = corners.journal.has(key)
                const item = document.createElement('li')
                item.className = made ? 'is-wish' : 'is-unheard'
                item.textContent = made ? `${cornerOf(key).name}: ${cornerOf(key).recipe}` : `? ${cornerOf(key).recipe}`
                group.append(item)
            }
            items.push(group)
        }
        list.replaceChildren(...items)
    }
    render()
    document.querySelector('.voices-open').addEventListener('click', render)

    corners.events.on('pick', (thing) =>
    {
        game.view.player.playOnce('pick-up', 0.5) // bending down for it, unhurried (walking carries on)
        audio.play('place', { volume: 0.6, rate: 1.4, gap: 0.05 })
        if(!corners.journal.size && !corners.placed.length)
            notify(`You picked up ${CORNER_THINGS[thing.kind].a}. Set ${CORNER.least} of a kind down together at camp to make a corner`, { kind: 'corner' })
    })
    corners.events.on('drop', () =>
    {
        game.view.player.playOnce('pick-up', 0.5) // the same bend, to set it down
        audio.play('place', { volume: 0.6, rate: 0.9, gap: 0.05 })
    })
    // throwing mushrooms: a flick, a bounce, a soft landing (or a plop), and the first time, a word
    const THROWN_KEY = 'echo-valley:thrown'
    corners.events.on('windup', () => game.view.player.playOnce(THROW.swing, 1, true)) // the arm swings
    corners.events.on('throw', () => audio.play('whoosh', { volume: 0.6, gap: 0.05 }))
    corners.events.on('bounce', () => audio.play('place', { volume: 0.35, rate: 1.9, gap: 0.05 }))
    corners.events.on('land', (thing, startled) =>
    {
        audio.play('place', { volume: 0.45, rate: 1.25, gap: 0.05 })
        if(startled)
            notify(startled > 1 ? 'Boing! The animals nearby scatter' : 'Boing! Something nearby bolts', { kind: 'corner', key: 'startle' })
    })
    corners.events.on('splash', () =>
    {
        audio.play('plop', { volume: 0.6, gap: 0.05 })
        notify('Plop! The mushroom sinks into the water', { kind: 'corner', key: 'splash' })
    })
    corners.events.on('pick', (thing) =>
    {
        let told = false
        try { told = localStorage.getItem(THROWN_KEY) === '1' } catch {}
        if(told || !canThrow(thing.kind))
            return
        try { localStorage.setItem(THROWN_KEY, '1') } catch {}
        notify({ title: 'Mushrooms can be thrown', detail: 'Press R (LB on a controller) to lob it ahead. It lands to be picked up again' }, { kind: 'info' })
    })
    corners.events.on('wet', () => notify('Not in the water: find dry ground to set it down', { kind: 'corner' }))
    corners.events.on('full', (thing) => notify(`Your hotbar is full: set something down to make room for ${CORNER_THINGS[thing.kind].a}`, { kind: 'corner', key: 'full' }))
    corners.events.on('select', () => audio.play('click', { volume: 0.25, rate: 1.5, gap: 0.03 }))
    corners.events.on('made', (made, first) =>
    {
        audio.play('place', { volume: 0.8, rate: 1.2, gap: 0.05 })
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 1.6, gap: 0.05 }), 130)
        notify({ title: first ? 'New corner!' : 'Corner made', detail: first ? `${made.name}: new in your Corner Journal` : made.name }, { kind: 'corner' })
        render()
    })
    corners.events.on('claim', (letter, made) =>
    {
        setTimeout(() => audio.play('place', { volume: 0.9, rate: 1.0, gap: 0.1 }), 500)
        setTimeout(() => audio.play('place', { volume: 0.8, rate: 1.5, gap: 0.1 }), 650)
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 2.0, gap: 0.1 }), 800)
        notify({ title: `${profile(letter).name} loves the ${made.name}`, detail: `It is their corner now. They gave you ${CORNER.reward} echoes` }, { kind: 'friend' })
        render()
    })
}

/**
 * The valley's mood: a word about it when a valley opens (once a browser session), a word as it
 * lifts, and the first time moon echoes come out at night.
 */
function setUpMood(game)
{
    const weather = game.state.weather
    const mood = MOODS[weather.mood]
    const told = `echo-valley:mood-told:${game.seed}`
    let said = false
    try { said = sessionStorage.getItem(told) === '1' } catch {}
    setTimeout(() =>
    {
        if(said || weather.moodStrength <= 0)
            return
        notify({ title: mood.name, detail: `${mood.about} Bring friends home and it will lift.` }, { kind: 'mood' })
        try { sessionStorage.setItem(told, '1') } catch {}
    }, 6500)
    weather.events.on('mood', (stage) =>
    {
        audio.play('place', { volume: 0.7, rate: 0.85, gap: 0.1 })
        setTimeout(() => audio.play('place', { volume: 0.6, rate: 1.25, gap: 0.1 }), 180)
        notify({ title: liftWords(weather.mood, stage), detail: stage >= 4 ? '' : `${mood.name} is lifting as friends come home` }, { kind: 'mood' })
    })

    // the first moon echoes of the night
    let wasOut = false
    setInterval(() =>
    {
        const out = game.state.sun.position.y < -0.02
        if(out && !wasOut && [...game.state.collectibles.echoes.values()].some((echo) => echo.moon))
            notify({ title: 'The moon echoes are out', detail: 'Silvery echoes only show after dark' }, { kind: 'moon' })
        wasOut = out && (wasOut || [...game.state.collectibles.echoes.values()].some((echo) => echo.moon))
    }, 1000)
}

/** Camper jobs: a word when you empty the echo basket the gatherers fill. */
function setUpCampJobs(game)
{
    game.state.campJobs.events.on('collect', (n) =>
    {
        audio.play('place', { volume: 0.8, rate: 1.3, gap: 0.1 })
        notify(`Your friends gathered ${n} echo${n === 1 ? '' : 'es'} for you`, { kind: 'echo' })
    })
}

/** Knacks: a word when a friend teaches you one. */
function setUpKnacks(game)
{
    game.state.knacks.events.on('learn', (knack) =>
    {
        setTimeout(() =>
        {
            audio.play('place', { volume: 0.8, rate: 1.5, gap: 0.1 })
            notify(`${profile(knack.letter).name} taught you a knack: ${knack.name} (${knack.about})`, { kind: 'knack' })
        }, 3000)
    })
}

/** Grut's cave: a word the first time you find it, and each time you step in. */
/** The karate cow's dojo: finding it, its rooms, the makiwara and your belts. */
function setUpDojo(game)
{
    const dojo = game.state.dojo
    const told = new Set() // rooms named this visit
    dojo.events.on('enter', (first) =>
    {
        audio.play('knock', { volume: 0.4, rate: 0.7, gap: 0.3 })
        if(first)
            notify({ title: `You found the ${dojo.name}! +${DOJO.reward} echoes`, detail: 'Bow as you go in. Sensei Moo and her calves train here' }, { kind: 'place' })
        else
            notify(dojo.name, { kind: 'place', key: 'dojo' })
    })
    dojo.events.on('room', (room) =>
    {
        if(told.has(room.id))
            return
        told.add(room.id)
        notify(`In ${room.name}`, { kind: 'place', key: 'dojo-room' })
    })
    dojo.events.on('leave', () => told.clear())
    dojo.events.on('strike', (count) =>
    {
        if(count <= DOJO.strikes)
            notify(count === DOJO.strikes ? 'Ei! A lesson learned on the makiwara' : `Ei! (${count} / ${DOJO.strikes})`, { kind: 'place', key: 'makiwara' })
    })
    dojo.events.on('lesson', (how) =>
    {
        const { next, toGo } = dojo.belt
        if(how !== 'makiwara' && how !== 'kage' && next)
            notify({ title: how === 'escape' ? 'You outran the karate cow!' : 'A lesson from the karate cow', detail: `${toGo} more to the ${next.name.toLowerCase()} belt` }, { kind: 'wildlife', key: 'lesson' })
    })
    dojo.events.on('promote', (belt) =>
    {
        audio.play('place', { volume: 0.8, rate: 0.9, gap: 0.1 })
        setTimeout(() => audio.play('moo', { volume: 0.5, rate: 1.15, gap: 1 }), 250)
        notify({ title: `${belt.name} belt!`, detail: belt.name === 'Black' ? 'Sensei Moo bows to you. The calves are thrilled' : 'Sensei Moo ties it on for you. Osu!' }, { kind: 'place' })
    })
    if(import.meta.env.DEV)
        window.__dojo = dojo // for trying it out while developing
}

/** Kage's hideout and his rivalry with Sensei Moo: finding it and its secrets, notes and challenges. */
function setUpHideout(game)
{
    const hideout = game.state.hideout
    const kage = game.state.kage
    const told = new Set()
    hideout.events.on('enter', (first) =>
    {
        audio.play('knock', { volume: 0.3, rate: 1.2, gap: 0.3 })
        if(first)
            notify({ title: `You found ${hideout.name}! +${HIDEOUT.reward} echoes`, detail: 'It is just a woodshed. Probably. Look closely' }, { kind: 'place' })
        else
            notify(hideout.name, { kind: 'place', key: 'hideout' })
    })
    hideout.events.on('room', (room) =>
    {
        if(told.has(room.id))
            return
        told.add(room.id)
        notify(`In ${room.name}`, { kind: 'place', key: 'hideout-room' })
    })
    hideout.events.on('leave', () => told.clear())
    hideout.events.on('trick', (trick, first) =>
    {
        if(!first)
            return
        audio.play('place', { volume: 0.7, rate: 1.4, gap: 0.1 })
        notify({ title: `A secret! ${trick.name} +${HIDEOUT.trickReward} echoes`, detail: `${trick.about} (${hideout.tricks.size} of ${hideout.plan.tricks.length} found)` }, { kind: 'place' })
    })
    kage.events.on('heard', () => notify({ title: kage.rival === 'moo' ? 'Moo? Who’s there?' : '“I heard that.”', detail: 'Running gives you away. Back off a little, then walk' }, { kind: 'favour', key: 'kage' }))
    kage.events.on('ready', () => notify('Quiet again. Try once more: walk, don’t run', { kind: 'favour', key: 'kage' }))
    kage.events.on('start', (seconds) =>
    {
        audio.play('click', { volume: 0.7, rate: 1.3 })
        notify({ title: 'Go!', detail: `${seconds} seconds to reach the ${kage.challenge.to === 'gate' ? 'dojo gate' : 'waterfall'}` }, { kind: 'favour', key: 'kage' })
    })
    kage.events.on('late', () => notify({ title: 'Too slow!', detail: 'The clock starts again from the star' }, { kind: 'favour', key: 'kage' }))
    kage.events.on('star', (got, of) =>
    {
        audio.play('place', { volume: 0.5, rate: 1.6, gap: 0.05 })
        notify(`A hidden star (${got} / ${of})`, { kind: 'favour', key: 'kage' })
    })
    kage.events.on('won', (index, words) =>
    {
        audio.play('place', { volume: 0.9, rate: 0.9, gap: 0.1 })
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 1.3, gap: 0.1 }), 160)
        const who = kage.rival === 'moo' ? 'Sensei Moo' : 'Kage'
        const { next, toGo } = game.state.dojo.belt
        notify({ title: `${who}: “${words}”`, detail: next ? `A lesson learned: ${toGo} more to the ${next.name.toLowerCase()} belt` : 'A lesson learned' }, { kind: 'place' })
    })
    if(import.meta.env.DEV)
    {
        window.__hideout = hideout // for trying it out while developing
        window.__kage = kage
    }
}

function setUpCave(game)
{
    const cave = game.state.cave
    const deep = cave.levels > 1 ? `, and it goes down ${cave.levels - 1 === 1 ? 'another level' : `${cave.levels - 1} more levels`}` : ''
    cave.events.on('enter', (first) =>
    {
        if(first)
        {
            audio.play('place', { volume: 0.7, rate: 0.6, gap: 0.1 })
            notify({ title: 'You found Grut’s cave!', detail: `He dug it out of the mountain himself${deep}. Echoes glow down here` }, { kind: 'place' })
        }
        else
            notify('Grut’s cave', { kind: 'place' })
    })
    cave.events.on('level', (level, levels) =>
    {
        audio.play('place', { volume: 0.5, rate: 0.5 - level * 0.05, gap: 0.1 })
        if(level > 0)
            notify({ title: `Level ${level + 1} of ${levels}`, detail: level === levels - 1 ? 'The deepest Grut has dug' : 'Deeper into the mountain' }, { kind: 'place', key: 'cave-level' })
    })
    cave.events.on('room', (name) => notify(name[0].toUpperCase() + name.slice(1), { kind: 'place', key: 'cave-room' }))
}

function setUpCollectibles(game)
{
    const counter = document.querySelector('.echoes')
    const badge = document.querySelector('.power-badge')
    const collectibles = game.state.collectibles
    // what is left to spend at the echo stone
    const echoCount = counter.querySelector('.echo-count')
    const showCount = () => { echoCount.textContent = `${game.state.upgrades.balance}` }
    showCount()
    game.state.upgrades.events.on('buy', showCount)

    collectibles.events.on('echo', (count, echo) =>
    {
        showCount()
        counter.classList.remove('is-pulsing')
        void counter.offsetWidth // restart the pulse
        counter.classList.add('is-pulsing')
        // a rising note: sky echoes ring higher
        audio.play('place', { volume: 0.55, rate: (echo.high ? 1.6 : 1.15) + Math.random() * 0.15, gap: 0.03 })
        if(echo.moon)
            notify(`Moon echo! ${count} collected`, { kind: 'moon', key: 'echoes' })
        else if(echo.high)
            notify(`Sky echo! ${count} collected`, { kind: 'echo', key: 'echoes' })
        else if(count % 25 === 0)
            notify(`${count} echoes collected`, { kind: 'echo', key: 'echoes' })
    })

    collectibles.events.on('bundle', () =>
    {
        showCount()
        counter.classList.remove('is-pulsing')
        void counter.offsetWidth
        counter.classList.add('is-pulsing')
    })

    collectibles.events.on('power', (kind, power) =>
    {
        audio.play('place', { volume: 0.8, rate: 0.7, gap: 0.1 })
        notify(`${power.label}: ${power.hint} for ${collectibles.duration} seconds`, { kind: 'power' })
    })

    collectibles.events.on('expire', (kind) => notify(`${POWER_UPS[kind].label} wore off`, { kind: 'power' }))

    // the active power-up and its countdown
    setInterval(() =>
    {
        const active = Object.keys(collectibles.active)
        badge.hidden = active.length === 0
        if(!active.length)
            return
        badge.textContent = active.map((kind) => `${POWER_UPS[kind].label} ${Math.ceil(collectibles.remaining(kind))}s`).join(' · ')
        badge.style.color = POWER_UPS[active[active.length - 1]].colour
    }, 200)
}

function setUpCamp(game)
{
    const pointer = document.querySelector('.camp-pointer')
    const arrow = pointer.querySelector('.camp-arrow')
    const label = pointer.querySelector('.camp-label')
    const camp = game.state.camp
    const WELCOME_KEY = 'echo-valley:welcomed'

    // someone who played before building came along: a word on what is new, once
    const NEW_KEY = 'echo-valley:whats-new:building'
    const returning = !!localStorage.getItem(WELCOME_KEY)
    if(returning && !localStorage.getItem(NEW_KEY))
        setTimeout(() => notify({ title: 'New in the valley', detail: 'Walk over found things to fill your hotbar, press B to build camp pieces from them, and hold C in deep water to dive' }, { kind: 'info' }), 2500)
    try { localStorage.setItem(NEW_KEY, '1') } catch {}
    if(!returning)
    {
        setTimeout(() => notify('This is your camp. Follow the smoke to find your way back.', { kind: 'camp' }), 1500)
        try { localStorage.setItem(WELCOME_KEY, '1') } catch {}
    }
    camp.events.on('arrive', () => notify('Back at camp', { kind: 'camp' }))

    // which way camp is, compared to where the camera looks; shown once you have wandered off
    setInterval(() =>
    {
        if(camp.distance > 40)
            pointer.hidden = false
        else if(camp.distance < 30)
            pointer.hidden = true
        if(pointer.hidden)
            return
        const relative = camp.bearing - game.state.player.camera.thirdPerson.theta
        arrow.style.transform = `rotate(${-relative}rad)`
        const party = game.state.festival.status
        wayWords(label, party === 'ready' ? 'Festival at camp' : party === 'on' ? 'Festival' : 'Camp', camp.distance)
    }, 150)
}

/**
 * The night festival: word when everyone is home, the festival itself, and the card at its end that
 * offers the next valley (a new seed), or to keep exploring this one.
 */
function setUpFestival(game)
{
    const festival = game.state.festival
    const card = document.querySelector('.finale-card')
    const text = card.querySelector('.finale-text')
    const stats = card.querySelector('.finale-stats')
    const next = card.querySelector('.finale-next')
    const friends = document.querySelector('.camp-friends')

    const open = () =>
    {
        const state = game.state
        const count = state.favours.others.length
        const thanks = festivalThanks(state.favours.others.filter((l) => state.favours.arrived.has(l)), (l) => profile(l).name)
        text.textContent = `All ${count} friends came home to camp. The valley danced round the fire, and every friend let a lantern go into the night sky. ${thanks.length ? `Thanks to everyone's work: ${thanks.slice(0, 6).join(', ')}${thanks.length > 6 ? ', and more' : ''}. ` : ''}This valley stays open to roam, or a new one is waiting.`
        const items = scrapbook({
            friends: count,
            echoes: state.collectibles.count,
            corners: state.corners.corners.length,
            voices: state.voices.taken.size,
            lookouts: state.lookouts.count,
            lookoutsTotal: state.lookouts.list.length,
            spotted: state.wildlife.spotted.size,
            spottedTotal: Object.keys(SPECIES).length,
        })
        stats.replaceChildren(...items.map(([value, label]) =>
        {
            const item = document.createElement('li')
            const strong = document.createElement('strong')
            strong.textContent = value
            item.append(strong, label)
            return item
        }))
        next.textContent = `A new valley: ${festival.next}`
        card.hidden = false
    }
    const close = () => { card.hidden = true }
    card.querySelector('.close').addEventListener('click', close)
    card.querySelector('.finale-stay').addEventListener('click', close)
    next.addEventListener('click', () =>
    {
        const url = new URL(location.href)
        url.searchParams.set('seed', festival.next)
        goTo(url.href)
    })
    window.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Escape' && !card.hidden)
            close()
    })
    card.addEventListener('keydown', (event) => event.stopPropagation()) // keys on the card's buttons do not move the player

    // once it is over, the friends counter brings the card back
    const markDone = () =>
    {
        friends.classList.add('is-done')
        friends.setAttribute('role', 'button')
        friends.tabIndex = 0
        friends.title = 'Everyone is home and the festival is over: click for the next valley'
    }
    if(festival.status === 'done')
        markDone()
    friends.addEventListener('click', () => festival.status === 'done' ? open() : openFriends())
    friends.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Enter' || event.code === 'Space')
        {
            event.preventDefault()
            open()
        }
    })

    festival.events.on('ready', () =>
    {
        setTimeout(() => notify(festival.night
            ? 'Everyone is home! Come back to the fire tonight for the festival'
            : 'Everyone is home! Tonight there will be a festival by the fire: be at camp after dark', { kind: 'festival' }), 2500)
    })
    festival.events.on('start', () =>
    {
        audio.play('place', { volume: 0.9, rate: 1.0, gap: 0.1 })
        setTimeout(() => audio.play('place', { volume: 0.8, rate: 1.5, gap: 0.1 }), 150)
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 2.0, gap: 0.1 }), 300)
        notify('The festival has begun! Everyone is celebrating by the fire', { kind: 'festival' })
    })
    festival.events.on('dance', () => notify({ title: 'Everyone is dancing!', detail: 'Your friends are dancing round the bonfire' }, { kind: 'festival' }))
    festival.events.on('release', () =>
    {
        audio.play('place', { volume: 0.8, rate: 0.8, gap: 0.1 })
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 1.2, gap: 0.1 }), 250)
        setTimeout(() => audio.play('place', { volume: 0.6, rate: 1.6, gap: 0.1 }), 500)
        notify({ title: 'The lanterns are going up', detail: 'One for every friend who came home' }, { kind: 'festival' })
    })
    festival.events.on('end', () =>
    {
        markDone()
        notify(festival.night ? 'The last echoes fade: the festival is over' : 'Dawn: the festival is over', { kind: 'festival' })
        setTimeout(open, 2500)
    })

    // a reminder, once a night, if the festival is waiting and you are away from camp
    let remindedAt = -Infinity
    setInterval(() =>
    {
        const now = game.state.time.elapsed
        if(festival.status === 'ready' && festival.night && game.state.camp.distance > 45 && now - remindedAt > 120)
        {
            remindedAt = now
            notify('Night has come: the festival is waiting for you at camp', { kind: 'festival' })
        }
    }, 1000)
}

/**
 * Sharing: a seed makes the same valley for everyone, so a link with the seed in it is the valley.
 * The Share button sends (or copies) that link with how far you have got; opening such a link says
 * so, as a friendly challenge. The dice opens a random valley.
 */
function setUpSharing(game)
{
    const state = game.state
    const total = state.favours.others.length

    const panel = document.querySelector('.share-panel')
    const field = panel.querySelector('.share-link')
    const status = panel.querySelector('.share-status')
    const close = () => { panel.hidden = true }
    panel.querySelector('.close').addEventListener('click', close)
    panel.addEventListener('keydown', (event) =>
    {
        event.stopPropagation() // keys in the panel do not move the player
        if(event.code === 'Escape')
            close()
    })

    const share = async () =>
    {
        const done = state.festival.status === 'done'
        const home = state.favours.campCount
        const link = shareLink(location.href, game.seed, home)
        const text = shareText(game.seed, home, total, done)
        // phones and tablets: the system share sheet
        if(navigator.share && matchMedia('(pointer: coarse)').matches)
        {
            try
            {
                await navigator.share({ title: 'Echo Valley', text, url: link })
                return
            }
            catch(error)
            {
                if(error?.name === 'AbortError')
                    return
            }
        }
        // elsewhere: the link, ready to copy, and copied already where the browser allows it
        panel.querySelector('.share-text').textContent = text
        field.value = link
        status.textContent = 'Select the link and copy it'
        panel.hidden = false
        field.focus()
        field.select()
        try
        {
            await navigator.clipboard.writeText(`${text} ${link}`)
            if(field.value === link)
                status.textContent = 'Copied, with a note about your progress: paste it to a friend'
        }
        catch {}
    }
    document.querySelector('.seed-share').addEventListener('click', share)
    document.querySelector('.finale-share').addEventListener('click', share)


    // opened from a shared link: say how far the sharer got, then tidy the address
    const shared = readShared(location.search, total)
    if(new URLSearchParams(location.search).has('home'))
    {
        const url = new URL(location.href)
        url.searchParams.delete('home')
        history.replaceState(null, '', url)
    }
    if(shared)
        setTimeout(() => notify(sharedWelcome(game.seed, shared, total), { kind: 'friend' }), 3000)
}

/**
 * Saving: this valley is the one to come back to, where the player stands is kept every few seconds
 * (and on leaving the page), and the first visit in a browser session to a valley with progress
 * offers to continue it or start a new one.
 */
function setUpSaving(game)
{
    const state = game.state
    const fresh = !hasProgress((k) => localStorage.getItem(k), game.seed)
    try { localStorage.setItem(LAST_SEED_KEY, game.seed) } catch {}

    const save = () =>
    {
        if(game.importing) // a save file has just been brought in: leave it be
            return
        state.player.savePlace()
        state.favours.save()
    }
    setInterval(save, 2000)
    window.addEventListener('pagehide', save)
    document.addEventListener('visibilitychange', () => document.hidden && save())

}

/**
 * The title screen: what you see first when the game opens. The valley carries on behind it, the
 * camera slowly circling your camp, with Continue (or Play), a new valley, your character, the
 * options and the credits. Moving to another valley from inside the game skips it.
 */
function setUpTitle(game, menu)
{
    const state = game.state
    const ui = document.querySelector('.ui')
    const title = document.querySelector('.title-screen')
    const credits = title.querySelector('.credits-panel[aria-label="Credits"]')
    const valleys = title.querySelector('.valleys-panel')
    const play = title.querySelector('.title-play')
    const foot = title.querySelector('.title-foot')
    const loading = document.querySelector('.loading')
    let skip = false
    try
    {
        skip = sessionStorage.getItem(SKIP_TITLE_KEY) === '1'
        sessionStorage.removeItem(SKIP_TITLE_KEY)
    }
    catch {}
    if(skip)
        return

    // what Play says: carry on with this valley, or start it
    const progress = hasProgress((k) => localStorage.getItem(k), game.seed)
    const total = state.favours.others.length
    play.querySelector('.title-play-text').textContent = progress ? 'Continue' : 'Play'
    let named = ''
    try { named = cleanName(JSON.parse(localStorage.getItem(NAMES_KEY) ?? '{}')[game.seed]) } catch {}
    play.querySelector('.title-play-sub').textContent = progress
        ? `“${named || nameOf(game.seed)}”${typeWord(game.seed)} · ${state.favours.campCount} / ${total} friends home`
        : `The valley “${named || nameOf(game.seed)}”${typeWord(game.seed)}`
    const showCharacter = () =>
    {
        showFace(game, title.querySelector('.title-face'), state.player.character)
        title.querySelector('.title-character-name').textContent = profile(state.player.character).name
    }
    showCharacter()

    // the version: in the bottom right-hand corner of every screen, not just the title
    const version = title.querySelector('.title-version')
    version.textContent = `Echo Valley ${VERSION}`
    document.querySelector('.ui').append(version)
    notify.hold(true)
    ui.classList.add('is-title')
    title.hidden = false
    play.focus()

    // the camera drifts slowly round the camp while you choose
    const camera = state.player.camera.thirdPerson
    const before = { theta: camera.theta, phi: camera.phi, distance: camera.distance }
    let last = performance.now()
    const drift = (now) =>
    {
        if(title.hidden)
            return
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now
        camera.theta = camera.theta + dt * 0.07
        camera.phi = 1.22
        camera.distance = 11
        foot.textContent = loading.classList.contains('is-hidden') ? valleyLabel(game.seed) : `${loading.dataset.words ?? 'Waking the valley…'} ${Math.round(Number(loading.dataset.fraction ?? 0) * 100)}%`
        if(!menu.isOpen() && document.querySelector('.character-panel').hidden && credits.hidden && valleys.hidden)
            showCharacter()
        requestAnimationFrame(drift)
    }
    requestAnimationFrame(drift)

    const begin = () =>
    {
        if(title.hidden)
            return
        title.hidden = true
        ui.classList.remove('is-title')
        camera.theta = before.theta
        camera.phi = before.phi
        camera.distance = before.distance
        // nothing walks on from a key pressed on the title
        for(const name of Object.keys(state.controls.keys.down))
            state.controls.keys.down[name] = false
        notify.hold(false)
        audio.play('place', { volume: 0.7, rate: 1.2, gap: 0.1 })
        if(settings.mouseLook && !matchMedia('(pointer: coarse)').matches)
            state.viewport.pointerLock.activate()
    }
    play.addEventListener('click', begin)
    title.querySelector('.title-character').addEventListener('click', () => document.querySelector('.character-button').click())
    title.querySelector('.title-options').addEventListener('click', () =>
    {
        menu.openPage('options')
        // opened from the title, Done goes straight back to it (not to the pause menu)
        // (the menu's own Done handler, added first, has already turned back to its main page)
        document.querySelector('.pause-page[data-page="options"] .pause-done').addEventListener('click', () =>
        {
            if(!title.hidden)
                menu.close()
        }, { once: true })
    })
    // the credits open from the title screen and from Options in the game, so they sit over both
    document.querySelector('.ui').append(credits)
    let creditsFrom = null
    const openCredits = (from) =>
    {
        creditsFrom = from
        credits.hidden = false
        credits.querySelector('.close').focus()
    }
    const closeCredits = () =>
    {
        credits.hidden = true
        creditsFrom?.focus()
    }
    title.querySelector('.title-credits').addEventListener('click', (event) => openCredits(event.currentTarget))
    document.querySelector('.credits-open').addEventListener('click', (event) => openCredits(event.currentTarget))
    credits.querySelector('.close').addEventListener('click', closeCredits)
    // in the game, Esc puts the credits away and leaves the menu open behind them
    window.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Escape' && !credits.hidden && title.hidden)
        {
            closeCredits()
            event.stopImmediatePropagation()
        }
    }, { capture: true })

    // your valleys: every valley played here. Pick one (a tap, or the arrow keys), then act on it
    // from the bar along the bottom: play it, rename it, grow it again, or delete it
    const list = valleys.querySelector('.valleys-list')
    const search = valleys.querySelector('.valleys-search')
    const bar = {
        play: valleys.querySelector('.valleys-play'),
        rename: valleys.querySelector('.valleys-rename'),
        again: valleys.querySelector('.valleys-again'),
        remove: valleys.querySelector('.valleys-delete'),
        fresh: valleys.querySelector('.valleys-new'),
    }
    const storageKeys = () => Object.keys(localStorage)
    const allValleys = () => valleyList(storageKeys(), (k) => localStorage.getItem(k), total)
    let picked = `${game.seed}`
    let shown = []
    const pickedValley = () => shown.find((valley) => valley.seed === picked) ?? null
    const unsure = () =>
    {
        bar.remove.classList.remove('is-sure')
        bar.remove.textContent = 'Delete'
    }
    const showBar = () =>
    {
        const valley = pickedValley()
        const here = valley?.seed === `${game.seed}`
        bar.play.disabled = !valley
        bar.rename.disabled = !valley
        bar.again.disabled = !valley
        bar.remove.disabled = !valley || here // not the one you are in
        bar.remove.title = here ? 'You are in this valley: open another to delete this one' : 'Forget this valley for good'
        bar.play.textContent = here ? 'Play' : 'Open'
        unsure()
    }
    const pick = (seed, focus = false) =>
    {
        picked = seed
        for(const row of list.children)
        {
            const on = row.dataset.seed === seed
            row.classList.toggle('is-picked', on)
            row.setAttribute('aria-selected', on ? 'true' : 'false')
            if(on)
            {
                list.setAttribute('aria-activedescendant', row.id)
                row.scrollIntoView({ block: 'nearest' })
            }
        }
        if(focus)
            list.focus()
        showBar()
    }
    const renderValleys = () =>
    {
        const all = allValleys()
        search.hidden = all.length < SEARCH_FROM
        shown = matching(all, search.hidden ? '' : search.value)
        if(!shown.some((valley) => valley.seed === picked))
            picked = shown[0]?.seed ?? null
        if(!shown.length)
        {
            list.innerHTML = all.length
                ? '<li class="valley-empty">No valley by that name.</li>'
                : '<li class="valley-empty">No valleys yet. Make one and it will be here.</li>'
            showBar()
            return
        }
        list.replaceChildren(...shown.map((valley, index) =>
        {
            const here = valley.seed === `${game.seed}`
            const row = document.createElement('li')
            row.className = `valley-row${here ? ' is-here' : ''}`
            row.id = `valley-row-${index}`
            row.dataset.seed = valley.seed
            row.setAttribute('role', 'option')
            row.innerHTML = '<span class="type-swatch" aria-hidden="true"></span><div class="valley-info"><strong class="valley-name"></strong><span class="valley-sub"></span></div>'
            row.querySelector('.type-swatch').dataset.type = valley.type
            row.querySelector('.valley-name').textContent = valley.name
            const when = here ? 'playing now' : whenPlayed(valley.played)
            row.querySelector('.valley-sub').textContent = [valley.typeName, `${valley.home} / ${valley.total} friends home`, valley.named ? `seed “${nameOf(valley.seed)}”` : '', when].filter(Boolean).join(' · ')
            row.addEventListener('click', () => pick(valley.seed, true))
            row.addEventListener('dblclick', () => playValley(valley))
            return row
        }))
        pick(picked)
    }
    const playValley = (valley) =>
    {
        if(!valley)
            return
        if(valley.seed === `${game.seed}`)
        {
            closeValleys()
            begin()
            return
        }
        const url = new URL(location.href)
        url.search = ''
        url.searchParams.set('seed', valley.seed)
        goTo(url.href)
    }
    bar.play.addEventListener('click', () => playValley(pickedValley()))
    bar.rename.addEventListener('click', () =>
    {
        const valley = pickedValley()
        const row = [...list.children].find((r) => r.dataset.seed === valley?.seed)
        if(!row)
            return
        const name = row.querySelector('.valley-name')
        const input = document.createElement('input')
        input.className = 'valley-name-input'
        input.maxLength = 40
        input.value = valley.named ? valley.name : ''
        input.placeholder = nameOf(valley.seed)
        input.setAttribute('aria-label', 'A name for this valley')
        name.replaceWith(input)
        input.focus()
        input.addEventListener('click', (event) => event.stopPropagation())
        input.addEventListener('dblclick', (event) => event.stopPropagation())
        let finished = false
        const done = (keep) =>
        {
            if(finished)
                return
            finished = true
            if(keep)
            {
                const value = cleanName(input.value)
                try { localStorage.setItem(NAMES_KEY, updated(localStorage.getItem(NAMES_KEY), valley.seed, value || undefined)) } catch {}
            }
            renderValleys()
            list.focus()
        }
        input.addEventListener('keydown', (event) =>
        {
            event.stopPropagation()
            if(event.code === 'Enter') done(true)
            if(event.code === 'Escape') done(false)
        })
        input.addEventListener('blur', () => done(true))
    })
    bar.again.addEventListener('click', () =>
    {
        const valley = pickedValley()
        if(valley)
            openCreateFromList(againFrom(valley))
    })
    bar.remove.addEventListener('click', () =>
    {
        const valley = pickedValley()
        if(!valley || valley.seed === `${game.seed}`)
            return
        if(!bar.remove.classList.contains('is-sure'))
        {
            bar.remove.classList.add('is-sure')
            bar.remove.textContent = 'Sure? Delete'
            return
        }
        forgetValley(valley.seed)
        notify(`Deleted the valley “${valley.name}”`, { kind: 'info' })
        picked = pickAfter(shown, valley.seed)
        renderValleys()
        list.focus()
    })
    bar.fresh.addEventListener('click', () => openCreateFromList(null))
    const openCreateFromList = (prefill) =>
    {
        valleys.hidden = true
        backdrop.hidden = true
        game.openCreate?.(prefill, () =>
        {
            valleys.hidden = false
            backdrop.hidden = false
            renderValleys()
            list.focus()
        })
    }
    search.addEventListener('input', () => renderValleys())
    search.addEventListener('keydown', (event) =>
    {
        if(event.code === 'ArrowDown')
        {
            event.preventDefault()
            list.focus()
        }
    })
    // the arrow keys move the pick; Enter plays it (called from the title's key handler below)
    const listKeys = (event) =>
    {
        const at = shown.findIndex((valley) => valley.seed === picked)
        if(event.code === 'ArrowDown' || event.code === 'ArrowUp')
        {
            event.preventDefault()
            const next = shown[Math.min(shown.length - 1, Math.max(0, at + (event.code === 'ArrowDown' ? 1 : -1)))]
            if(next)
                pick(next.seed)
        }
        if(event.code === 'Enter' && at >= 0)
        {
            event.preventDefault()
            playValley(shown[at])
        }
    }
    // a bottom sheet over the dimmed title: tap outside it (or Esc, or the cross) to put it away
    const backdrop = title.querySelector('.valleys-backdrop')
    const closeValleys = () =>
    {
        valleys.hidden = true
        backdrop.hidden = true
        title.querySelector('.title-valleys').focus()
    }
    title.querySelector('.title-valleys').addEventListener('click', () =>
    {
        // with no valleys yet, there is nothing to pick: go straight to making one
        if(!allValleys().length && game.openCreate)
        {
            game.openCreate(null)
            return
        }
        search.value = ''
        picked = `${game.seed}`
        renderValleys()
        valleys.hidden = false
        backdrop.hidden = false
        list.focus()
    })
    valleys.querySelector('.close').addEventListener('click', closeValleys)
    backdrop.addEventListener('click', () => !valleys.hidden && closeValleys())

    // keys: Enter or Space starts; Esc closes the credits; nothing reaches the game behind
    const keys = (event) =>
    {
        if(title.hidden || menu.isOpen() || !document.querySelector('.character-panel').hidden)
            return
        const create = document.querySelector('.create-panel')
        if(event.type === 'keydown' && event.code === 'Escape' && !create.hidden)
        {
            create.querySelector('.create-cancel').click() // back to where it was opened from
            event.stopImmediatePropagation()
            return
        }
        if(event.type === 'keydown' && event.code === 'Escape' && (!credits.hidden || !valleys.hidden))
        {
            credits.hidden = true
            valleys.hidden = true
            title.querySelector('.valleys-backdrop').hidden = true
            event.stopImmediatePropagation()
            return
        }
        if(create.contains(event.target) && event.code !== 'Escape') // the new valley page keeps its own keys
            return
        if(event.target === list) // picking from Your valleys
        {
            if(event.type === 'keydown')
                listKeys(event)
            event.stopImmediatePropagation()
            return
        }
        if(event.target instanceof HTMLInputElement)
            return
        if(event.type === 'keydown' && (event.code === 'Enter' || event.code === 'Space') && credits.hidden && valleys.hidden && create.hidden && !(event.target instanceof HTMLButtonElement && event.target !== play))
        {
            event.preventDefault()
            begin()
        }
        if(event.code !== 'Tab')
            event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', keys, { capture: true })
    window.addEventListener('keyup', keys, { capture: true })
}

/** Open the Journal on its Friends tab (from the HUD's friends counter). */
function openFriends()
{
    document.querySelector('.menu-button').click()
    document.querySelector('.voices-open').click()
    document.querySelector('.pause-tabs [data-tab="friends"]').click()
}

/**
 * The friends tracker (friendsLogic.js): the Journal's Friends tab lists everyone, what they are
 * doing and roughly where; and a new player who has not found anyone yet gets a gentle nudge.
 */
function setUpFriends(game)
{
    const state = game.state
    const favours = state.favours
    const where = document.querySelector('.friends-where')
    const list = document.querySelector('.friends-list')
    const now = () => state.time.elapsed
    const lines = () =>
    {
        const [x, , z] = state.player.position.current
        return friendLines({
            letters: favours.others,
            atCamp: favours.atCamp,
            active: favours.active,
            plans: favours.plans,
            homes: favours.residents,
            player: { x, z },
            progressWords: (letter) => progressText(favours.active[letter], favours.plans[letter], now()),
        })
    }
    const render = () =>
    {
        const all = lines()
        const home = all.filter((line) => line.status === 'home').length
        where.textContent = home === all.length
            ? 'Everyone is home. Spend a night at camp for the festival.'
            : `${home} of ${all.length} friends are home. Find the others by the gold ! over their heads, and help them with a favour.`
        list.replaceChildren(...all.map((line) =>
        {
            const item = document.createElement('li')
            item.className = `friend is-${line.status}`
            const face = document.createElement('span')
            face.className = 'face list-face'
            face.setAttribute('aria-hidden', 'true')
            showFace(game, face, line.letter)
            const words = document.createElement('span')
            words.className = 'friend-words'
            const name = document.createElement('strong')
            name.textContent = profile(line.letter).name
            const what = document.createElement('span')
            what.textContent = line.words
            words.append(name, what)
            item.append(face, words)
            return item
        }))
    }
    document.querySelector('.voices-open').addEventListener('click', render)
    document.querySelector('.pause-tabs [data-tab="friends"]').addEventListener('click', render)

    // a new valley: say what the game is about, and if nobody has been found after a while, who is nearest
    const fresh = () => favours.atCamp.length === 0 && Object.keys(favours.active).length === 0
    if(!fresh())
        return
    const talk = matchMedia('(pointer: coarse)').matches ? 'tap Talk' : 'press E'
    let told = 0
    const nudge = setInterval(() =>
    {
        if(!fresh())
            return clearInterval(nudge)
        if(document.querySelector('.title-screen') && !document.querySelector('.title-screen').hidden)
            return
        const t = now()
        if(told === 0 && t > 6)
        {
            told = 1
            notify({ title: 'Bring your friends home', detail: `17 friends live around the valley. Find one with a gold ! over their head and ${talk} to hear their favour.` }, { kind: 'friend' })
        }
        else if(told === 1 && t > 75)
        {
            told = 2
            const words = firstNudge(lines(), (letter) => profile(letter).name)
            if(words)
                notify(words, { kind: 'friend' })
            clearInterval(nudge)
        }
    }, 1000)
}

/**
 * Save files (saveFileLogic.js): Export downloads every valley's progress, the journal and the
 * settings as one small file; Import reads such a file back (after asking) and reloads.
 */
function setUpSaveFiles(game)
{
    const status = document.querySelector('.saves-status')
    const picker = document.querySelector('.saves-file')
    document.querySelector('.saves-export').addEventListener('click', () =>
    {
        game.state.player.savePlace()
        game.state.favours.save()
        const entries = Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])
        const blob = new Blob([packSaves(entries)], { type: 'application/json' })
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = `echo-valley-saves-${new Date().toISOString().slice(0, 10)}.json`
        document.body.append(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(link.href), 4000)
        const count = valleysIn(entries)
        status.textContent = `Saved a copy of ${count} valley${count === 1 ? '' : 's'} to your downloads.`
    })
    document.querySelector('.saves-import').addEventListener('click', () => picker.click())
    picker.addEventListener('change', async () =>
    {
        const file = picker.files?.[0]
        picker.value = ''
        if(!file)
            return
        const result = unpackSaves(await file.text())
        if(result.error)
        {
            status.textContent = result.error
            return
        }
        const count = valleysIn(result.entries)
        if(!window.confirm(`Bring in ${count} valley${count === 1 ? '' : 's'} from this file? Valleys in both will use the file’s progress.`))
            return
        // the page would save over what was brought in as it closes, so stop saving first
        game.importing = true
        for(const [key, value] of result.entries)
            try { localStorage.setItem(key, value) } catch {}
        location.reload()
    })
}

function setUpFavours(game, stone)
{
    const favours = game.state.favours
    const card = document.querySelector('.favour-card')
    const parts = {
        name: card.querySelector('.favour-name'),
        role: card.querySelector('.favour-role'),
        text: card.querySelector('.favour-text'),
        face: card.querySelector('.favour-face'),
        hint: card.querySelector('.favour-hint'),
        progress: card.querySelector('.favour-progress'),
        buttons: card.querySelector('.favour-buttons'),
    }
    const prompt = document.querySelector('.talk-prompt')
    const promptLabel = prompt.querySelector('.talk-label')
    const list = document.querySelector('.favour-list')
    const friends = document.querySelector('.camp-friends')
    const pointer = document.querySelector('.favour-pointer')
    const pointerArrow = pointer.querySelector('.favour-arrow')
    const pointerLabel = pointer.querySelector('.favour-label')
    const now = () => game.state.time.elapsed

    let talkingTo = null // the person the card is about
    let primary = null // what E does while the card is open
    let hideTimer = null

    const close = () =>
    {
        card.hidden = true
        talkingTo = null
        primary = null
    }

    /** Show the card: who, what they say, and buttons [label, action, isPrimary]. */
    const show = (letter, text, { hint = '', progress = '', buttons = [], person = null, linger = 0, who = null } = {}) =>
    {
        clearTimeout(hideTimer)
        const p = who ?? profile(letter)
        if(who)
        {
            // someone who isn't one of the characters (Sensei Moo): their own little portrait
            parts.face.dataset.letter = ''
            parts.face.textContent = ''
            parts.face.style.backgroundImage = `url("${who.face}")`
            parts.face.classList.add('has-portrait')
        }
        else
            showFace(game, parts.face, letter)
        parts.name.textContent = p.name
        parts.role.textContent = p.role
        parts.text.textContent = `“${text}”`
        parts.hint.textContent = hint
        parts.hint.hidden = !hint
        parts.progress.textContent = progress
        parts.progress.hidden = !progress
        parts.buttons.replaceChildren()
        primary = null
        for(const [label, action, isPrimary] of buttons)
        {
            const button = document.createElement('button')
            button.type = 'button'
            button.textContent = label
            button.classList.toggle('primary', !!isPrimary)
            button.addEventListener('click', () => action())
            parts.buttons.append(button)
            if(isPrimary)
                primary = action
        }
        talkingTo = person
        card.hidden = false
        if(linger)
            hideTimer = setTimeout(close, linger)
    }

    // a friend with a knack to teach says so when asking their favour
    const teaches = (letter, hint) =>
    {
        if(!game.state.knacks.wouldTeach(letter))
            return hint
        const knack = KNACKS[letter]
        return `${hint ? `${hint} ` : ''}Help them and they will teach you a knack: ${knack.name} (${knack.about}).`
    }

    const talk = (person) =>
    {
        const letter = person.character
        const plan = favours.plans[letter]
        const status = favours.status(letter)
        const accept = () =>
        {
            favours.accept(letter)
            close()
        }
        if(letter === 'r' && kage.started && (status === 'camp' || status === 'new'))
            show(letter, kage.boast('kage'), status === 'camp'
                ? { person, hint: 'Kage, about Sensei Moo.', buttons: [['Bye', close, true]] }
                : { person, hint: `He also has a favour to ask: ${plan.title}.`, buttons: [['What favour?', () => show(letter, plan.ask, { person, hint: teaches(letter, plan.hint), buttons: [['Sure!', accept, true], ['Not now', close]] }), true], ['Bye', close]] })
        else if(status === 'camp')
            show(letter, campGreeting(letter, `${Date.now()}`, profile(game.state.player.character).name), { person, hint: [jobOf(letter) ? `At camp, ${profile(letter).name} ${jobOf(letter).label}.` : '', wishFor(game, letter)].filter(Boolean).join(' '), buttons: [['Bye', close, true]] })
        else if(status === 'new')
            show(letter, plan.ask, { person, hint: teaches(letter, plan.hint), buttons: [['Sure!', accept, true], ['Not now', close]] })
        else if(status === 'failed')
            show(letter, plan.retry ?? 'Want another go?', { person, buttons: [['Try again', accept, true], ['Not now', close]] })
        else
            show(letter, plan.ask, {
                person,
                hint: teaches(letter, plan.hint),
                progress: progressText(favours.active[letter], plan, now()),
                buttons: [['On it', close, true], ['Give up', () => { favours.giveUp(letter); close() }]],
            })
    }

    // Sensei Moo, at her dojo
    const dojo = game.state.dojo
    const SENSEI = { name: 'Sensei Moo', role: 'The karate cow, at her dojo', face: COW_FACE }
    const kage = game.state.kage
    const hideout = game.state.hideout
    let senseiTalks = 0
    // the note on the dojo gate, from Kage (or from Sensei Moo, if you are Kage)
    const readNote = () =>
    {
        const note = kage.readNote()
        if(!note)
            return
        audio.play('click', { volume: 0.6, rate: 0.8 })
        const from = kage.rival === 'moo' ? { who: SENSEI } : {}
        show(kage.rival === 'moo' ? null : 'r', `${note.text} ${note.sign}`, { ...from, hint: note.hint, progress: `A note on the dojo gate: ${note.title}`, person: kage.note, buttons: [['Challenge accepted', close, true]] })
    }
    // Kage's secrets: through the spinning wall, up the hidden ladder, out of the cellar
    const useTrick = () =>
    {
        const trick = hideout.use()
        if(trick)
            audio.play(trick.id === 'spin' ? 'knock' : 'place', { volume: 0.5, rate: trick.id === 'spin' ? 0.6 : 1.3, gap: 0.1 })
    }
    const TRICK_WORDS = { spin: ['Lean on', 'the loose plank'], ladder: ['Lift', 'the straw mat'], climb: ['Climb', 'the ladder'] }
    const trickLabel = (trick) =>
    {
        const [verb, what] = TRICK_WORDS[trick.id]
        const known = trick.id === 'climb' || hideout.tricks.has(trick.id)
        const said = known && trick.id === 'spin' ? 'Through the spinning wall' : known && trick.id === 'ladder' ? 'Up to the loft' : `${verb} ${what}`
        return coarse.matches ? said : said[0].toLowerCase() + said.slice(1)
    }
    const talkSensei = () =>
    {
        const first = dojo.greet()
        const words = senseiWords(dojo.lessons, first)
        // once Kage's notes have started, every other word is about him (or to him, if you are him)
        senseiTalks++
        if(!first && kage.started && senseiTalks % 2 === 0)
            words.text = kage.boast(kage.rival === 'moo' ? 'mooToKage' : 'moo')
        audio.play('moo', { volume: 0.5, rate: 1.1, gap: 1 })
        show(null, words.text, { who: SENSEI, hint: words.hint, progress: `Your belt: ${dojo.belt.belt.name}`, person: dojo.sensei, buttons: [['Osu!', close, true]] })
    }
    const strike = () =>
    {
        game.view.player.playOnce('interact-right', 1, true)
        audio.play('knock', { volume: 0.7, rate: 0.9 + Math.random() * 0.2, gap: 0.05 })
        dojo.strike()
    }

    const tryTalk = () =>
    {
        if(!card.hidden && primary)
            return primary()
        if(stone.isOpen())
            return stone.close()
        if(hideout.nearTrick())
            return useTrick()
        if(kage.nearNote())
            return readNote()
        if(dojo.nearSensei())
            return talkSensei()
        if(dojo.nearMakiwara())
            return strike()
        const person = favours.nearestResident()
        if(person)
            talk(person)
        else if(game.state.upgrades.nearStone())
            stone.open()
        else if(game.state.foxFriend.near)
            game.state.foxFriend.pet()
    }
    game.state.controls.events.on('talkDown', tryTalk)
    prompt.addEventListener('click', tryTalk)
    window.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Escape' && !card.hidden)
            close()
    })

    const showFriends = () =>
    {
        const total = favours.others.length
        friends.querySelector('.friends-count').textContent = `${favours.campCount}`
        friends.querySelector('.friends-total').textContent = ` / ${total}`
        friends.querySelector('.ring-fill').style.strokeDasharray = `${(favours.campCount / Math.max(1, total)) * 100} 100`
        friends.setAttribute('aria-label', `${favours.campCount} of ${total} friends home at camp`)
    }
    showFriends()

    favours.events.on('accept', (letter) =>
    {
        audio.play('click', { volume: 0.6 })
        notify(`Favour for ${profile(letter).name}: ${favours.plans[letter].title}`, { kind: 'favour' })
    })
    favours.events.on('complete', (letter, plan) =>
    {
        audio.play('place', { volume: 0.9, rate: 0.8, gap: 0.1 })
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 1.2, gap: 0.1 }), 160)
        show(letter, plan.thanks, { progress: `${profile(letter).name} is heading to camp, and colour is coming back round their home`, linger: 7000 })
        showFriends()
        friends.classList.remove('is-pulsing')
        void friends.offsetWidth // restart the pulse
        friends.classList.add('is-pulsing')
    })
    favours.events.on('arrive', (letter) =>
    {
        audio.play('place', { volume: 0.5, rate: 0.6, gap: 0.2 })
        notify(`${profile(letter).name} has arrived at camp and pitched a tent`, { kind: 'friend' })
    })
    favours.events.on('fail', (letter, plan) => notify(`${profile(letter).name}: ${plan.retry ?? 'Out of time!'}`, { kind: 'favour' }))
    favours.events.on('progress', (letter) =>
    {
        const progress = favours.active[letter]
        if(progress)
            notify(`${favours.plans[letter].title}: ${progressText(progress, favours.plans[letter], now())}`, { kind: 'favour', key: 'progress' })
    })

    const coarse = matchMedia('(pointer: coarse)')
    let lastPlaying = game.state.player.character
    setInterval(() =>
    {
        const [px, , pz] = game.state.player.position.current

        // the talk prompt, while someone is close enough
        const trick = hideout.nearTrick()
        const note = !trick && kage.nearNote()
        const sensei = !trick && !note && dojo.nearSensei()
        const makiwara = !trick && !note && !sensei && dojo.nearMakiwara()
        const person = !trick && !note && !sensei && !makiwara ? favours.nearestResident() : null
        const atStone = !person && !trick && !note && !sensei && !makiwara && game.state.upgrades.nearStone()
        const fox = !person && !atStone && !trick && !note && !sensei && !makiwara && game.state.foxFriend.near && !game.state.foxFriend.petting
        prompt.hidden = (!person && !atStone && !fox && !sensei && !makiwara && !trick && !note) || (!card.hidden && (talkingTo === person || (sensei && talkingTo === dojo.sensei) || (note && talkingTo === kage.note))) || stone.isOpen()
        if(trick)
            promptLabel.textContent = trickLabel(trick)
        else if(note)
            promptLabel.textContent = `${coarse.matches ? 'Read' : 'read'} the note on the gate`
        else if(sensei)
            promptLabel.textContent = `${coarse.matches ? 'Talk to' : 'talk to'} Sensei Moo`
        else if(makiwara)
            promptLabel.textContent = `${coarse.matches ? 'Strike' : 'strike'} the makiwara`
        else if(person)
            promptLabel.textContent = `${coarse.matches ? 'Talk to' : 'talk to'} ${profile(person.character).name}`
        else if(atStone)
            promptLabel.textContent = `${coarse.matches ? 'Use' : 'use'} the echo stone`
        else if(fox)
            promptLabel.textContent = `${coarse.matches ? 'Pet' : 'pet'} ${game.state.foxFriend.name}`
        // walked off mid-conversation
        if(talkingTo && !card.hidden && Math.hypot(talkingTo.x - px, talkingTo.z - pz) > 9)
            close()

        // the favours under way
        const active = Object.entries(favours.active)
        list.hidden = active.length === 0
        list.replaceChildren(...active.map(([letter, progress]) =>
        {
            const item = document.createElement('li')
            const face = document.createElement('span')
            face.className = 'face list-face'
            face.setAttribute('aria-hidden', 'true')
            showFace(game, face, letter)
            item.append(face)
            const who = document.createElement('span')
            who.className = 'who'
            who.textContent = `${favours.plans[letter].title} `
            const how = document.createElement('span')
            how.className = 'how'
            how.textContent = `· ${profile(letter).name} · ${progressText(progress, favours.plans[letter], now())}`
            item.append(who, how)
            return item
        }))

        // which way the nearest beam still to reach is
        let best = null
        for(const [letter, progress] of active)
        {
            if(progress.failed)
                continue
            favours.plans[letter].targets.forEach((target, i) =>
            {
                const d = Math.hypot(target.x - px, target.z - pz)
                if(!progress.visited[i] && (!best || d < best.d))
                    best = { target, d, letter }
            })
        }
        // or else, the way to Kage's challenge
        const challengeAt = !best && kage.challenge ? kage.target() : null
        if(challengeAt)
            best = { target: challengeAt, d: Math.hypot(challengeAt.x - px, challengeAt.z - pz), title: kage.challenge.title }
        pointer.hidden = !best || best.d < 8
        if(!pointer.hidden)
        {
            const bearing = Math.atan2(-(best.target.x - px), -(best.target.z - pz))
            const relative = bearing - game.state.player.camera.thirdPerson.theta
            pointerArrow.style.transform = `rotate(${-relative}rad)`
            wayWords(pointerLabel, best.title ?? favours.plans[best.letter].title, best.d)
        }

        if(lastPlaying !== game.state.player.character)
        {
            lastPlaying = game.state.player.character
            showFriends()
        }
    }, 200)
}

/**
 * The echo stone's panel (spend echoes on upgrades) and the lantern's pointer. Returns the
 * controls the talk key uses: open, close and isOpen.
 */
function setUpStone(game)
{
    const upgrades = game.state.upgrades
    const panel = document.querySelector('.stone-panel')
    const balance = panel.querySelector('.stone-balance')
    const list = panel.querySelector('.stone-list')

    let shown = ''
    const render = () =>
    {
        const total = upgrades.state.collectibles.count
        shown = `${upgrades.balance}:${JSON.stringify(upgrades.levels)}`
        balance.textContent = `${upgrades.balance} echoes to spend (${total} collected in this valley). Each upgrade costs more than the last.`
        list.replaceChildren(...KINDS.map((kind) =>
        {
            const upgrade = UPGRADES[kind]
            const level = upgrades.levels[kind]
            const check = upgrades.check(kind)
            const item = document.createElement('li')
            const what = document.createElement('div')
            what.className = 'what'
            const name = document.createElement('span')
            name.className = 'name'
            name.textContent = upgrade.label
            const pips = document.createElement('span')
            pips.className = 'pips'
            pips.textContent = '●'.repeat(level) + '○'.repeat(upgrade.levels - level)
            pips.setAttribute('aria-label', `level ${level} of ${upgrade.levels}`)
            const about = document.createElement('div')
            about.className = 'about'
            about.textContent = level < upgrade.levels ? upgrade.about[level] : `${upgrade.about[upgrade.levels - 1]} (done)`
            what.append(name, pips, about)
            const button = document.createElement('button')
            button.type = 'button'
            button.disabled = !check.ok
            button.textContent = check.reason === 'max' ? (level >= upgrade.levels ? 'Done' : '—') : `Buy · ${check.price}`
            if(check.reason === 'short')
                button.title = `${check.price - upgrades.balance} more echoes needed`
            button.addEventListener('click', () =>
            {
                if(upgrades.buy(kind))
                    render()
            })
            item.append(what, button)
            return item
        }))
    }

    const open = () =>
    {
        render()
        panel.hidden = false
    }
    const close = () => { panel.hidden = true }
    panel.querySelector('.close').addEventListener('click', close)
    window.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Escape' && !panel.hidden)
            close()
    })

    upgrades.events.on('buy', (kind, level) =>
    {
        audio.play('place', { volume: 0.9, rate: 1.4, gap: 0.1 })
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 1.9, gap: 0.1 }), 120)
        notify(`${UPGRADES[kind].label}${UPGRADES[kind].levels > 1 ? ` ${level}` : ''}: ${UPGRADES[kind].about[level - 1]}`, { kind: 'upgrade' })
    })

    // a nudge the first time there are enough echoes for something
    let told = upgrades.balance >= PRICES[0]
    const nudge = () =>
    {
        if(!told && KINDS.some((kind) => upgrades.check(kind).ok))
        {
            told = true
            notify('You have enough echoes for an upgrade: spend them at the echo stone in camp', { kind: 'upgrade' })
        }
    }
    game.state.collectibles.events.on('echo', nudge)
    game.state.collectibles.events.on('bundle', nudge)

    // the lantern: which way to the nearest person who still has a favour to ask
    const lantern = document.querySelector('.lantern-pointer')
    const arrow = lantern.querySelector('.lantern-arrow')
    const label = lantern.querySelector('.lantern-label')
    setInterval(() =>
    {
        if(!panel.hidden && !upgrades.nearStone())
            close() // walked away
        else if(!panel.hidden && shown !== `${upgrades.balance}:${JSON.stringify(upgrades.levels)}`)
            render() // echoes came in

        const favours = game.state.favours
        lantern.hidden = !upgrades.levels.lantern
        if(lantern.hidden)
            return
        const [px, , pz] = game.state.player.position.current
        let best = null
        for(const letter of favours.others)
        {
            if(!['new', 'failed'].includes(favours.status(letter)))
                continue
            const person = game.state.wanderers.people.get(`res:${letter}`)
            const x = person ? person.x : favours.residents[letter].homeX
            const z = person ? person.z : favours.residents[letter].homeZ
            const d = Math.hypot(x - px, z - pz)
            if(!best || d < best.d)
                best = { x, z, d, letter }
        }
        lantern.hidden = !best || best.d < 6
        if(lantern.hidden)
            return
        const bearing = Math.atan2(-(best.x - px), -(best.z - pz))
        arrow.style.transform = `rotate(${-(bearing - game.state.player.camera.thirdPerson.theta)}rad)`
        wayWords(label, profile(best.letter).name, best.d)
    }, 200)

    return { open, close, isOpen: () => !panel.hidden }
}

function setUpCharacter(game)
{
    const button = document.querySelector('.character-button')
    const panel = document.querySelector('.character-panel')
    const list = panel.querySelector('.character-list')
    let letter = PROFILES[game.character] ? game.character : 'a'
    const portraits = game.portraits
    // the HUD's portrait: the character's own face, once drawn (their initial until then)
    const showFace = (which) => portraits.get(which).then((url) =>
    {
        if(which !== letter)
            return
        button.style.backgroundImage = `url(${url})`
        button.classList.add('has-portrait')
    }).catch(() => {})

    const choose = (next, announce = true) =>
    {
        letter = next
        localStorage.setItem(CHARACTER_KEY, letter)
        game.setCharacter(letter)
        const p = profile(letter)
        button.querySelector('.portrait-letter').textContent = p.name.replace(/^(Old|Grandpa|Officer|Captain|Mr\.|Unit)\s+/, '')[0]
        button.title = `${p.name}, ${p.role.toLowerCase()}: choose a character (G cycles)`
        button.setAttribute('aria-label', `Playing ${p.name}. Choose a character`)
        button.style.setProperty('--portrait', PORTRAIT_COLOURS[LETTERS.indexOf(letter) % PORTRAIT_COLOURS.length])
        button.classList.remove('has-portrait')
        button.style.backgroundImage = ''
        showFace(letter)
        for(const card of list.children)
            card.classList.toggle('is-current', card.dataset.letter === letter)
        if(announce)
            notify(`You are ${p.name}, ${p.role.toLowerCase()}. ${p.traits[0]}.`, { kind: 'friend' })
    }

    // One card per character: who they are, how they move, what is special about them
    const bar = (label, value) =>
        `<div class="stat"><span>${label}</span><span class="bar"><span style="width:${Math.min(100, Math.round(value * 62))}%"></span></span></div>`
    for(const l of LETTERS)
    {
        const p = profile(l)
        const card = document.createElement('button')
        card.type = 'button'
        card.className = 'character-card'
        card.dataset.letter = l
        card.dataset.testid = `character-${l}`
        card.style.setProperty('--portrait', PORTRAIT_COLOURS[LETTERS.indexOf(l) % PORTRAIT_COLOURS.length])
        card.innerHTML = `
            <span class="card-face" aria-hidden="true"></span>
            <span class="card-name">${p.name}</span>
            <span class="card-role">${p.role}</span>
            <span class="card-bio">${p.bio}</span>
            ${bar('Walk', p.stats.walk)}${bar('Run', p.stats.run)}${bar('Jump', p.stats.jump * (p.jumps / 2))}
            <ul class="card-traits">${p.traits.map((t) => `<li>${t}</li>`).join('')}</ul>`
        card.addEventListener('click', () =>
        {
            choose(l)
            close()
        })
        list.append(card)
    }

    let facesDrawn = false
    const drawFaces = async() =>
    {
        if(facesDrawn)
            return
        facesDrawn = true
        for(const card of list.children)
        {
            try
            {
                const url = await portraits.get(card.dataset.letter)
                card.querySelector('.card-face').style.backgroundImage = `url(${url})`
            }
            catch {}
        }
    }
    const open = () =>
    {
        drawFaces()
        panel.hidden = false
        list.querySelector('.is-current')?.focus()
    }
    const close = () => { panel.hidden = true }
    // clicks and drags in the menu must not turn the camera, and typing there must not move the player
    for(const element of [button, panel])
        element.addEventListener('pointerdown', (event) => event.stopPropagation())
    panel.addEventListener('keydown', (event) =>
    {
        if(event.key === 'Escape')
            close()
        event.stopPropagation()
    })
    // on phones the portrait opens a little sheet (menu, journal, postcard, character) instead,
    // so the edges of the screen stay clear for the touch controls
    const compact = matchMedia('(pointer: coarse), (max-width: 640px)')
    const sheet = document.querySelector('.hud-sheet')
    const closeSheet = () => { sheet.hidden = true }
    button.addEventListener('click', () =>
    {
        if(compact.matches)
        {
            sheet.hidden = !sheet.hidden
            if(!sheet.hidden)
                sheet.querySelector('button').focus()
            return
        }
        panel.hidden ? open() : close()
    })
    sheet.addEventListener('click', (event) =>
    {
        const what = event.target.closest('[data-sheet]')?.dataset.sheet
        if(!what)
            return
        closeSheet()
        if(what === 'menu') document.querySelector('.menu-button').click()
        if(what === 'journal') openFriends()
        if(what === 'postcard') document.querySelector('.postcard-button').click()
        if(what === 'character') open()
        if(what === 'build') game.state.controls.events.emit('buildDown')
    })
    window.addEventListener('pointerdown', (event) =>
    {
        if(!sheet.hidden && !sheet.contains(event.target) && !button.contains(event.target))
            closeSheet()
    })
    window.addEventListener('keydown', (event) => event.code === 'Escape' && !sheet.hidden && closeSheet())
    panel.querySelector('.close').addEventListener('click', close)

    // G cycles through the characters without opening the menu
    game.state.controls.events.on('characterDown', () => choose(LETTERS[(LETTERS.indexOf(letter) + 1) % LETTERS.length]))

    choose(letter, false)

    // People you meet greet you by name; a friendly character waves back
    game.state.wanderers.events.on('greet', (person) =>
    {
        const name = profile(person.character).name
        const asking = person.resident && ['new', 'failed'].includes(game.state.favours.status(person.character))
        notify(asking ? `${name} wants a word: ${matchMedia('(pointer: coarse)').matches ? 'tap Talk' : 'press E'}` : `${name} says hello`, { kind: 'friend' })
        if(profile(letter).quirks.wavesBack)
            setTimeout(() => game.view.player.playOnce('emote-yes'), 400)
    })

    // The orc's ground pound
    game.state.wildlife.events.on('groundPound', () => audio.play('thunder', { volume: 0.45, rate: 1.8, gap: 0.3 }))
}

function setUpSpotted(game)
{
    const label = document.querySelector('.spotted')
    const wildlife = game.state.wildlife
    const total = Object.keys(SPECIES).length
    const show = () =>
    {
        const names = [...wildlife.spotted].map((name) => SPECIES[name].label)
        label.querySelector('.spotted-text').textContent = `Spotted ${names.length} / ${total}`
        flashHud(label)
        label.title = names.length ? `Spotted: ${names.join(', ')}` : 'Drive close to wildlife to spot it'
    }
    show()

    wildlife.events.on('spotted', (species) =>
    {
        show()
        notify(wildlife.spotted.size === total
            ? `${SPECIES[species].label} spotted — you have found every animal in the valley!`
            : `${SPECIES[species].label} spotted (${wildlife.spotted.size} / ${total})`, { kind: 'wildlife' })
    })
}

function setUpSound(game)
{
    // M mutes and unmutes; remembered in this browser
    const apply = () => audio.configure(audioSettings(settings))
    apply()
    settingsChanged.add(apply)
    audio.music(true)
    window.addEventListener('keydown', (event) =>
    {
        if(event.code !== 'KeyM' || event.repeat)
            return
        settings.muted = !settings.muted
        saveSettings()
        notify(settings.muted ? 'Sound off (M)' : 'Sound on', { kind: 'sound', key: 'sound' })
    })

    // Wind and birdsong by day, rain and stronger wind in bad weather
    let festivalMusic = false
    setInterval(() =>
    {
        const player = game.state.player
        const weather = game.state.weather
        const progress = game.state.day.progress
        const night = progress > 0.55 && progress < 0.95
        const driving = false // on foot: no engine
        const mix = ambientMix({
            mode: 'surface',
            dist: 150,
            biome: 'forest',
            elevation: Math.max(0, player.position.current[1]) * 4,
            driving,
            night,
            weather: weather.storm > 0.5 ? 'storm' : weather.rain > 0.05 ? 'rain' : 'clear',
        })
        // rain and wind follow the weather's strength, not just its kind
        mix.rain = Math.min(1, mix.rain * Math.min(1, weather.rain / 0.7))
        mix.wind = Math.min(1, mix.wind + 0.25 * weather.overcast)
        // a hushed valley has no birdsong until the hush lifts
        mix.forest *= birdsong(weather.mood, weather.moodStrength)
        // the festival's tune near camp, in place of the background music
        const party = game.state.festival.status === 'on'
        mix.festival = party ? 0.85 * Math.max(0, Math.min(1, 1 - (game.state.camp.distance - 25) / 120)) : 0
        if(party !== festivalMusic)
        {
            festivalMusic = party
            audio.music(!party)
        }
        audio.setMix(mix)
    }, 250)

    // Thunder follows each lightning strike after a moment, as if the strike were a few hundred metres away
    let last = game.state.time.elapsed
    setInterval(() =>
    {
        const now = game.state.time.elapsed
        for(const at of strikesBetween(game.state.weather.seed, last, now, game.state.weather.storm))
        {
            const delay = 400 + Math.random() * 2200
            setTimeout(() => audio.play('thunder', { volume: 0.6 + Math.random() * 0.4, gap: 0.8 }), delay)
        }
        last = now
    }, 100)
}

/**
 * The valley map (mapLogic.js), on the Journal's Map tab and on J: the land round camp from the
 * start, and every patch you have been near since, fading to blank paper at the edge of what you
 * have seen. Camp, the lookouts and the cave once found are marked, and you, with the way you face.
 */
function setUpMap(game, menu)
{
    const state = game.state
    const canvas = document.querySelector('.valley-map')
    const where = document.querySelector('.map-where')
    const tab = document.querySelector('.pause-tabs [data-tab="map"]')
    const context = canvas.getContext('2d')
    const elevation = terrainSampler(game.seed)
    const LAND = 256 // pixels a side the land is worked out at, then drawn smooth at the canvas size
    const land = document.createElement('canvas')
    land.width = land.height = LAND
    const landContext = land.getContext('2d')
    const mask = document.createElement('canvas')
    const maskContext = mask.getContext('2d')
    let painted = null // what the land was last painted for

    const draw = () =>
    {
        const seen = state.map.seen
        const view = mapFrame(seen)
        const size = canvas.width
        const scale = size / view.size
        const at = (x, z) => [(x - view.x) * scale, (z - view.z) * scale]

        // the land, worked out again only when there is more of it
        const stamp = `${seen.size}:${view.x}:${view.z}:${view.size}`
        if(painted !== stamp)
        {
            painted = stamp
            const image = landContext.createImageData(LAND, LAND)
            paintMap(image.data, LAND, view, seen, elevation)
            landContext.putImageData(image, 0, 0)
            // the seen cells, blurred, to fade the land out softly at its edges
            const cells = Math.ceil(view.size / MAP.cell) + 2
            mask.width = mask.height = cells * 4
            maskContext.clearRect(0, 0, mask.width, mask.height)
            // each seen cell a soft round spot, so the edge is a gentle, wobbly coastline of paper
            const spot = maskContext.createRadialGradient(0, 0, 0, 0, 0, 8)
            spot.addColorStop(0, 'rgba(255, 255, 255, 1)')
            spot.addColorStop(0.55, 'rgba(255, 255, 255, 0.9)')
            spot.addColorStop(1, 'rgba(255, 255, 255, 0)')
            maskContext.fillStyle = spot
            const ox = Math.floor(view.x / MAP.cell)
            const oz = Math.floor(view.z / MAP.cell)
            for(let cx = 0; cx < cells; cx++)
                for(let cz = 0; cz < cells; cz++)
                    if(isSeen(seen, (ox + cx + 0.5) * MAP.cell, (oz + cz + 0.5) * MAP.cell))
                    {
                        maskContext.setTransform(1, 0, 0, 1, cx * 4 + 2, cz * 4 + 2)
                        maskContext.fillRect(-8, -8, 16, 16)
                    }
            maskContext.setTransform(1, 0, 0, 1, 0, 0)
        }
        context.clearRect(0, 0, size, size)
        context.imageSmoothingEnabled = true
        context.drawImage(land, 0, 0, size, size)
        context.globalCompositeOperation = 'destination-in'
        const [mx, mz] = at(Math.floor(view.x / MAP.cell) * MAP.cell, Math.floor(view.z / MAP.cell) * MAP.cell)
        const cellSize = MAP.cell * scale
        context.drawImage(mask, mx, mz, (mask.width / 4) * cellSize, (mask.height / 4) * cellSize)
        context.globalCompositeOperation = 'destination-over'
        context.fillStyle = '#e9ddbe'
        context.fillRect(0, 0, size, size)
        context.globalCompositeOperation = 'source-over'

        const label = (text, x, y, big = false) =>
        {
            context.font = `700 ${big ? 24 : 18}px system-ui, sans-serif`
            context.textAlign = 'center'
            context.lineWidth = 5
            context.strokeStyle = 'rgba(40, 32, 22, 0.75)'
            context.strokeText(text, x, y)
            context.fillStyle = '#fff6dc'
            context.fillText(text, x, y)
        }
        const dot = (x, y, r, fill) =>
        {
            context.beginPath()
            context.arc(x, y, r, 0, Math.PI * 2)
            context.fillStyle = fill
            context.fill()
            context.lineWidth = 3
            context.strokeStyle = 'rgba(40, 32, 22, 0.8)'
            context.stroke()
        }

        // the lookouts and the cave, once you have been that way
        for(const lookout of state.lookouts.list)
            if(isSeen(seen, lookout.isle.x, lookout.isle.z))
            {
                const [x, y] = at(lookout.isle.x, lookout.isle.z)
                const reached = state.lookouts.reached.has(lookout.index)
                dot(x, y, 9, reached ? '#ffd76a' : '#b9c7d6')
                label(lookout.name, x, y + 30)
            }
        const cave = state.cave
        if(cave.found && Number.isFinite(cave.x) && Number.isFinite(cave.z))
        {
            const [x, y] = at(cave.x, cave.z)
            dot(x, y, 9, '#5a4a3a')
            label('Cave', x, y + 30)
        }
        const dojo = state.dojo
        if(dojo.found)
        {
            const [x, y] = at(dojo.x, dojo.z)
            dot(x, y, 9, '#b23a2e')
            label('Dojo', x, y + 30)
        }
        const hideout = state.hideout
        if(hideout.found)
        {
            const [x, y] = at(hideout.x, hideout.z)
            dot(x, y, 9, '#2e3a5c')
            label(`Hideout${hideout.tricks.size ? ` (${hideout.tricks.size}/${hideout.plan.tricks.length} secrets)` : ''}`, x, y + 30)
        }
        // Kage's challenge: a little star where to go
        const challengeAt = state.kage.challenge ? state.kage.target() : null
        if(challengeAt)
        {
            const [x, y] = at(challengeAt.x, challengeAt.z)
            context.save()
            context.translate(x, y)
            context.beginPath()
            for(let i = 0; i <= 8; i++)
            {
                const a = (i / 8) * Math.PI * 2
                const r = i % 2 ? 4 : 11
                context[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, -Math.cos(a) * r)
            }
            context.fillStyle = '#e3b84d'
            context.fill()
            context.lineWidth = 2.5
            context.strokeStyle = 'rgba(40, 32, 22, 0.8)'
            context.stroke()
            context.restore()
        }

        // camp: a little tent
        const [cx, cy] = at(state.camp.x, state.camp.z)
        context.beginPath()
        context.moveTo(cx, cy - 15)
        context.lineTo(cx + 15, cy + 11)
        context.lineTo(cx - 15, cy + 11)
        context.closePath()
        context.fillStyle = '#e98d3d'
        context.fill()
        context.lineWidth = 3
        context.strokeStyle = 'rgba(40, 32, 22, 0.85)'
        context.stroke()
        label('Camp', cx, cy - 22, true)

        // you: an arrow the way you face (you move along -sin, -cos of your rotation)
        const [px, , pz] = state.player.position.current
        const [ux, uy] = at(px, pz)
        context.save()
        context.translate(ux, uy)
        context.rotate(-state.player.rotation)
        context.beginPath()
        context.moveTo(0, -16)
        context.lineTo(11, 12)
        context.lineTo(0, 6)
        context.lineTo(-11, 12)
        context.closePath()
        context.fillStyle = '#ffffff'
        context.fill()
        context.lineWidth = 3.5
        context.strokeStyle = '#2a6fdb'
        context.stroke()
        context.restore()

        const km = seenArea(seen) / 1e6
        where.textContent = `${km < 10 ? km.toFixed(2) : Math.round(km)} km² of the valley explored · the map fills in as you go`
    }

    tab.addEventListener('click', draw)
    // J opens the Journal at the map, or closes it again
    window.addEventListener('keydown', (event) =>
    {
        if(event.code !== 'KeyJ' || event.repeat || event.target instanceof HTMLInputElement)
            return
        if(document.querySelector('.title-screen:not([hidden])'))
            return
        if(menu.isOpen() && !tab.closest('.pause-page').hidden && tab.getAttribute('aria-selected') === 'true')
        {
            menu.close()
            return
        }
        menu.openPage('voices')
        tab.click()
    })
}

/** "Valley “pinecone”", with its type when it is not a plain valley: "Isles “pinecone”". */
function valleyLabel(seed)
{
    const type = typeOf(seed)
    return `${type === 'valley' ? 'Valley' : VALLEY_TYPES[type].name} “${nameOf(seed)}”`
}

/** " (Isles)" after a valley's name, or nothing for a plain valley. */
function typeWord(seed)
{
    const type = typeOf(seed)
    return type === 'valley' ? '' : ` (${VALLEY_TYPES[type].name})`
}

/**
 * Forget a valley for good: its own saves, its name and when it was played (never another's).
 */
function forgetValley(seed)
{
    const keys = Object.keys(localStorage)
    for(const key of keysOf(keys, seed))
        localStorage.removeItem(key)
    try
    {
        localStorage.setItem(NAMES_KEY, updated(localStorage.getItem(NAMES_KEY), seed))
        localStorage.setItem(PLAYED_KEY, updated(localStorage.getItem(PLAYED_KEY), seed))
    }
    catch {}
}

/**
 * A new valley (valleyTypes.js, worldsLogic.js), from the title screen or the pause menu alike: one
 * page with a name (a friendly one is filled in), the kind of land (a valley, isles, highlands or
 * meadows), and, folded away under More, a seed.
 * `game.openCreate(prefill, back)` opens the page, filled in from a valley for Again; `back` is
 * called on Cancel, to return to where it was opened from.
 */
function setUpValleyTypes(game, menu)
{
    const title = document.querySelector('.title-screen')
    const panel = document.querySelector('.create-panel')
    const backdrop = document.querySelector('.create-backdrop')
    const nameInput = panel.querySelector('.create-name')
    const seedInput = panel.querySelector('.create-seed')
    const more = panel.querySelector('.create-more')
    const clashNote = panel.querySelector('.create-clash')
    const go = panel.querySelector('.create-go')
    const go_to = (seed) =>
    {
        const url = new URL(location.href)
        url.search = ''
        url.searchParams.set('seed', seed)
        goTo(url.href)
    }
    const randomSeed = () => nextSeed(`${game.seed}:${Date.now()}:${Math.random()}`)

    // the lands as cards, one picked at a time
    let land = 'valley'
    let fallback = randomSeed()
    let back = null
    const lands = panel.querySelector('.create-lands')
    lands.replaceChildren(...Object.entries(VALLEY_TYPES).map(([type, spec]) =>
    {
        const button = document.createElement('button')
        button.className = 'type-choice create-land'
        button.type = 'button'
        button.dataset.type = type
        button.setAttribute('role', 'radio')
        button.innerHTML = '<span class="type-swatch" aria-hidden="true"></span><span class="type-words"><strong></strong><span></span></span>'
        button.querySelector('strong').textContent = spec.name
        button.querySelector('.type-words span').textContent = spec.about
        button.addEventListener('click', () => pickLand(type))
        button.addEventListener('keydown', (event) =>
        {
            const order = Object.keys(VALLEY_TYPES)
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.code]
            if(!step)
                return
            event.preventDefault()
            const next = order[(order.indexOf(type) + step + order.length) % order.length]
            pickLand(next)
            lands.querySelector(`[data-type="${next}"]`).focus()
        })
        return button
    }))
    const plan = () => newValley({
        name: nameInput.value,
        seed: seedInput.value,
        type: land,
        fallback,
        existing: valleyList(Object.keys(localStorage), (k) => localStorage.getItem(k)),
    })
    // a seed you already have a valley for: making it again starts that one over, so say so first
    const showClash = () =>
    {
        const { clash } = plan()
        clashNote.hidden = !clash
        clashNote.textContent = clash ? `You already have this valley, “${clash.name}”. Creating it again starts it over from the beginning.` : ''
        go.textContent = clash ? 'Start it over' : 'Create'
        go.classList.toggle('is-sure', false)
        go.classList.toggle('is-over', !!clash)
    }
    const pickLand = (type) =>
    {
        land = type
        for(const button of lands.children)
        {
            const on = button.dataset.type === type
            button.classList.toggle('is-picked', on)
            button.setAttribute('aria-checked', on ? 'true' : 'false')
            button.tabIndex = on ? 0 : -1
        }
        showClash()
    }
    for(const input of [nameInput, seedInput])
    {
        input.addEventListener('input', showClash)
        input.addEventListener('keyup', (event) => event.stopPropagation())
        input.addEventListener('keydown', (event) => event.code !== 'Escape' && event.stopPropagation())
    }

    game.openCreate = (prefill = null, from = null) =>
    {
        back = from
        fallback = randomSeed()
        nameInput.value = prefill ? prefill.name : prettyName(fallback)
        seedInput.value = prefill ? prefill.seed : ''
        more.open = !!prefill // Again shows the seed it grows from
        pickLand(prefill ? prefill.type : 'valley')
        panel.hidden = false
        backdrop.hidden = false
        nameInput.focus()
        nameInput.select()
    }
    const close = () =>
    {
        panel.hidden = true
        backdrop.hidden = true
        const then = back
        back = null
        if(then)
            then()
        else if(!title.hidden)
            title.querySelector('.title-new').focus()
    }
    // typing and picking here never reach the valley behind (Esc is left to close the page)
    for(const type of ['keydown', 'keyup'])
        panel.addEventListener(type, (event) => event.code !== 'Escape' && event.stopPropagation())
    // in the valley (the title has its own keys): Esc goes back to the menu
    window.addEventListener('keydown', (event) =>
    {
        if(event.code === 'Escape' && !panel.hidden && title.hidden)
        {
            close()
            event.stopImmediatePropagation()
        }
    }, { capture: true })
    panel.addEventListener('submit', (event) =>
    {
        event.preventDefault()
        const { seed, name, clash } = plan()
        if(clash && !go.classList.contains('is-sure'))
        {
            go.classList.add('is-sure')
            go.textContent = 'Sure? Start over'
            return
        }
        if(clash)
        {
            if(clash.seed === `${game.seed}`)
                game.importing = true // the valley you are in: do not save it again on the way out
            forgetValley(clash.seed)
        }
        try { localStorage.setItem(NAMES_KEY, updated(localStorage.getItem(NAMES_KEY), seed, name || undefined)) } catch {}
        go_to(seed)
    })
    title.querySelector('.title-new').addEventListener('click', () => game.openCreate())
    panel.querySelector('.close').addEventListener('click', close)
    panel.querySelector('.create-cancel').addEventListener('click', close)
    backdrop.addEventListener('click', () => !panel.hidden && close())
    // the pause menu's "A new valley" opens the same page; Cancel goes back to the menu
    document.querySelector('.seed-random').addEventListener('click', () =>
    {
        menu.close()
        game.openCreate(null, () => menu.open())
    })
}
