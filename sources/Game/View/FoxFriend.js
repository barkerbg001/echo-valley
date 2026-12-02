import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'

/**
 * Hearts for the fox friend: when you pet it, a few little hearts float up from it and fade.
 * (The fox itself is drawn with the other foxes; see Wildlife.js.)
 */
export default class FoxFriend
{
    static HEARTS = 5
    static LIFE = 1.8 // seconds

    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.friend = this.state.foxFriend
        this.hearts = []
        const texture = new THREE.CanvasTexture(this.heartImage())
        for(let i = 0; i < FoxFriend.HEARTS; i++)
        {
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: i % 2 ? '#ff8fb1' : '#ff6f91', transparent: true, depthWrite: false, opacity: 0 }))
            sprite.scale.setScalar(0.32)
            sprite.visible = false
            this.view.scene.add(sprite)
            this.hearts.push({ sprite, born: -Infinity, from: new THREE.Vector3(), drift: 0 })
        }
        this.friend.events.on('pet', () => this.burst())
    }

    /** A small heart, drawn once. */
    heartImage()
    {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 64
        const c = canvas.getContext('2d')
        c.fillStyle = '#ffffff'
        c.beginPath()
        c.moveTo(32, 56)
        c.bezierCurveTo(4, 36, 4, 10, 20, 10)
        c.bezierCurveTo(28, 10, 32, 16, 32, 20)
        c.bezierCurveTo(32, 16, 36, 10, 44, 10)
        c.bezierCurveTo(60, 10, 60, 36, 32, 56)
        c.fill()
        return canvas
    }

    burst()
    {
        const fox = this.friend.fox
        if(!fox)
            return
        const ground = this.state.chunks.getElevationForPosition(fox.x, fox.z)
        const y = (typeof ground === 'number' ? Math.max(ground, 0) : this.state.player.position.current[1]) + 0.8
        const now = this.state.time.elapsed
        for(const [i, heart] of this.hearts.entries())
        {
            heart.born = now + i * 0.22
            heart.from.set(fox.x + (Math.random() - 0.5) * 0.4, y, fox.z + (Math.random() - 0.5) * 0.4)
            heart.drift = (Math.random() - 0.5) * 0.8
        }
    }

    update()
    {
        const now = this.state.time.elapsed
        for(const heart of this.hearts)
        {
            const age = now - heart.born
            const alive = age >= 0 && age < FoxFriend.LIFE
            heart.sprite.visible = alive
            if(!alive)
                continue
            const t = age / FoxFriend.LIFE
            heart.sprite.position.set(heart.from.x + Math.sin(age * 3 + heart.drift * 5) * 0.12 + heart.drift * t, heart.from.y + t * 1.4, heart.from.z)
            heart.sprite.material.opacity = Math.min(1, age * 6) * (1 - t)
            heart.sprite.scale.setScalar(0.32 + Math.min(1, age * 5) * 0.18)
        }
    }
}
