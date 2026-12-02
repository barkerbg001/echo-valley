// A fox friend. In about half of all valleys Rowan the tracker asks you to make friends with a fox:
// foxes are curious, so they only bolt if you run at them; walk up gently and stand quietly beside
// one for a few seconds, and it trusts you. From then on it trots along behind you, wherever you go
// in that valley, and is still there next time you play it.
//
// Plain JS with no Game imports, so it runs in Node tests.
import { unit } from './weatherTimeline.js'

export const FOX_FAVOUR = {
    title: 'A fox friend',
    ask: 'There’s a fox that watches me from the long grass, but it never comes close. Walk up to one gently (no running!) and stay quiet beside it for a few seconds?',
    thanks: 'It trusts you! I think it’s yours now. I’ll see you both at camp.',
    hint: 'Foxes bolt if you run at them. Walk up slowly, then stand still within 5 metres of one.',
    task: { type: 'befriend', species: 'fox', distance: 5, seconds: 4 },
}

export const FOX_NAMES = ['Ember', 'Rusty', 'Pip', 'Maple', 'Saffron', 'Juniper', 'Biscuit', 'Clementine', 'Sorrel', 'Hazel']

/** Whether Rowan asks for a fox friend in this valley (about half do), rather than finding the birds. */
export const wantsFox = (gameSeed) => unit(`${gameSeed}:fox-favour`, 0) < 0.5

/** The name the fox friend goes by in this valley. */
export const foxName = (gameSeed) => FOX_NAMES[Math.floor(unit(`${gameSeed}:fox-name`, 0) * FOX_NAMES.length)]

export const FOLLOW = {
    behind: 2.4, // metres behind the player
    aside: 1.1, // and a little to one side
    trot: 4.2, // metres a second, catching up a little way
    dash: 11, // and when it has fallen well behind
    near: 0.6, // close enough to its spot to sit
    far: 60, // further than this (a jump off a cliff, a long glide), it simply catches up
}

export const PET = {
    reach: 3.4, // metres: close enough to reach down and give it a scratch (it sits about 2.6 m away)
    lasts: 2.2, // seconds the fox stays still, happily, to be petted
}

/** What is said when you pet your fox: a different line each time, round and round. */
export function petWords(name, times)
{
    const lines = [
        `${name} leans into your hand`,
        `${name} loves a scratch behind the ears`,
        `${name} rolls over for a tummy rub`,
        `${name} gives a happy little yip`,
        `${name}\u2019s tail wags so hard the whole fox wiggles`,
        `${name} nuzzles your hand`,
    ]
    return lines[times % lines.length]
}

/** A friend fox, starting at (x, z). */
export const newFoxFriend = (x, z) => ({ x, z, heading: 0, moving: false, fast: false })

/**
 * Move the fox friend on by `dt` seconds after `player` ({ x, z, rotation }, the way the player
 * faces): it trots to a spot a little behind and beside them, runs to catch up if left behind,
 * and sits when it gets there.
 */
export function followStep(fox, player, dt)
{
    const tx = player.x + Math.sin(player.rotation) * FOLLOW.behind + Math.cos(player.rotation) * FOLLOW.aside
    const tz = player.z + Math.cos(player.rotation) * FOLLOW.behind - Math.sin(player.rotation) * FOLLOW.aside
    const dx = tx - fox.x
    const dz = tz - fox.z
    const distance = Math.hypot(dx, dz)
    if(distance > FOLLOW.far)
    {
        fox.x = tx
        fox.z = tz
        fox.moving = false
        fox.fast = false
        return fox
    }
    if(distance <= FOLLOW.near)
    {
        fox.moving = false
        fox.fast = false
        return fox
    }
    const speed = distance > 7 ? Math.min(FOLLOW.dash, distance * 1.6) : Math.min(FOLLOW.trot, distance * 1.8)
    const step = Math.min(distance, speed * dt)
    fox.x += (dx / distance) * step
    fox.z += (dz / distance) * step
    fox.heading = Math.atan2(dx, dz)
    fox.moving = true
    fox.fast = speed > 5
    return fox
}
