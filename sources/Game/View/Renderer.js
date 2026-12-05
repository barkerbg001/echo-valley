import * as THREE from 'three'

import Game from '@/Game.js'
import View from '@/View/View.js'
import Debug from '@/Debug/Debug.js'
import State from '@/State/State.js'

export default class Renderer
{
    constructor(_options = {})
    {
        this.game = Game.getInstance()
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.debug = Debug.getInstance()

        this.scene = this.view.scene
        this.domElement = this.game.domElement
        this.viewport = this.state.viewport
        this.time = this.state.time
        this.camera = this.view.camera

        this.setInstance()
    }

    setInstance()
    {
        this.clearColor = '#222222'

        // Renderer
        this.instance = new THREE.WebGLRenderer({
            alpha: false,
            antialias: true
        })
        
        this.instance.sortObjects = false
        this.instance.domElement.style.position = 'absolute'
        this.instance.domElement.style.top = 0
        this.instance.domElement.style.left = 0
        this.instance.domElement.style.width = '100%'
        this.instance.domElement.style.height = '100%'

        // this.instance.setClearColor(0x414141, 1)
        this.instance.setClearColor(this.clearColor, 1)
        this.instance.setSize(this.viewport.width, this.viewport.height)
        this.instance.setPixelRatio(this.viewport.clampedPixelRatio)

        // this.instance.physicallyCorrectLights = true
        // this.instance.gammaOutPut = true
        // this.instance.outputEncoding = THREE.sRGBEncoding
        // this.instance.shadowMap.type = THREE.PCFSoftShadowMap
        // this.instance.shadowMap.enabled = false
        // this.instance.toneMapping = THREE.ReinhardToneMapping
        // this.instance.toneMapping = THREE.ReinhardToneMapping
        // this.instance.toneMappingExposure = 1.3

        this.context = this.instance.getContext()

        // Add stats panel
        if(this.debug.stats)
        {
            this.debug.stats.setRenderPanel(this.context)
        }
    }

    /**
     * Compile every shader the valley will need now, behind the loading veil, rather than on first
     * sight (each new shader stalls a frame for a tenth of a second or more, so the first minute of
     * play used to stutter as the dojo, ducks, Bigfoot and the rest came into view). `templates` are
     * models not in the scene yet (pooled creatures cloned later): they are added for a moment, hidden.
     * Compiling again later is cheap: shaders already made are kept.
     */
    warmUp(templates = [])
    {
        const holder = new THREE.Group()
        holder.visible = false // compile() walks hidden things too; render() never draws them
        const loose = templates.filter((template) => template && !template.parent)
        for(const template of loose)
            holder.add(template)
        this.scene.add(holder)
        try
        {
            this.instance.compile(this.scene, this.camera.instance)
        }
        finally
        {
            this.scene.remove(holder)
            for(const template of loose)
                holder.remove(template)
        }
    }

    resize()
    {
        // Instance
        this.instance.setSize(this.viewport.width, this.viewport.height)
        this.instance.setPixelRatio(this.viewport.clampedPixelRatio)
    }

    update()
    {
        if(this.debug.stats)
            this.debug.stats.beforeRender()

        this.instance.render(this.scene, this.camera.instance)

        if(this.debug.stats)
            this.debug.stats.afterRender()
    }

    destroy()
    {
        this.instance.renderLists.dispose()
        this.instance.dispose()
        this.renderTarget.dispose()
    }
}