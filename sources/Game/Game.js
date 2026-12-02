import Debug from '@/Debug/Debug.js'
import State from '@/State/State.js'
import View from '@/View/View.js'

export default class Game
{
    static instance

    static getInstance()
    {
        return Game.instance
    }

    constructor(_options = {})
    {
        if(Game.instance)
            return Game.instance

        Game.instance = this

        this.seed = _options.seed ?? 'p'
        this.character = _options.character ?? 'a'
        // the page element the game lives in: pointer lock (mouse look) and fullscreen use it
        this.domElement = _options.domElement ?? document.querySelector('.game') ?? document.body
        this.debug = new Debug()
        this.state = new State()
        this.view = new View()
        
        window.addEventListener('resize', () =>
        {
            this.resize()
        })

        this.update()
    }

    /** Switch the player to another character (a letter a–r): their look, stats and quirks. */
    setCharacter(letter)
    {
        this.character = letter
        this.state.player.setCharacter(letter)
        this.view.player.setCharacter(letter)
    }

    update()
    {
        this.state.update()
        this.view.update()

        window.requestAnimationFrame(() =>
        {
            this.update()
        })
    }

    resize()
    {
        this.state.resize()
        this.view.resize()
    }

    destroy()
    {
        
    }
}