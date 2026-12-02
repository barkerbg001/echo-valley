// Toasts: the little cards that slide in at the corner of the screen to say something happened, as
// games do (a title, a line under it, an icon). Plain logic, so it is tested in Node.

export const TOASTS = {
    most: 3, // cards on screen at once; a fourth sends the oldest away early
    least: 3.2, // seconds a card stays, at the least
    perChar: 0.035, // and a little longer for each letter
    longest: 7,
}

/**
 * A message as a card: { title, detail }. A message given as one sentence is split where it
 * naturally breaks: "Favour for Grut: Find the cave" becomes a title and a line under it;
 * "You found Grut's cave! A cosy den" too. A short message is all title.
 */
export function splitMessage(message)
{
    if(message && typeof message === 'object')
        return { title: `${message.title ?? ''}`.trim(), detail: `${message.detail ?? ''}`.trim() }
    const text = `${message ?? ''}`.trim()
    const colon = text.indexOf(': ')
    const bang = text.search(/[!.] /)
    const cut = [colon, bang].filter((i) => i > 0 && i <= 48).sort((a, b) => a - b)[0]
    if(cut === undefined)
        return { title: text, detail: '' }
    const keep = text[cut] === '!' ? 1 : 0 // "Sky echo!" keeps its "!"; a colon or full stop goes
    const detail = text.slice(cut + 2).trim()
    return { title: text.slice(0, cut + keep).trim(), detail: detail ? detail[0].toUpperCase() + detail.slice(1) : '' }
}

/** How long a card stays on screen, in seconds. */
export function duration({ title, detail })
{
    return Math.min(TOASTS.longest, TOASTS.least + (title.length + detail.length) * TOASTS.perChar)
}
