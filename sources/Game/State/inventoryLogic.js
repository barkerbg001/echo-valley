// The hotbar: five slots along the bottom of the screen, each holding a stack of one kind of found
// thing (up to nine). The selected slot is what the player holds in their hands:
// Q sets one down, R throws it (a mushroom). Walking over a found thing tucks it into the hotbar.
// Plain JS with no Game imports, so it runs in Node tests.

export const SLOTS = 5
export const STACK = 9

/** An empty hotbar: { slots: [null × SLOTS], selected: 0 }. A slot is { kind, ids: [...] }. */
export function emptyInventory()
{
    return { slots: Array.from({ length: SLOTS }, () => null), selected: 0 }
}

/** Is there room for a thing of this kind? */
export function hasRoom(inventory, kind)
{
    return inventory.slots.some((slot) => !slot || (slot.kind === kind && slot.ids.length < STACK))
}

/**
 * Tuck a thing ({ id, kind }) into the hotbar: onto a stack of its kind with room (the selected
 * one first), else into the first empty slot (the selected one first). Returns the slot index, or
 * -1 when there is no room. Doesn't change which slot is selected.
 */
export function addThing(inventory, thing)
{
    const order = [inventory.selected, ...inventory.slots.keys()].filter((i, at, all) => all.indexOf(i) === at)
    let index = order.find((i) => inventory.slots[i]?.kind === thing.kind && inventory.slots[i].ids.length < STACK)
    if(index === undefined)
        index = order.find((i) => !inventory.slots[i])
    if(index === undefined)
        return -1
    inventory.slots[index] ??= { kind: thing.kind, ids: [] }
    inventory.slots[index].ids.push(thing.id)
    return index
}

/** What the player holds: the top of the selected stack, { id, kind }, or null. */
export function held(inventory)
{
    const slot = inventory.slots[inventory.selected]
    return slot && slot.ids.length ? { id: slot.ids.at(-1), kind: slot.kind } : null
}

/** Take the held thing out of the hotbar (to set down or throw). Returns it, or null. */
export function takeHeld(inventory)
{
    const slot = inventory.slots[inventory.selected]
    if(!slot || !slot.ids.length)
        return null
    const thing = { id: slot.ids.pop(), kind: slot.kind }
    if(!slot.ids.length)
        inventory.slots[inventory.selected] = null
    return thing
}

/** Select slot `index` (0-based), or move `step` slots along, wrapping round. */
export function select(inventory, index)
{
    inventory.selected = ((index % SLOTS) + SLOTS) % SLOTS
    return inventory.selected
}

export const cycle = (inventory, step) => select(inventory, inventory.selected + Math.sign(step))

/** How many things are in the hotbar altogether. */
export const total = (inventory) => inventory.slots.reduce((sum, slot) => sum + (slot?.ids.length ?? 0), 0)

/**
 * A hotbar read back from a save, anything odd dropped: `isKind(kind)` says which kinds exist.
 * `old` is an older save's single carried thing ({ id, kind }), which goes in the first slot.
 */
export function readInventory(saved, isKind, old = null)
{
    const inventory = emptyInventory()
    if(saved && typeof saved === 'object' && Array.isArray(saved.slots))
    {
        const seen = new Set()
        for(const [i, slot] of saved.slots.slice(0, SLOTS).entries())
        {
            if(!slot || !isKind(slot.kind) || !Array.isArray(slot.ids))
                continue
            const ids = slot.ids.filter((id) => typeof id === 'string' && !seen.has(id)).slice(0, STACK)
            ids.forEach((id) => seen.add(id))
            if(ids.length)
                inventory.slots[i] = { kind: slot.kind, ids }
        }
        if(Number.isInteger(saved.selected))
            select(inventory, saved.selected)
    }
    if(old && typeof old.id === 'string' && isKind(old.kind) && !inventory.slots.some((slot) => slot?.ids.includes(old.id)))
        addThing(inventory, old)
    return inventory
}
