// Toast cards: small cards that slide in at the top right (top middle on a phone), each with an
// icon, a title and a line under it, stacking up to three at once. A card with a `key` updates in
// place rather than stacking (the echo count, say). The words are split by toastLogic.js.
import { TOASTS, splitMessage, duration } from './toastLogic.js'

const svg = (inner) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`

/** What each kind of message looks like: an icon and the colour of its badge. */
export const KINDS = {
    info: { colour: '#7f8ea3', icon: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>') },
    echo: { colour: '#5bc8e8', icon: svg('<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/><path d="M19 17l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>') },
    camp: { colour: '#e98d3d', icon: svg('<path d="M12 3c.6 3.2 4.5 4.8 4.5 9.2a4.5 4.5 0 0 1-9 0c0-2.4 1.4-3.6 1.9-5.4.9 1 1.6 1.9 1.9 3C11.9 8 12 5.4 12 3z"/><path d="M5 21l14-3M19 21L5 18"/>') },
    friend: { colour: '#ff7aa2', icon: svg('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>') },
    favour: { colour: '#f2b134', icon: svg('<path d="M6 3h9l3 3v15H6z"/><path d="M9 10h6M9 14h6M9 18h3"/>') },
    corner: { colour: '#7bd389', icon: svg('<circle cx="12" cy="8" r="2.5"/><path d="M12 5.5V3M12 13v8M14.5 8H17M7 8h2.5M9 21c0-3 1.5-5 3-6 1.5 1 3 3 3 6"/>') },
    place: { colour: '#9b8cff', icon: svg('<path d="M3 20l6-11 4 6 3-4 5 9z"/><path d="M14 6l2-2 2 2"/>') },
    power: { colour: '#ffd23f', icon: svg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>') },
    knack: { colour: '#c9a0ff', icon: svg('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>') },
    upgrade: { colour: '#ffc94a', icon: svg('<circle cx="12" cy="12" r="9"/><path d="M12 16V8M8.5 11.5L12 8l3.5 3.5"/>') },
    festival: { colour: '#ff9e5e', icon: svg('<path d="M12 2v3M7 5h10l-1 4H8z"/><path d="M8 9c-1 2-1 7 0 9h8c1-2 1-7 0-9"/><path d="M10 21h4"/>') },
    wildlife: { colour: '#8fcf6a', icon: svg('<circle cx="7" cy="9" r="1.8"/><circle cx="12" cy="6.5" r="1.8"/><circle cx="17" cy="9" r="1.8"/><path d="M12 12c-3 0-5 3-5 5.2C7 19 8.5 20 10 19.5c1-.3 3-.3 4 0 1.5.5 3-.5 3-2.3 0-2.2-2-5.2-5-5.2z"/>') },
    mood: { colour: '#a9c7e8', icon: svg('<path d="M12 3v2M5.6 5.6l1.4 1.4M3 12h2M17 7l1.4-1.4"/><path d="M8 13a4 4 0 0 1 7.4-2.1"/><path d="M8 20h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.6A3 3 0 0 0 8 20z"/>') },
    moon: { colour: '#c9bfff', icon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>') },
    sound: { colour: '#7f8ea3', icon: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>') },
}

export function createToasts(container)
{
    const live = [] // { card, key, timer }

    const leave = (entry) =>
    {
        const at = live.indexOf(entry)
        if(at < 0)
            return
        live.splice(at, 1)
        clearTimeout(entry.timer)
        entry.card.classList.add('is-leaving')
        setTimeout(() => entry.card.remove(), 350)
    }

    const fill = (card, words, kind) =>
    {
        const look = KINDS[kind] ?? KINDS.info
        card.style.setProperty('--accent', look.colour)
        card.querySelector('.toast-icon').innerHTML = look.icon
        card.querySelector('.toast-title').textContent = words.title
        const detail = card.querySelector('.toast-detail')
        detail.textContent = words.detail
        detail.hidden = !words.detail
    }

    /** Show a message: a sentence (split into a title and a line), or { title, detail }. */
    let holding = false
    const waiting = [] // what was said while held, said once let go

    const notify = function notify(message, { kind = 'info', key = null } = {})
    {
        if(holding)
        {
            waiting.push([message, { kind, key }])
            return
        }
        const words = splitMessage(message)
        if(!words.title)
            return
        // the same card again (by key, or the very same words): update it and keep it up longer
        const same = live.find((entry) => (key && entry.key === key) || entry.text === `${words.title}|${words.detail}`)
        if(same)
        {
            fill(same.card, words, kind)
            same.text = `${words.title}|${words.detail}`
            same.card.classList.remove('is-bumped')
            void same.card.offsetWidth // restart the little bump
            same.card.classList.add('is-bumped')
            clearTimeout(same.timer)
            same.timer = setTimeout(() => leave(same), duration(words) * 1000)
            return
        }

        while(live.length >= TOASTS.most)
            leave(live[0])

        const card = document.createElement('div')
        card.className = 'toast-card'
        card.setAttribute('role', 'status')
        card.innerHTML = '<span class="toast-icon"></span><span class="toast-words"><strong class="toast-title"></strong><span class="toast-detail"></span></span>'
        fill(card, words, kind)
        container.append(card)
        const entry = { card, key, text: `${words.title}|${words.detail}`, timer: 0 }
        entry.timer = setTimeout(() => leave(entry), duration(words) * 1000)
        live.push(entry)
        card.addEventListener('click', () => leave(entry))
    }

    /** Hold messages back (behind the title screen, say), and let them go later, in order. */
    notify.hold = (on) =>
    {
        holding = on
        if(!on)
            for(const [i, [message, options]] of waiting.splice(0).entries())
                setTimeout(() => notify(message, options), i * 1100) // one at a time, not all at once
    }
    return notify
}
