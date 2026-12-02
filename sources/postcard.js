// Postcards: frame a view, write a line on it, and send a link that opens on that very moment (where
// you stood, how the camera was turned, the time of day and the weather), with a picture of the
// card to keep. Opening one puts you where it was taken, with the card in your hand.
import { key } from '@/State/saveLogic.js'
import { KINDS } from '@/State/weatherTimeline.js'
import { postcardLink, readPostcard, postcardText, timeOfDay } from '@/State/postcardLogic.js'

const CARD = { width: 1200, height: 860, margin: 36, ratio: 1.6 }

/**
 * Before the game starts: a postcard in the address becomes the place to start in its valley, so
 * the player is put where it was taken. Returns the postcard, or null.
 */
export function takeUpPostcard(seed)
{
    const postcard = readPostcard(location.search)
    if(!postcard)
        return null
    try
    {
        localStorage.setItem(key('place', seed), JSON.stringify({ x: postcard.x, z: postcard.z, rotation: postcard.theta, theta: postcard.theta }))
    }
    catch {}
    // tidy the address: the valley's own link is what stays
    const url = new URL(location.href)
    url.searchParams.delete('pc')
    url.searchParams.delete('note')
    history.replaceState(null, '', url)
    return postcard
}

/** The words for the weather on a card. */
const weatherWords = (kind) => (kind && kind !== 'clear' ? KINDS[kind].label.toLowerCase() : '')

export function setUpPostcards(game, postcard, audio)
{
    const state = game.state
    const ui = document.querySelector('.ui')
    const button = document.querySelector('.postcard-button')
    const frame = document.querySelector('.postcard-frame')
    const windowBox = frame.querySelector('.postcard-window')
    const form = frame.querySelector('.postcard-bar')
    const note = frame.querySelector('.postcard-note')
    const panel = document.querySelector('.postcard-panel')
    const image = panel.querySelector('.postcard-image')
    const text = panel.querySelector('.postcard-text')
    const field = panel.querySelector('.postcard-link')
    const shareButton = panel.querySelector('.postcard-share')
    const save = panel.querySelector('.postcard-save')
    const status = panel.querySelector('.postcard-status')
    const touch = matchMedia('(pointer: coarse)').matches
    let card = null // the last postcard taken: { link, words, blob }

    // ---------------------------------------------------------------- framing
    const framing = () => !frame.hidden
    const open = () =>
    {
        if(framing())
            return
        panel.hidden = true
        ui.classList.add('is-postcard')
        frame.hidden = false
        audio.play('click', { volume: 0.6 })
    }
    const close = () =>
    {
        frame.hidden = true
        ui.classList.remove('is-postcard')
    }
    button.addEventListener('click', open)
    frame.querySelector('.postcard-cancel').addEventListener('click', close)
    // writing on the card must not move the player; Esc still puts it down
    for(const type of ['keydown', 'keyup'])
        note.addEventListener(type, (event) => event.code !== 'Escape' && event.stopPropagation())
    window.addEventListener('keydown', (event) =>
    {
        if(event.repeat)
            return
        if(event.code === 'Escape' && framing())
            close()
        else if(event.code === 'Escape' && !panel.hidden)
            panel.hidden = true
        else if(event.code === 'KeyO' && !framing() && !(event.target instanceof HTMLInputElement) && !state.time.paused
            && ![...document.querySelectorAll('.ui [role=dialog]')].some((dialog) => !dialog.hidden))
            open()
    })

    // ---------------------------------------------------------------- taking it
    const view = () =>
    {
        const [x, y, z] = state.player.position.current
        const camera = state.player.camera.thirdPerson
        return { x, y, z, theta: camera.theta, phi: camera.phi, distance: camera.distance, day: state.day.progress, weather: state.weather.kind }
    }

    /** The view inside the frame, drawn onto the card with its border, stamp and words. */
    const draw = (words, moment) =>
    {
        const renderer = game.view.renderer.instance
        const canvas = renderer.domElement
        // draw a fresh frame and copy it straight away, before the browser clears it
        renderer.render(game.view.scene, game.view.camera.instance)
        const box = windowBox.getBoundingClientRect()
        const where = canvas.getBoundingClientRect()
        const scale = canvas.width / where.width
        const sx = (box.left - where.left) * scale
        const sy = (box.top - where.top) * scale
        const sw = box.width * scale
        const sh = box.height * scale

        const out = document.createElement('canvas')
        out.width = CARD.width
        out.height = CARD.height
        const c = out.getContext('2d')
        const m = CARD.margin
        const pw = CARD.width - m * 2
        const ph = Math.round(pw / CARD.ratio)
        c.fillStyle = '#f6efe0'
        c.fillRect(0, 0, out.width, out.height)
        c.drawImage(canvas, sx, sy, sw, sh, m, m, pw, ph)
        c.strokeStyle = 'rgba(74, 59, 44, 0.25)'
        c.lineWidth = 2
        c.strokeRect(m, m, pw, ph)

        // the stamp, top right
        c.save()
        c.translate(m + pw - 120, m + 64)
        c.rotate(0.07)
        c.fillStyle = 'rgba(255, 250, 238, 0.92)'
        c.fillRect(-82, -40, 164, 80)
        c.setLineDash([7, 5])
        c.strokeStyle = '#b0622a'
        c.lineWidth = 3
        c.strokeRect(-76, -34, 152, 68)
        c.fillStyle = '#b0622a'
        c.textAlign = 'center'
        c.font = 'bold 22px Helvetica, Arial, sans-serif'
        c.fillText('ECHO VALLEY', 0, 8)
        c.restore()

        // the words underneath: the note in ink, and where and when in small print
        const base = m + ph + 70
        c.textAlign = 'left'
        c.fillStyle = '#3d3024'
        c.font = 'italic 36px Georgia, "Times New Roman", serif'
        const line = words ? `“${words}”` : 'Greetings from Echo Valley'
        c.fillText(line, m + 10, base, pw * 0.64)
        c.textAlign = 'right'
        c.fillStyle = '#8a7458'
        c.font = '22px Helvetica, Arial, sans-serif'
        c.fillText(moment, m + pw - 10, base - 6, pw * 0.34)
        return out
    }

    form.addEventListener('submit', async (event) =>
    {
        event.preventDefault()
        const now = view()
        const words = note.value
        const link = postcardLink(location.href, game.seed, now, words)
        const moment = [`“${game.seed}”`, timeOfDay(now.day), weatherWords(now.weather)].filter(Boolean).join(' · ')
        let picture = null
        try { picture = draw(words.trim(), moment) }
        catch {} // a picture is a bonus: the link still works without one
        close()
        audio.play('place', { volume: 0.9, rate: 1.7, gap: 0.05 })
        setTimeout(() => audio.play('place', { volume: 0.7, rate: 1.2, gap: 0.05 }), 90)

        const url = picture ? picture.toDataURL('image/jpeg', 0.9) : ''
        image.hidden = !url
        image.src = url
        image.alt = words ? `Postcard: ${words}` : 'Postcard from Echo Valley'
        save.hidden = !url
        save.href = url
        save.download = `echo-valley-postcard-${String(game.seed).replace(/[^\w-]+/g, '-').slice(0, 30) || 'valley'}.jpg`
        card = { link, words: postcardText(game.seed, words), picture }
        const weather = weatherWords(now.weather)
        text.textContent = `Whoever opens the link stands right where you stood, ${timeOfDay(now.day)}${weather ? `, in the ${weather}` : ''}, looking the same way.`
        field.value = link
        shareButton.textContent = touch && navigator.share ? 'Send it' : 'Copy link'
        status.textContent = ''
        panel.hidden = false
        field.focus()
        field.select()
    })

    // ---------------------------------------------------------------- sending it
    panel.querySelector('.close').addEventListener('click', () => { panel.hidden = true })
    panel.addEventListener('keydown', (event) =>
    {
        event.stopPropagation() // keys in the panel do not move the player
        if(event.code === 'Escape')
            panel.hidden = true
    })
    shareButton.addEventListener('click', async () =>
    {
        if(!card)
            return
        if(touch && navigator.share)
        {
            try
            {
                const blob = card.picture && await new Promise((resolve) => card.picture.toBlob(resolve, 'image/jpeg', 0.9))
                const files = blob ? [new File([blob], save.download, { type: 'image/jpeg' })] : []
                const data = { title: 'A postcard from Echo Valley', text: card.words, url: card.link }
                await navigator.share(files.length && navigator.canShare?.({ files }) ? { ...data, files } : data)
                return
            }
            catch(error)
            {
                if(error?.name === 'AbortError')
                    return
            }
        }
        field.focus()
        field.select()
        status.textContent = 'Select the link and copy it'
        try
        {
            await navigator.clipboard.writeText(`${card.words} ${card.link}`)
            status.textContent = 'Copied: paste it to a friend'
        }
        catch {}
    })

    // ---------------------------------------------------------------- receiving one
    if(!postcard)
        return
    const camera = state.player.camera.thirdPerson
    camera.theta = postcard.theta
    camera.phi = postcard.phi
    camera.distance = postcard.distance
    state.day.timeProgress = postcard.day
    state.day.progress = postcard.day
    if(postcard.weather)
    {
        const weather = state.weather
        const values = KINDS[postcard.weather]
        weather.forced = { kind: postcard.weather, at: state.time.elapsed - weather.constructor.FORCE_BLEND, from: values }
        weather.update()
    }
    // taken up on a lookout's stones: back up there once the ground is in
    const lift = () =>
    {
        const ground = state.chunks.getElevationForPosition(postcard.x, postcard.z)
        if(typeof ground !== 'number')
            return setTimeout(lift, 200)
        if(postcard.y > ground + 1.2)
        {
            const position = state.player.position
            position.current[0] = position.previous[0] = postcard.x
            position.current[1] = position.previous[1] = postcard.y + 0.05
            position.current[2] = position.previous[2] = postcard.z
        }
    }
    lift()

    const welcome = document.querySelector('.postcard-welcome')
    welcome.querySelector('.postcard-from').textContent = `A postcard from the valley “${game.seed}”`
    welcome.querySelector('.postcard-words').textContent = postcard.note ? `“${postcard.note}”` : ''
    const weather = weatherWords(postcard.weather)
    welcome.querySelector('.postcard-when').textContent = `Taken ${timeOfDay(postcard.day)}${weather ? `, in the ${weather}` : ''}. You are standing where it was taken.`
    welcome.hidden = false
    const put = () => { welcome.hidden = true }
    welcome.querySelector('.postcard-look').addEventListener('click', put)
    // walking off puts it down too
    const from = [postcard.x, postcard.z]
    const check = setInterval(() =>
    {
        const [x, , z] = state.player.position.current
        if(welcome.hidden || Math.hypot(x - from[0], z - from[1]) > 12)
        {
            put()
            clearInterval(check)
        }
    }, 500)
}
