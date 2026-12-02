// The debug panel (lil-gui) and frame stats (stats.js) are only downloaded when debug is on
// (#debug in the URL, toggled with B), so players never pay for them. Call Debug.load() before
// creating the Game when debugging.

export default class Debug
{
    static instance
    static modules = null

    static get wanted()
    {
        return location.hash === '#debug'
    }

    /** Download the debug tools. Needed before a Game is created with debug on. */
    static async load()
    {
        const [ui, stats] = await Promise.all([import('./UI.js'), import('./Stats.js')])
        Debug.modules = { UI: ui.default, Stats: stats.default }
    }

    static getInstance()
    {
        return Debug.instance
    }

    constructor()
    {
        if(Debug.instance)
            return Debug.instance

        Debug.instance = this

        this.active = false

        if(Debug.wanted)
        {
            this.activate()
        }
    }

    activate()
    {
        if(this.active || !Debug.modules)
            return

        this.active = true
        this.ui = new Debug.modules.UI()
        this.stats = new Debug.modules.Stats()
    }
}
