// The friends tracker: where each of the valley's friends is in their story, and roughly where to
// find them, in words. Players of games like this most often lose track of who is left and where
// to go next, so the Journal keeps a list. Plain JS with no Game imports, so it runs in Node tests.

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']

/** The way from one place to another as a compass word (north is towards -z, east towards +x). */
export function compassWord(dx, dz)
{
    const angle = Math.atan2(dx, -dz) // 0 north, clockwise
    const index = Math.round(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8
    return POINTS[index]
}

/** A distance said gently: close by, or about so many metres (rounded to tens), or about a kilometre. */
export function roughDistance(metres)
{
    if(metres < 25)
        return 'close by'
    if(metres < 950)
        return `about ${Math.round(metres / 10) * 10} m`
    return `about ${(metres / 1000).toFixed(1)} km`
}

/**
 * Each friend's line in the tracker, in a helpful order (favours under way first, then those still
 * waiting to be met, nearest first, then those at home): { letter, status, words, distance }.
 * `homes` maps letters to { homeX, homeZ }; `player` is { x, z }.
 */
export function friendLines({ letters, atCamp, active, plans, homes, player, progressWords })
{
    const lines = letters.map((letter) =>
    {
        const home = homes[letter]
        const distance = Math.hypot(home.homeX - player.x, home.homeZ - player.z)
        const where = `${roughDistance(distance)}${distance >= 25 ? ` ${compassWord(home.homeX - player.x, home.homeZ - player.z)}` : ''}`
        if(atCamp.includes(letter))
            return { letter, status: 'home', words: 'Home at camp', distance }
        if(active[letter])
            return { letter, status: 'helping', words: `${plans[letter].title}: ${progressWords(letter)}`, distance }
        return { letter, status: 'waiting', words: `Has a favour to ask · lives ${where}`, distance }
    })
    const order = { helping: 0, waiting: 1, home: 2 }
    return lines.sort((a, b) => order[a.status] - order[b.status] || a.distance - b.distance)
}

/** The nudge for a player who has not found anyone yet: the nearest friend still waiting. */
export function firstNudge(lines, nameOf)
{
    const next = lines.find((line) => line.status === 'waiting')
    if(!next)
        return null
    return { title: `${nameOf(next.letter)} has a favour to ask`, detail: `Look for the gold ! ${next.words.replace('Has a favour to ask · lives ', '')}` }
}
