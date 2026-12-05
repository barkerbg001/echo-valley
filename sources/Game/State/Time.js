export default class Time
{
    /**
     * Constructor
     */
    constructor()
    {
        this.start = Date.now() / 1000
        this.current = this.start
        this.elapsed = 0
        this.delta = 16 / 1000
        this.paused = false // the pause menu: the valley holds still
        this.scale = 1 // how fast the valley runs (the Dev room: 0 holds it still, 4 is four times as fast)
    }

    /**
     * Tick
     */
    update()
    {
        const current = Date.now() / 1000
        const passed = this.paused ? 0 : (current - this.current) * this.scale
        this.current = current
        this.elapsed += passed
        // a long frame (a tab in the background) steps on at most 60 ms, however fast the valley runs
        this.delta = Math.min(passed, (60 / 1000) * Math.max(1, this.scale))
    }
}