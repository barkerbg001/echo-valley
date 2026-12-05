import EventsEmitter from 'events'

import Game from '@/Game.js'
import State from '@/State/State.js'

export default class Controls
{
    constructor()
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()

        this.events = new EventsEmitter()

        this.setKeys()
        this.setPointer()

        this.events.on('debugDown', () =>
        {
            if(location.hash === '#debug')
                location.hash = ''
            else
                location.hash = 'debug'

            location.reload()
        })
    }

    setKeys()
    {
        this.keys = {}
        
        // Map
        this.keys.map = [
            {
                codes: [ 'ArrowUp', 'KeyW' ],
                name: 'forward'
            },
            {
                codes: [ 'ArrowRight', 'KeyD' ],
                name: 'strafeRight'
            },
            {
                codes: [ 'ArrowDown', 'KeyS' ],
                name: 'backward'
            },
            {
                codes: [ 'ArrowLeft', 'KeyA' ],
                name: 'strafeLeft'
            },
            {
                codes: [ 'ShiftLeft', 'ShiftRight' ],
                name: 'boost'
            },
            {
                codes: [ 'KeyP' ],
                name: 'pointerLock'
            },
            {
                codes: [ 'KeyV' ],
                name: 'cameraMode'
            },
            {
                codes: [ 'F3' ],
                name: 'debug'
            },
            {
                codes: [ 'KeyB' ],
                name: 'build'
            },
            {
                codes: [ 'KeyF' ],
                name: 'fullscreen'
            },
            {
                codes: [ 'KeyG' ],
                name: 'character'
            },
            {
                codes: [ 'KeyN' ],
                name: 'weather'
            },
            {
                codes: [ 'KeyE' ],
                name: 'talk'
            },
            {
                codes: [ 'KeyQ' ],
                name: 'carry'
            },
            {
                codes: [ 'KeyR' ],
                name: 'throw'
            },
            { codes: [ 'Digit1', 'Numpad1' ], name: 'slot1' },
            { codes: [ 'Digit2', 'Numpad2' ], name: 'slot2' },
            { codes: [ 'Digit3', 'Numpad3' ], name: 'slot3' },
            { codes: [ 'Digit4', 'Numpad4' ], name: 'slot4' },
            { codes: [ 'Digit5', 'Numpad5' ], name: 'slot5' },
            { codes: [ 'Equal', 'NumpadAdd' ], name: 'zoomIn' },
            { codes: [ 'Minus', 'NumpadSubtract' ], name: 'zoomOut' },
            {
                codes: [ 'Space' ],
                name: 'jump'
            },
            {
                codes: [ 'ControlLeft', 'KeyC' ],
                name: 'crouch'
            },
        ]

        // Down keys
        this.keys.down = {}

        for(const mapItem of this.keys.map)
        {
            this.keys.down[mapItem.name] = false
        }

        // Find in map per code
        this.keys.findPerCode = (key) =>
        {
            return this.keys.map.find((mapItem) => mapItem.codes.includes(key))
        }

        // Event
        window.addEventListener('keydown', (event) =>
        {
            const mapItem = this.keys.findPerCode(event.code)
            if(event.code === 'F3')
                event.preventDefault() // the debug panel, not the browser's find bar

            if(mapItem)
            {
                this.keys.down[mapItem.name] = true
                // a held key repeats keydown; only the first one is a press
                if(event.repeat)
                    return
                this.events.emit('keyDown', mapItem.name)
                this.events.emit(`${mapItem.name}Down`)
            }
        })

        window.addEventListener('keyup', (event) =>
        {
            const mapItem = this.keys.findPerCode(event.code)
            
            if(mapItem)
            {
                this.events.emit('keyUp', mapItem.name)
                this.events.emit(`${mapItem.name}Up`)
                this.keys.down[mapItem.name] = false
            }
        })
    }

    setPointer()
    {
        // Drags that start on the valley itself (not on a button or panel) turn the camera. Each
        // finger is followed on its own: one drags, two pinch to zoom. The wheel moves along the
        // hotbar ('hotbar' events, -1 or 1); + and - zoom.
        this.pointer = {}
        this.pointer.down = false
        this.pointer.touch = false
        this.pointer.deltaTemp = { x: 0, y: 0 }
        this.pointer.delta = { x: 0, y: 0 }
        this.pointer.zoomTemp = 1
        this.pointer.zoom = 1
        this.pointer.dragged = false // has the player ever dragged the view (for the hint)
        this.pointer.follow = false // mouse look where the browser will not lock the pointer: the view follows the mouse over the valley
        const held = new Map() // pointerId -> { x, y }
        const spread = () =>
        {
            const [a, b] = [...held.values()]
            return Math.hypot(a.x - b.x, a.y - b.y)
        }
        let pinch = 0

        window.addEventListener('pointerdown', (event) =>
        {
            if(event.target?.tagName !== 'CANVAS')
                return
            held.set(event.pointerId, { x: event.clientX, y: event.clientY })
            this.pointer.down = true
            this.pointer.touch = event.pointerType === 'touch'
            pinch = held.size === 2 ? spread() : 0
            document.body.classList.add('is-dragging')
        })

        window.addEventListener('pointermove', (event) =>
        {
            // a locked pointer (click-to-look) reports movement only
            if(document.pointerLockElement)
            {
                this.pointer.deltaTemp.x += event.movementX
                this.pointer.deltaTemp.y += event.movementY
                if(Math.abs(event.movementX) + Math.abs(event.movementY) > 0)
                    this.pointer.dragged = true
                return
            }
            const last = held.get(event.pointerId)
            if(!last)
            {
                if(this.pointer.follow && event.pointerType === 'mouse' && event.target?.tagName === 'CANVAS')
                {
                    this.pointer.deltaTemp.x += event.movementX
                    this.pointer.deltaTemp.y += event.movementY
                    if(Math.abs(event.movementX) + Math.abs(event.movementY) > 0)
                        this.pointer.dragged = true
                }
                return
            }
            const dx = event.clientX - last.x
            const dy = event.clientY - last.y
            last.x = event.clientX
            last.y = event.clientY
            if(held.size >= 2)
            {
                const now = spread()
                if(pinch > 0 && now > 0)
                    this.pointer.zoomTemp *= pinch / now
                pinch = now
                return
            }
            this.pointer.deltaTemp.x += dx
            this.pointer.deltaTemp.y += dy
            if(Math.abs(dx) + Math.abs(dy) > 0)
                this.pointer.dragged = true
        })

        const release = (event) =>
        {
            held.delete(event.pointerId)
            this.pointer.down = held.size > 0
            pinch = held.size === 2 ? spread() : 0
            if(!this.pointer.down)
                document.body.classList.remove('is-dragging')
        }
        window.addEventListener('pointerup', release)
        window.addEventListener('pointercancel', release)
        window.addEventListener('blur', () =>
        {
            held.clear()
            this.pointer.down = false
            document.body.classList.remove('is-dragging')
        })

        window.addEventListener('wheel', (event) =>
        {
            // anywhere over the game (the valley, the hotbar, the HUD), but not over a panel that
            // scrolls itself or a box being typed in
            // (with the mouse locked for looking about, every wheel event lands on the locked element, .game)
            const target = event.target instanceof Element ? event.target : null
            if(!document.pointerLockElement)
            {
                if(target?.closest('[role="dialog"], .pause-menu, .help-panel, .favour-list, input, textarea, select'))
                    return
                if(target && !target.closest('canvas, .ui, .game'))
                    return
            }
            event.preventDefault()
            const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1)
            // a mouse notch is about 100 pixels, one slot; a touchpad sends many small ones, so add them up
            wheeled += pixels
            if(Math.abs(wheeled) >= 50)
            {
                const steps = Math.max(1, Math.round(Math.abs(wheeled) / 100))
                for(let i = 0; i < steps; i++)
                    this.events.emit('hotbar', Math.sign(wheeled))
                wheeled = 0
            }
            clearTimeout(wheelRest)
            wheelRest = setTimeout(() => { wheeled = 0 }, 200)
        }, { passive: false })
        let wheeled = 0
        let wheelRest = 0
    }

    update()
    {
        this.pointer.delta.x = this.pointer.deltaTemp.x
        this.pointer.delta.y = this.pointer.deltaTemp.y

        this.pointer.deltaTemp.x = 0
        this.pointer.deltaTemp.y = 0
        // + and - zoom while held
        if(this.keys.down.zoomIn)
            this.pointer.zoomTemp *= 0.965
        if(this.keys.down.zoomOut)
            this.pointer.zoomTemp *= 1 / 0.965
        this.pointer.zoom = this.pointer.zoomTemp
        this.pointer.zoomTemp = 1
    }
}