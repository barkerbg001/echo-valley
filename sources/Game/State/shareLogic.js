/*
 * Sharing a valley: a seed makes the same valley for everyone, so a link with the seed in it is
 * the valley. A shared link can also say how far the sharer got (friends brought home), which the
 * person opening it sees as a friendly challenge.
 *
 * Plain logic with no Game imports, so it is tested in Node.
 */

const clean = (seed) => (typeof seed === 'string' ? seed.trim().slice(0, 40) : '')

/**
 * The link to share for `seed` from the page at `href`: the same page with only the seed (and how
 * many friends are home, when any are) in the address, so debug flags and the like stay behind.
 */
export function shareLink(href, seed, home = 0)
{
    const url = new URL(href)
    url.search = ''
    url.hash = ''
    url.searchParams.set('seed', clean(seed))
    if(Number.isInteger(home) && home > 0)
        url.searchParams.set('home', `${home}`)
    return url.href
}

/** What goes with the link when shared: the valley's name and, once begun, how it is going. */
export function shareText(seed, home, total, festivalDone = false)
{
    const name = `“${clean(seed)}”`
    if(festivalDone)
        return `I brought all ${total} friends home in the valley ${name} and held the night festival. Same valley, same friends: come and explore it.`
    if(home > 0)
        return `I have brought ${home} of ${total} friends home to camp in the valley ${name}. Same valley, same friends: can you beat me?`
    return `Come and explore the valley ${name} with me: everyone who opens this link gets the same valley.`
}

/**
 * How far the sharer got, read from a shared link's address (`search`), or null when the link
 * says nothing or says something that cannot be true.
 */
export function readShared(search, total)
{
    const raw = new URLSearchParams(search).get('home')
    if(raw === null || !/^\d{1,3}$/.test(raw))
        return null
    const home = Number(raw)
    return home >= 1 && home <= total ? { home } : null
}

/** What someone opening a shared link is told about it. */
export function sharedWelcome(seed, shared, total)
{
    const name = `“${clean(seed)}”`
    return shared.home === total
        ? `Someone shared the valley ${name}: they brought all ${total} friends home. Your turn!`
        : `Someone shared the valley ${name}: they have ${shared.home} of ${total} friends home. Can you beat them?`
}
