// Save files: everything the game keeps in this browser (every valley's progress, the journal,
// settings), packed into one small file to keep or move to another browser, and read back with
// care. Plain JS, so it runs in Node tests.

export const PREFIX = 'echo-valley:'
export const FORMAT = 'echo-valley-saves'
export const VERSION = 1
const MOST = 2000 // keys: far more than any real player has
const LONGEST = 200000 // characters in one value

/** The save file for these stored entries ([key, value] pairs): only the game's own keys. */
export function packSaves(entries, now = new Date())
{
    const saves = {}
    for(const [key, value] of entries)
        if(typeof key === 'string' && key.startsWith(PREFIX) && typeof value === 'string')
            saves[key] = value
    return JSON.stringify({ format: FORMAT, version: VERSION, saved: now.toISOString(), saves }, null, 1)
}

/**
 * The entries in a save file, or { error } in words a player can act on. Only the game's own keys
 * with text values are taken; anything else in the file is ignored.
 */
export function unpackSaves(text)
{
    let data = null
    try { data = JSON.parse(text) }
    catch { return { error: 'That file is not an Echo Valley save file.' } }
    if(!data || data.format !== FORMAT || typeof data.saves !== 'object' || data.saves === null)
        return { error: 'That file is not an Echo Valley save file.' }
    if(!(data.version <= VERSION))
        return { error: 'That save file is from a newer version of Echo Valley.' }
    const entries = Object.entries(data.saves)
        .filter(([key, value]) => key.startsWith(PREFIX) && typeof value === 'string' && value.length <= LONGEST)
        .slice(0, MOST)
    if(!entries.length)
        return { error: 'That save file has no valleys in it.' }
    return { entries, saved: typeof data.saved === 'string' ? data.saved : null }
}

/** How many valleys a set of entries holds progress for (by their saved places and favours). */
export function valleysIn(entries)
{
    const seeds = new Set()
    for(const [key] of entries)
    {
        const match = /^echo-valley:(?:favours|echoes|place):(.+)$/.exec(key)
        if(match)
            seeds.add(match[1])
    }
    return seeds.size
}
