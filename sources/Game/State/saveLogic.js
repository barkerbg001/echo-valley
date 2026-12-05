import { startProgress } from './favoursLogic.js'

/*
 * Saving and continuing: what is kept between visits, per seed, and how it is checked on the way
 * back in. Everything is stored in localStorage under `echo-valley:<what>:<seed>`; these helpers
 * turn the game's objects into plain data and back, and never trust what they read.
 *
 * Plain logic with no Game imports, so it is tested in Node.
 */

export const LAST_SEED_KEY = 'echo-valley:last-seed'
export const PER_SEED = ['echoes', 'favours', 'upgrades', 'festival', 'place', 'lookouts', 'cave', 'basket', 'voices', 'corners', 'fox-friend', 'builds', 'map', 'dojo', 'hideout']
export const key = (what, seed) => `echo-valley:${what}:${seed}`

const finite = (n) => typeof n === 'number' && Number.isFinite(n)
const count = (n) => (finite(n) && n >= 0 ? Math.floor(n) : 0)
const seconds = (n) => (finite(n) && n >= 0 ? n : 0)

/** A favour's progress as plain data. The race clock is not kept: a race starts again. */
export function packProgress(progress)
{
    return {
        count: progress.count,
        seconds: progress.seconds,
        best: progress.best,
        visited: progress.visited,
        greeted: progress.greeted.filter((who) => typeof who === 'string'),
        bumped: progress.bumped.filter((who) => typeof who === 'string' || typeof who === 'number'),
        failed: progress.failed,
    }
}

/**
 * A favour's progress read back for `plan`, at time `now`. Anything missing or odd falls back to
 * a fresh start; a race in progress starts over, with a full clock.
 */
export function unpackProgress(saved, plan, now)
{
    const progress = startProgress(plan, now)
    if(!saved || typeof saved !== 'object')
        return progress
    if(saved.failed === true)
    {
        progress.failed = true
        return progress
    }
    if(plan.task.type === 'race')
        return progress
    // never finished just by loading: at most one short of done
    const most = Math.max(0, progress.need - 1)
    const task = plan.task
    progress.count = Math.min(count(saved.count), most)
    // time in the water adds up; time in the air does not survive landing, let alone a reload
    progress.seconds = task.type === 'wade' ? Math.min(seconds(saved.seconds), Math.max(0, task.seconds - 0.5)) : 0
    if(finite(saved.best))
        progress.best = Math.min(seconds(saved.best), task.seconds ?? Infinity)
    if(Array.isArray(saved.visited) && saved.visited.length === progress.visited.length)
    {
        progress.visited = saved.visited.map((v) => v === true)
        if(progress.visited.every(Boolean)) // all visited would have finished it: keep the last one to do
            progress.visited[progress.visited.length - 1] = false
        if(task.type === 'patrol')
            progress.count = progress.visited.filter(Boolean).length
    }
    if(Array.isArray(saved.greeted))
        progress.greeted = saved.greeted.filter((who) => typeof who === 'string').slice(0, most)
    if(Array.isArray(saved.bumped))
        progress.bumped = saved.bumped.filter((who) => typeof who === 'string' || typeof who === 'number').slice(0, most)
    if(task.type === 'greet')
        progress.count = progress.greeted.length
    if(task.type === 'bump')
        progress.count = progress.bumped.length
    return progress
}

/** Where the player stands and faces, as plain data. */
export function packPlace(player)
{
    const [x, , z] = player.position.current
    return {
        x: Math.round(x * 100) / 100,
        z: Math.round(z * 100) / 100,
        rotation: Math.round(player.rotation * 1000) / 1000,
        theta: Math.round(player.camera.thirdPerson.theta * 1000) / 1000,
    }
}

/**
 * A saved place read back, or null to start at camp instead: it must be numbers, not absurdly far
 * out, and not in deep water (`elevation` is the terrain height; below 0 is water).
 */
export function unpackPlace(saved, elevation)
{
    if(!saved || typeof saved !== 'object')
        return null
    const { x, z, rotation, theta } = saved
    if(![x, z, rotation].every(finite) || Math.abs(x) > 1e6 || Math.abs(z) > 1e6)
        return null
    const y = elevation(x, z)
    if(!finite(y) || y < -0.3)
        return null
    return { x, y, z, rotation, theta: finite(theta) ? theta : rotation + 0.35 }
}

/** Whether a seed has anything saved worth continuing. `get` reads a localStorage key. */
export function hasProgress(get, seed)
{
    const read = (what) =>
    {
        try { return JSON.parse(get(key(what, seed)) ?? 'null') }
        catch { return get(key(what, seed)) }
    }
    const echoes = read('echoes')
    const favours = read('favours')
    const upgrades = read('upgrades')
    return (Array.isArray(echoes) && echoes.length > 0)
        || (Array.isArray(favours?.atCamp) && favours.atCamp.length > 0)
        || (favours?.active && Object.keys(favours.active).length > 0)
        || (upgrades?.spent > 0)
        || read('festival') === 'done'
        || !!read('place')
}

/** The seed to open with no seed in the address: the last one played, or the default. */
export function startingSeed(urlSeed, lastSeed, fallback)
{
    const clean = (s) => (typeof s === 'string' ? s.trim().slice(0, 40) : '')
    return clean(urlSeed) || clean(lastSeed) || fallback
}
