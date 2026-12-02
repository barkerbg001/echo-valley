import Game from '@/Game.js'
import State from '@/State/State.js'
import Debug from '@/Debug/Debug.js'

export default class Chunk
{
    constructor(chunkState)
    {
        this.game = Game.getInstance()
        this.state = State.getInstance()
        this.scene = this.game.scene

        this.chunkState = chunkState

        // the chunk outline helper is a debugging aid: only downloaded and built in debug mode
        if(Debug.getInstance().active)
            import('./ChunkHelper.js').then(({ default: ChunkHelper }) => { this.helper = new ChunkHelper(this.chunkState) })
    }

    update()
    {

    }

    destroy()
    {
    }
}
