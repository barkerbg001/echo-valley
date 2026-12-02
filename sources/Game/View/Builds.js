import * as THREE from 'three'

import View from '@/View/View.js'
import State from '@/State/State.js'
import { glowSprite } from './glow.js'

/**
 * Draws the camp pieces the player has built (State/Builds.js), each a few simple low-poly parts in
 * the same style as the found things, and while placing, a see-through one where it will go: pale
 * green when it fits, red when it can't go there. Mushroom lamps glow after dark; chimes sway.
 */
export default class Builds
{
    constructor()
    {
        this.view = View.getInstance()
        this.state = State.getInstance()
        this.builds = this.state.builds
        this.group = new THREE.Group()
        this.view.scene.add(this.group)
        this.lit = []
        this.materials = {}
        this.drawn = new Map() // id -> group
        this.ghost = null
        this.ghostPiece = null
        this.ghostMaterial = new THREE.MeshBasicMaterial({ color: '#c8ffcf', transparent: true, opacity: 0.5, depthWrite: false })
    }

    material(colour)
    {
        if(!this.materials[colour])
        {
            const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: true })
            this.lit.push({ material, colour: new THREE.Color(colour) })
            this.materials[colour] = material
        }
        return this.materials[colour]
    }

    /** A piece as [geometry, colour] parts, standing on y = 0, facing +z. */
    parts(piece)
    {
        const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)
        const post = (r, h, x, z, y = 0) => new THREE.CylinderGeometry(r, r * 1.1, h, 6).translate(x, y + h / 2, z)
        const wood = '#8a5a36'
        const pale = '#b07a45'
        const grey = '#a19f96'
        switch(piece)
        {
            case 'bench': return [
                [box(1.6, 0.12, 0.46, 0, 0.42, 0), pale],
                [box(1.6, 0.36, 0.1, 0, 0.62, -0.2), pale],
                [box(0.12, 0.42, 0.42, -0.66, 0, 0), wood],
                [box(0.12, 0.42, 0.42, 0.66, 0, 0), wood],
            ]
            case 'fence': return [
                [post(0.07, 1, -0.72, 0), wood],
                [post(0.07, 1, 0.72, 0), wood],
                [box(1.6, 0.09, 0.07, 0, 0.42, 0), pale],
                [box(1.6, 0.09, 0.07, 0, 0.76, 0), pale],
            ]
            case 'stones': return [[-0.6, -0.2], [0, 0.15], [0.62, -0.1]].map(([x, z], i) =>
                [new THREE.DodecahedronGeometry(0.3 + i * 0.03, 0).scale(1, 0.32, 1).translate(x, 0.05, z), i === 1 ? '#b3b0a6' : grey])
            case 'planter': return [
                [new THREE.CylinderGeometry(0.52, 0.42, 0.45, 8).translate(0, 0.225, 0), grey],
                [new THREE.CylinderGeometry(0.45, 0.45, 0.04, 8).translate(0, 0.44, 0), '#5a3d2a'],
                ...[[0, 0, '#ff8fb1'], [0.22, 0.12, '#ffd84d'], [-0.2, 0.14, '#c9a0ff'], [0.12, -0.22, '#ff8fb1'], [-0.16, -0.18, '#ffd84d']].flatMap(([x, z, c]) => [
                    [post(0.02, 0.25, x, z, 0.44), '#4f8a3a'],
                    [new THREE.IcosahedronGeometry(0.09, 0).translate(x, 0.74, z), c],
                ]),
            ]
            case 'lamp': return [
                [post(0.06, 1, 0, 0), wood],
                [new THREE.CylinderGeometry(0.1, 0.13, 0.22, 6).translate(0, 1.08, 0), '#f3ead8'],
                [new THREE.SphereGeometry(0.34, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.17, 0), '#d9534f'],
            ]
            case 'chime': return [
                [post(0.05, 1.55, 0, 0), wood],
                [box(0.8, 0.07, 0.07, 0, 1.5, 0), pale],
            ]
            case 'stool': return [
                [new THREE.CylinderGeometry(0.24, 0.27, 0.36, 8).translate(0, 0.18, 0), wood],
                [new THREE.CylinderGeometry(0.22, 0.22, 0.03, 8).translate(0, 0.375, 0), '#d2a26a'],
            ]
            case 'table': return [
                [box(1.4, 0.1, 0.85, 0, 0.7, 0), pale],
                ...[[-0.6, -0.32], [0.6, -0.32], [-0.6, 0.32], [0.6, 0.32]].map(([x, z]) => [box(0.09, 0.7, 0.09, x, 0, z), wood]),
            ]
            case 'cairn': return [
                [new THREE.DodecahedronGeometry(0.4, 0).scale(1, 0.5, 1).translate(0, 0.18, 0), grey],
                [new THREE.DodecahedronGeometry(0.3, 0).scale(1, 0.55, 1).translate(0.04, 0.5, -0.02), '#b3b0a6'],
                [new THREE.DodecahedronGeometry(0.2, 0).scale(1, 0.6, 1).translate(-0.03, 0.75, 0.02), grey],
            ]
            case 'arch': return [
                [post(0.07, 1.9, -0.75, 0), wood],
                [post(0.07, 1.9, 0.75, 0), wood],
                [box(1.7, 0.12, 0.14, 0, 1.88, 0), pale],
                ...[[-0.75, 0.6], [-0.75, 1.2], [-0.6, 1.95], [-0.25, 2.02], [0.15, 1.98], [0.5, 2.02], [0.75, 1.5], [0.75, 0.9]].map(([x, y], i) =>
                    [new THREE.IcosahedronGeometry(0.11, 0).translate(x, y, 0.06 * (i % 2 ? 1 : -1)), ['#ff8fb1', '#ffd84d', '#c9a0ff', '#ffffff'][i % 4]]),
            ]
            case 'birdbath': return [
                [new THREE.CylinderGeometry(0.1, 0.18, 0.58, 6).translate(0, 0.29, 0), grey],
                [new THREE.CylinderGeometry(0.42, 0.3, 0.16, 8).translate(0, 0.66, 0), '#b3b0a6'],
                [new THREE.CylinderGeometry(0.36, 0.36, 0.02, 8).translate(0, 0.74, 0), '#8fd0e8'],
                [new THREE.ConeGeometry(0.06, 0.12, 5).rotateZ(Math.PI / 2).translate(0.36, 0.78, 0), '#f4c9b8'],
            ]
            case 'well': return [
                [new THREE.CylinderGeometry(0.62, 0.66, 0.7, 10).translate(0, 0.35, 0), grey],
                [new THREE.CylinderGeometry(0.5, 0.5, 0.02, 10).translate(0, 0.705, 0), '#2d4a5a'],
                [post(0.05, 1.5, -0.55, 0, 0.2), wood],
                [post(0.05, 1.5, 0.55, 0, 0.2), wood],
                [box(1.2, 0.06, 0.06, 0, 1.45, 0), pale],
                [new THREE.ConeGeometry(0.95, 0.5, 4).rotateY(Math.PI / 4).translate(0, 1.95, 0), '#9a4a3a'],
                [new THREE.CylinderGeometry(0.1, 0.08, 0.16, 6).translate(0.15, 1.05, 0), wood],
            ]
            case 'signpost': return [
                [new THREE.DodecahedronGeometry(0.22, 0).scale(1, 0.5, 1).translate(0, 0.08, 0), grey],
                [post(0.05, 1.55, 0, 0), wood],
                [box(0.7, 0.2, 0.05, 0.22, 1.25, 0), pale],
                [new THREE.ConeGeometry(0.1, 0.16, 3).rotateZ(-Math.PI / 2).translate(0.64, 1.35, 0), pale],
                [box(0.6, 0.18, 0.05, -0.18, 0.98, 0.03), pale],
            ]
            case 'scarecrow': return [
                [post(0.05, 1.5, 0, 0), wood],
                [box(1.1, 0.07, 0.07, 0, 1.15, 0), wood],
                [box(0.42, 0.55, 0.22, 0, 0.85, 0), '#6f8f5a'],
                [new THREE.SphereGeometry(0.17, 6, 5).translate(0, 1.6, 0), '#e8d39a'],
                [new THREE.SphereGeometry(0.28, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.7, 0), '#d9534f'],
                [box(0.12, 0.2, 0.12, -0.55, 1.08, 0), '#e8d39a'],
                [box(0.12, 0.2, 0.12, 0.55, 1.08, 0), '#e8d39a'],
            ]
            case 'rug': return [
                [box(1.6, 0.03, 1.1, 0, 0.01, 0), '#e8b0b8'],
                ...[-0.6, -0.2, 0.2, 0.6].map((x) => [box(0.2, 0.035, 1.1, x, 0.01, 0), '#fff2f0']),
                [new THREE.CylinderGeometry(0.16, 0.13, 0.14, 6).translate(0.45, 0.04, 0.3), '#b07a45'],
            ]
            case 'toadstools': return [-0.45, 0.45].flatMap((x, i) => [
                [new THREE.CylinderGeometry(0.13, 0.16, 0.45, 6).translate(x, 0.225, 0), '#f3ead8'],
                [new THREE.CylinderGeometry(0.34 + i * 0.03, 0.36 + i * 0.03, 0.1, 8).translate(x, 0.5, 0), i ? '#d9534f' : '#c9763a'],
                [new THREE.IcosahedronGeometry(0.05, 0).translate(x + 0.12, 0.56, 0.1), '#ffffff'],
                [new THREE.IcosahedronGeometry(0.04, 0).translate(x - 0.1, 0.56, -0.08), '#ffffff'],
            ])
            case 'rockpool': return [
                [new THREE.CylinderGeometry(0.55, 0.55, 0.03, 10).translate(0, 0.08, 0), '#7fc6dc'],
                ...Array.from({ length: 8 }, (_, i) =>
                {
                    const a = (i / 8) * Math.PI * 2
                    return [new THREE.DodecahedronGeometry(0.2, 0).scale(1, 0.6, 1).translate(Math.sin(a) * 0.66, 0.1, Math.cos(a) * 0.66), i % 2 ? grey : '#b3b0a6']
                }),
                [new THREE.ConeGeometry(0.06, 0.12, 5).rotateZ(Math.PI / 2).translate(0.2, 0.12, 0.1), '#f4c9b8'],
                [new THREE.ConeGeometry(0.05, 0.1, 5).rotateZ(Math.PI / 2).translate(-0.15, 0.12, -0.15), '#f8e0d0'],
            ]
            case 'woodpile': return [
                ...[[-0.3, 0.12], [0, 0.12], [0.3, 0.12], [-0.15, 0.36], [0.15, 0.36], [0, 0.6]].map(([x, y]) =>
                    [new THREE.CylinderGeometry(0.13, 0.13, 1.1, 7).rotateX(Math.PI / 2).translate(x, y, 0), wood]),
                ...[[-0.3, 0.12], [0, 0.12], [0.3, 0.12], [-0.15, 0.36], [0.15, 0.36], [0, 0.6]].map(([x, y]) =>
                    [new THREE.CylinderGeometry(0.115, 0.115, 0.02, 7).rotateX(Math.PI / 2).translate(x, y, 0.55), '#d2a26a']),
            ]
        }
        return [[box(0.5, 0.5, 0.5, 0, 0, 0), '#ff00ff']]
    }

    make(piece, ghost = false)
    {
        const group = new THREE.Group()
        for(const [geometry, colour] of this.parts(piece))
            group.add(new THREE.Mesh(geometry, ghost ? this.ghostMaterial : this.material(colour)))
        if(piece === 'chime')
        {
            // shells on strings, swaying
            const shells = new THREE.Group()
            shells.position.y = 1.5
            for(const x of [-0.3, 0, 0.3])
            {
                const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.35, 3).translate(0, -0.175, 0), ghost ? this.ghostMaterial : this.material('#e8dcc4'))
                const shell = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 5).translate(0, -0.42, 0), ghost ? this.ghostMaterial : this.material('#f4c9b8'))
                const hang = new THREE.Group()
                hang.position.x = x
                hang.add(string, shell)
                shells.add(hang)
            }
            group.add(shells)
            group.userData.shells = shells
        }
        if(piece === 'lamp' && !ghost)
        {
            const glow = glowSprite('#ffd27a', 2.4)
            glow.position.y = 1.15
            glow.material.opacity = 0
            group.add(glow)
            group.userData.glow = glow
        }
        return group
    }

    ground(x, z)
    {
        const h = this.state.chunks.getElevationForPosition(x, z)
        return typeof h === 'number' ? h : 0
    }

    update()
    {
        const t = this.state.time.elapsed
        const sun = this.state.sun.position.y
        const daylight = 0.3 + 0.7 * Math.min(1, Math.max(0, sun * 2 + 0.4))
        for(const part of this.lit)
            part.material.color.copy(part.colour).multiplyScalar(daylight)
        const dark = Math.min(1, Math.max(0, (0.15 - sun) * 4))

        // the pieces built
        const ids = new Set(this.builds.built.map((p) => p.id))
        for(const [id, group] of this.drawn)
            if(!ids.has(id))
            {
                this.group.remove(group)
                this.drawn.delete(id)
            }
        for(const piece of this.builds.built)
        {
            let group = this.drawn.get(piece.id)
            if(!group)
            {
                group = this.make(piece.piece)
                group.rotation.y = piece.turn
                this.group.add(group)
                this.drawn.set(piece.id, group)
            }
            group.position.set(piece.x, this.ground(piece.x, piece.z), piece.z)
            if(group.userData.glow)
                group.userData.glow.material.opacity = dark * (0.7 + Math.sin(t * 1.7 + piece.x) * 0.08)
            if(group.userData.shells)
                group.userData.shells.children.forEach((hang, i) => { hang.rotation.z = Math.sin(t * 1.6 + i * 1.3 + piece.z) * 0.18 })
        }

        // the one being placed
        const preview = this.builds.preview
        if(!preview)
        {
            if(this.ghost)
                this.ghost.visible = false
            return
        }
        if(this.ghostPiece !== this.builds.mode.piece)
        {
            if(this.ghost)
                this.group.remove(this.ghost)
            this.ghost = this.make(this.builds.mode.piece, true)
            this.group.add(this.ghost)
            this.ghostPiece = this.builds.mode.piece
        }
        this.ghost.visible = true
        this.ghost.position.set(preview.x, this.ground(preview.x, preview.z), preview.z)
        this.ghost.rotation.y = preview.turn
        this.ghostMaterial.color.set(preview.problem ? '#ff9a8a' : '#c8ffcf')
        this.ghostMaterial.opacity = 0.42 + Math.sin(t * 4) * 0.08
    }
}
