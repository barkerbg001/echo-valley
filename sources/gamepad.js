// Gamepad play (gamepadLogic.js reads the pad): walk with the left stick, look with the right,
// A jump, X talk (or pet your fox), Y pick up or set down, LB throw, RB/RT run, Start the menu, B back.
// In menus the d-pad or stick moves the highlight and A presses it. Losing the pad pauses the game.
import { ORBIT } from '@/State/cameraLogic.js'
import { readPad, lookTurn, menuStep, deadzone } from './gamepadLogic.js'

const KEY_GLYPHS = { '.talk-prompt .key': ['E', 'X'], '.carry-prompt .key': ['Q', 'Y'], '.throw-prompt .key': ['R', 'LB'] }

export function setUpGamepad(game, menu, notify)
{
    const controls = game.state.controls
    const keys = controls.keys.down
    const camera = game.state.player.camera.thirdPerson
    let previous = null
    let menuHeld = 0 // seconds a stick has been held over in a menu (so it repeats, gently)
    let usingPad = false
    let padJump = false // the jump being held is the pad's
    let last = performance.now()
    const setBy = { forward: false, backward: false, strafeLeft: false, strafeRight: false, boost: false, crouch: false }

    const showGlyphs = (pad) =>
    {
        if(pad === usingPad)
            return
        usingPad = pad
        document.body.classList.toggle('is-gamepad', pad)
        for(const [selector, [key, button]] of Object.entries(KEY_GLYPHS))
            for(const element of document.querySelectorAll(selector))
                element.textContent = pad ? button : key
    }
    window.addEventListener('keydown', () => showGlyphs(false), { passive: true })
    window.addEventListener('pointerdown', () => showGlyphs(false), { passive: true })

    /** The menu or card open on top now, if any: its buttons are what the pad moves between. */
    const openPanel = () =>
    {
        const visible = (selector) =>
        {
            const element = document.querySelector(selector)
            return element && !element.hidden && element.offsetParent !== null ? element : null
        }
        return visible('.valleys-panel') ?? visible('.credits-panel:not(.valleys-panel)') ?? visible('.character-panel') ?? visible('.pause-menu .pause-page:not([hidden])')
            ?? visible('.postcard-panel') ?? visible('.share-panel') ?? visible('.finale-card') ?? visible('.stone-panel')
            ?? visible('.title-screen') ?? visible('.favour-card') ?? visible('.build-panel')
    }
    const focusables = (panel) => [...panel.querySelectorAll('button, [role="tab"], input:not([type="hidden"]), [tabindex="0"]')]
        .filter((element) => !element.disabled && element.offsetParent !== null && !element.closest('[hidden]'))

    const releaseAll = () =>
    {
        for(const name of Object.keys(setBy))
            if(setBy[name])
            {
                keys[name] = false
                setBy[name] = false
            }
        if(padJump)
        {
            keys.jump = false
            padJump = false
            controls.events.emit('jumpUp')
        }
        previous = null
    }

    const escape = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }))

    const tick = (now) =>
    {
        requestAnimationFrame(tick)
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now
        const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected !== false)
        if(!pad)
            return
        const state = readPad(pad, previous)
        previous = state.down
        const busy = state.down.size > 0 || state.move.forward || state.move.backward || state.move.left || state.move.right || state.look.x || state.look.y
        if(busy)
            showGlyphs(true)

        const panel = openPanel()
        if(panel)
        {
            // menus: move the highlight, press it, or back out
            releaseAll()
            previous = state.down
            const items = focusables(panel)
            const active = document.activeElement
            const slider = active?.type === 'range' && items.includes(active)
            // a highlighted slider: left and right move it rather than the highlight
            if(slider && (state.pressedNow.has('left') || state.pressedNow.has('right')))
            {
                if(state.pressedNow.has('right'))
                    active.stepUp()
                else
                    active.stepDown()
                active.dispatchEvent(new Event('input', { bubbles: true }))
                state.pressedNow.delete('left')
                state.pressedNow.delete('right')
            }
            let step = menuStep(state)
            const stick = deadzone(pad.axes?.[1] ?? 0) || deadzone(pad.axes?.[0] ?? 0)
            if(!step && stick)
            {
                menuHeld += dt
                if(menuHeld > 0.35)
                {
                    menuHeld = 0.2
                    step = Math.sign(stick)
                }
            }
            else if(!stick)
                menuHeld = 0.35 // the next push moves at once
            if(step && items.length)
            {
                const at = items.indexOf(document.activeElement)
                items[(at + step + items.length) % items.length].focus()
            }
            if(state.pressedNow.has('a'))
            {
                if(items.includes(document.activeElement))
                    document.activeElement.click()
                else
                    items[0]?.focus()
            }
            if(state.pressedNow.has('b'))
                escape()
            if(state.pressedNow.has('start') && menu.isOpen())
                menu.close()
            return
        }

        // playing: walk, run, look, jump, talk, carry
        const want = { forward: state.move.forward, backward: state.move.backward, strafeLeft: state.move.left, strafeRight: state.move.right, boost: state.move.run, crouch: state.down.has('lt') }
        for(const [name, on] of Object.entries(want))
        {
            if(on && !keys[name])
            {
                keys[name] = true
                setBy[name] = true
                if(name === 'forward')
                    controls.events.emit('forwardDown')
            }
            else if(!on && setBy[name])
            {
                keys[name] = false
                setBy[name] = false
                if(name === 'forward')
                    controls.events.emit('forwardUp')
            }
        }
        if(state.look.x || state.look.y)
        {
            const turn = lookTurn(state.look, dt, camera.options)
            camera.theta = camera.theta + turn.theta
            camera.phi = Math.min(ORBIT.phiMax, Math.max(ORBIT.phiMin, camera.phi + turn.phi))
        }
        if(state.pressedNow.has('a'))
        {
            keys.jump = true
            padJump = true
            controls.events.emit('jumpDown')
        }
        else if(padJump && !state.down.has('a'))
        {
            keys.jump = false // let go: the glide (held jump) ends too
            padJump = false
            controls.events.emit('jumpUp')
        }
        if(state.pressedNow.has('x'))
            controls.events.emit('talkDown')
        if(state.pressedNow.has('y'))
            controls.events.emit('carryDown')
        if(state.pressedNow.has('lb'))
            controls.events.emit('throwDown')
        if(state.pressedNow.has('back'))
            controls.events.emit('buildDown')
        if(state.pressedNow.has('left'))
            controls.events.emit('hotbar', -1)
        if(state.pressedNow.has('right'))
            controls.events.emit('hotbar', 1)
        if(state.pressedNow.has('start'))
            menu.open()
        if(state.pressedNow.has('b'))
            escape()
    }
    requestAnimationFrame(tick)

    window.addEventListener('gamepadconnected', () =>
    {
        notify({ title: 'Controller connected', detail: 'Left stick walks, right stick looks, A jumps, X talks' }, { kind: 'info' })
    })
    window.addEventListener('gamepaddisconnected', () =>
    {
        releaseAll()
        showGlyphs(false)
        const playing = document.querySelector('.title-screen')?.hidden !== false && !menu.isOpen()
        if(playing)
            menu.open() // the valley waits for you
        notify({ title: 'Controller disconnected', detail: 'The valley is paused. Reconnect it, or carry on with the keyboard.' }, { kind: 'info' })
    })
}
