// Echo Valley free roam: an endless valley driven in third person.
// Shares the main app's settings (volume, sound, music) and sound engine, so the two feel like one product.
import './style.css'
import Game from '@/Game.js'
import { audio } from '../audio/audio.js'
import { ambientMix } from '../audio/mix.js'
import { loadSettings } from '../persistence/settings.js'

const DEFAULT_SEED = 'p'

function readSeed()
{
    const raw = new URLSearchParams(location.search).get('seed')
    const seed = (raw ?? '').trim().slice(0, 40)
    return seed || DEFAULT_SEED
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

const root = document.querySelector('.game')
const loading = document.querySelector('.loading')
const seed = readSeed()

// Seed box: changing it reloads the valley with another seed (shareable URL)
const seedForm = document.querySelector('.seed')
const seedInput = seedForm.querySelector('input')
seedInput.value = seed === DEFAULT_SEED ? '' : seed
seedInput.placeholder = 'default'
seedForm.addEventListener('submit', (event) =>
{
    event.preventDefault()
    const next = seedInput.value.trim()
    const url = new URL(location.href)
    if(next) url.searchParams.set('seed', next)
    else url.searchParams.delete('seed')
    location.href = url.toString()
})
// Typing a seed must not drive the car
seedInput.addEventListener('keydown', (event) => event.stopPropagation())
seedInput.addEventListener('keyup', (event) => event.stopPropagation())

if(!hasWebGL())
{
    loading.textContent = '3D graphics are not available in this browser, so the valley cannot be shown.'
}
else
{
    const game = new Game({ seed })
    root.append(game.view.renderer.instance.domElement)
    window.__valley = game

    // Hide the loading notice once the first terrain is in place
    const waitForTerrain = () =>
    {
        const elevation = game.state.chunks.getElevationForPosition(game.state.player.position.current[0], game.state.player.position.current[2])
        if(typeof elevation === 'number' || performance.now() > 15000)
            loading.classList.add('is-hidden')
        else
            setTimeout(waitForTerrain, 200)
    }
    waitForTerrain()

    setUpTouchPad(game)
    setUpSound(game)
}

function setUpTouchPad(game)
{
    const down = game.state.controls.keys.down
    for(const button of document.querySelectorAll('.touch-pad [data-key]'))
    {
        const key = button.dataset.key
        const press = (event) => { event.preventDefault(); event.stopPropagation(); down[key] = true }
        const release = (event) => { event.preventDefault(); event.stopPropagation(); down[key] = false }
        button.addEventListener('pointerdown', press)
        button.addEventListener('pointerup', release)
        button.addEventListener('pointerleave', release)
        button.addEventListener('pointercancel', release)
    }
}

function setUpSound(game)
{
    const settings = loadSettings()
    audio.configure(settings)
    audio.music(true)

    // Wind and forest by day, more wind and the engine while driving, quieter birds at night
    setInterval(() =>
    {
        const player = game.state.player
        const progress = game.state.day.progress
        const night = progress > 0.55 && progress < 0.95
        const driving = player.speed > 0.01
        audio.setMix(ambientMix({
            mode: 'surface',
            dist: 150,
            biome: 'forest',
            elevation: Math.max(0, player.position.current[1]) * 4,
            driving,
            night,
        }))
    }, 500)
}
