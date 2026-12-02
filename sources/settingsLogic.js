// Player settings from the pause menu: sound levels and how the camera feels. Kept in this browser
// for every valley, and checked on the way back in. Plain JS, so it runs in Node tests.

export const SETTINGS_KEY = 'echo-valley:settings'
export const OLD_MUTED_KEY = 'echo-valley:muted' // before the menu, M was the only sound setting

export const DEFAULTS = Object.freeze({
    volume: 0.7, // everything
    music: 1, // the music, as a share of the volume
    sound: 1, // effects and the valley's sounds
    muted: false,
    sensitivity: 1, // how far the camera turns per drag
    invert: false, // drag up to look down
    calm: false, // no glide after a flick, and a steady follow: less motion on screen
    mouseLook: true, // click the valley once, then the camera follows the mouse (Esc frees it); off: drag to look
    hudAll: false, // keep every count on screen, not only when it changes
    controlHints: true, // a small hint for each control until it is tried (the full list is in the menu)
    bigText: false, // everything on screen a size larger: words, buttons, cards and the hotbar
})

/** The range each number may take. */
export const RANGES = Object.freeze({
    volume: [0, 1],
    music: [0, 1],
    sound: [0, 1],
    sensitivity: [0.4, 2],
})

/** Settings read back from storage (`raw`: the stored text, or null), anything odd falling back to its default. */
export function readSettings(raw, oldMuted = null)
{
    let saved = null
    try { saved = JSON.parse(raw ?? 'null') } catch {}
    const out = { ...DEFAULTS }
    if(oldMuted === '1')
        out.muted = true
    if(!saved || typeof saved !== 'object' || Array.isArray(saved))
        return out
    for(const [name, [min, max]] of Object.entries(RANGES))
        if(typeof saved[name] === 'number' && Number.isFinite(saved[name]))
            out[name] = Math.min(max, Math.max(min, saved[name]))
    for(const name of ['muted', 'invert', 'calm', 'mouseLook', 'hudAll', 'controlHints', 'bigText'])
        if(typeof saved[name] === 'boolean')
            out[name] = saved[name]
    return out
}

/** The sound engine's settings for these: { sound, music, volume, musicVolume, soundVolume }. */
export function audioSettings(settings)
{
    return {
        sound: !settings.muted && settings.sound > 0,
        music: !settings.muted && settings.music > 0,
        volume: settings.muted ? 0 : settings.volume,
        musicVolume: settings.music,
        soundVolume: settings.sound,
    }
}

/** A slider's value as words, for screen readers and the label beside it. */
export function describe(name, value)
{
    if(name === 'sensitivity')
        return value < 0.75 ? 'gentle' : value > 1.35 ? 'quick' : 'normal'
    return value === 0 ? 'off' : `${Math.round(value * 100)}%`
}
