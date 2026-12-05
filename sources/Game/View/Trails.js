import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { TRAIL } from '@/State/trailLogic.js'

/**
 * Draws the mountain trails (State/Trails.js): a map of where the trails run, a metre to a pixel
 * over a square round the player, that the terrain reads to colour the ground as worn earth and
 * the grass reads to grow none there. It is redrawn as the player walks far enough. A signpost
 * stands where each trail leaves camp, and a cairn on each peak it climbs to.
 */
export default class Trails
{
    static SIZE = 1024 // pixels, and metres: the square the map covers
    static MOVE = 300 // metres walked from the map's middle before it is redrawn

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.trails = this.state.trails.list
        this.pixels = new Uint8Array(Trails.SIZE * Trails.SIZE)
        this.texture = new THREE.DataTexture(this.pixels, Trails.SIZE, Trails.SIZE, THREE.RedFormat, THREE.UnsignedByteType)
        this.texture.magFilter = THREE.LinearFilter
        this.texture.minFilter = THREE.LinearFilter
        this.texture.needsUpdate = true
        // shared with the terrain and the grass: the map, and where it lies (min x, min z, size)
        this.uniforms = { uPathMap: { value: this.texture }, uPathArea: { value: new THREE.Vector3(0, 0, Trails.SIZE) } }
        this.centre = null
        this.markers = null
        this.hooked = false
    }

    /** Draw the trails into the map, round (cx, cz). */
    paint(cx, cz)
    {
        const size = Trails.SIZE
        const minX = cx - size / 2
        const minZ = cz - size / 2
        this.pixels.fill(0)
        const half = TRAIL.width / 2
        for(const trail of this.trails)
        {
            const p = trail.points
            for(let i = 1; i < p.length; i++)
            {
                const ax = p[i - 1].x
                const az = p[i - 1].z
                const length = Math.hypot(p[i].x - ax, p[i].z - az)
                for(let d = 0; d <= length; d += 0.5)
                {
                    const x = ax + (p[i].x - ax) * (d / length) - minX
                    const z = az + (p[i].z - az) * (d / length) - minZ
                    for(let px = Math.floor(x - half - 1); px <= Math.ceil(x + half + 1); px++)
                        for(let pz = Math.floor(z - half - 1); pz <= Math.ceil(z + half + 1); pz++)
                        {
                            if(px < 1 || pz < 1 || px >= size - 1 || pz >= size - 1)
                                continue
                            const off = Math.hypot(px + 0.5 - x, pz + 0.5 - z)
                            const value = Math.round(255 * Math.min(1, Math.max(0, (half + 0.6 - off) / 1.2)))
                            const k = pz * size + px
                            if(value > this.pixels[k])
                                this.pixels[k] = value
                        }
                }
            }
        }
        this.uniforms.uPathArea.value.set(minX, minZ, size)
        this.centre = { x: cx, z: cz }
        // Bigfoot's footprints tread the grass down too
        for(const print of this.state.bigfoot?.prints ?? [])
            this.stamp(print.x, print.z)
        this.texture.needsUpdate = true
    }

    /** Tread the grass flat in a little patch round (x, z) (a footprint), up to `strength` (0-1). */
    stamp(x, z, radius = 0.75, strength = 0.8)
    {
        if(!this.centre)
            return
        const size = Trails.SIZE
        const px = x - (this.centre.x - size / 2)
        const pz = z - (this.centre.z - size / 2)
        for(let i = Math.floor(px - radius - 1); i <= Math.ceil(px + radius + 1); i++)
            for(let j = Math.floor(pz - radius - 1); j <= Math.ceil(pz + radius + 1); j++)
            {
                if(i < 1 || j < 1 || i >= size - 1 || j >= size - 1)
                    continue
                const off = Math.hypot(i + 0.5 - px, j + 0.5 - pz)
                const value = Math.round(255 * strength * Math.min(1, Math.max(0, (radius + 0.5 - off) / 1)))
                const k = j * size + i
                if(value > this.pixels[k])
                    this.pixels[k] = value
            }
        this.texture.needsUpdate = true
    }

    /** A signpost where each trail leaves camp, and a cairn at its top (the build pieces' models). */
    placeMarkers()
    {
        const builds = this.view.builds
        if(!builds || this.markers)
            return
        this.markers = new THREE.Group()
        const ground = (x, z) => this.state.chunks.getElevationForPosition(x, z)
        for(const trail of this.trails)
        {
            const first = trail.points[0]
            const next = trail.points[Math.min(3, trail.points.length - 1)]
            const sign = builds.make('signpost')
            sign.position.set(first.x + 2, 0, first.z)
            sign.rotation.y = Math.atan2(next.x - first.x, next.z - first.z) - Math.PI / 2
            sign.userData.ground = ground
            this.markers.add(sign)
            const cairn = builds.make('cairn')
            cairn.position.set(trail.to.x, 0, trail.to.z)
            cairn.scale.setScalar(1.6)
            this.markers.add(cairn)
        }
        this.view.scene.add(this.markers)
    }

    update()
    {
        // hand the map to the terrain and the grass once both are made
        if(!this.hooked && this.view.terrains?.material && this.view.grass?.material)
        {
            Object.assign(this.view.terrains.material.uniforms, this.uniforms)
            Object.assign(this.view.grass.material.uniforms, this.uniforms)
            this.hooked = true
        }
        const [x, , z] = this.state.player.position.current
        if(!this.centre || Math.hypot(x - this.centre.x, z - this.centre.z) > Trails.MOVE)
            this.paint(Math.round(x / 64) * 64, Math.round(z / 64) * 64)
        if(!this.markers)
            this.placeMarkers()
        // keep the markers on the ground as it loads
        for(const marker of this.markers?.children ?? [])
        {
            const h = this.state.chunks.getElevationForPosition(marker.position.x, marker.position.z)
            if(typeof h === 'number')
                marker.position.y = h
        }
    }
}
