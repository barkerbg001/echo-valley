// First steps, one at a time: a single small hint for the next control not yet tried (walk, then
// look, then jump, then zoom), the way most games teach their controls, rather than a list of them
// all at once. The full list lives in the menu (Controls), and Options can turn these hints off.
// Plain JS, so it runs in Node tests.

export const HINT_ORDER = Object.freeze(['walk', 'look', 'jump', 'zoom'])
export const HINT_GAP = 900 // ms between one hint ticking off and the next appearing
export const ZOOM_PATIENCE = 8000 // ms: zooming is a nicety, so its hint goes on its own

/** The next hint to show, given the controls already tried (a set of names), or null when all are. */
export function nextHint(done)
{
    return HINT_ORDER.find((name) => !done.has(name)) ?? null
}
