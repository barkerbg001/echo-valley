// Gamepads: the standard layout (Xbox-style names; PlayStation and Switch pads map the same way in
// browsers) read into what the game wants: which way to walk, how to turn the camera, and which
// buttons were just pressed. Plain JS, so it runs in Node tests.

export const BUTTONS = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 }
export const DEADZONE = 0.3 // sticks rest a little off centre; ignore that
export const LOOK_SPEED = 2.6 // radians a second at full tilt, before the player's look speed

const pressed = (button) => !!button && (typeof button === 'object' ? button.pressed || button.value > 0.5 : button > 0.5)

/** A stick's value with its dead zone taken out, rescaled so it still reaches 1. */
export function deadzone(value, zone = DEADZONE)
{
    const size = Math.abs(value)
    if(!(size > zone))
        return 0
    return Math.sign(value) * Math.min(1, (size - zone) / (1 - zone))
}

/**
 * What a pad is doing now: { move: { forward, backward, left, right, run }, look: { x, y }, down }
 * where `down` is the set of button names held. `previous` (a set, or null) gives `pressedNow`:
 * the buttons pressed since last time.
 */
export function readPad(pad, previous = null)
{
    const axes = pad?.axes ?? []
    const buttons = pad?.buttons ?? []
    const down = new Set(Object.entries(BUTTONS).filter(([, i]) => pressed(buttons[i])).map(([name]) => name))
    const x = deadzone(axes[0] ?? 0)
    const y = deadzone(axes[1] ?? 0)
    const move = {
        forward: y < 0 || down.has('up'),
        backward: y > 0 || down.has('down'),
        left: x < 0, // the d-pad's left and right choose a hotbar slot
        right: x > 0,
        run: down.has('rb') || down.has('rt') || down.has('ls'),
    }
    const look = { x: deadzone(axes[2] ?? 0), y: deadzone(axes[3] ?? 0) }
    const pressedNow = new Set([...down].filter((name) => !previous?.has(name)))
    return { move, look, down, pressedNow }
}

/** How far to turn the camera this frame: { theta, phi } in radians, for the player's settings. */
export function lookTurn(look, dt, { sensitivity = 1, invert = false } = {})
{
    const speed = LOOK_SPEED * sensitivity * dt
    return { theta: -look.x * speed, phi: (invert ? 1 : -1) * look.y * speed * 0.7 }
}

/** In a menu: which way the highlight moves for a stick or d-pad push (-1 back, 1 on, 0 stay). */
export function menuStep(state)
{
    if(state.pressedNow.has('up') || state.pressedNow.has('left'))
        return -1
    if(state.pressedNow.has('down') || state.pressedNow.has('right'))
        return 1
    return 0
}
