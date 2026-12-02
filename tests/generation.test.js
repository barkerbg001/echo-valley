// Phase 1: the valley is generated exactly as the original Echo Valley generated it.
import { describe, it, expect, beforeAll } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { loadWorker, terrainRequest } from './workerHarness.js'

// The last commit of the original Echo Valley, before Uniseed was merged in
const ORIGINAL = '4f2a033'
const root = path.resolve(__dirname, '..')
const current = path.join(root, 'sources/Game/Workers/Terrain.js')
// kept inside the project so the original worker resolves gl-matrix from node_modules
const originalDir = path.join(root, 'tests/.original')

const digest = (out) =>
{
    const h = createHash('sha256')
    for(const key of ['positions', 'normals', 'indices', 'texture', 'uv'])
        h.update(Buffer.from(out[key].buffer, out[key].byteOffset, out[key].byteLength))
    return h.digest('hex')
}

const TILES = [
    { x: 0, z: 0, size: 320, iterations: 6 },
    { x: 1280, z: -640, size: 1280, iterations: 3 },
    { x: -40, z: 80, size: 40, iterations: 6 },
]

describe('terrain generation', () =>
{
    let runCurrent
    let runOriginal

    beforeAll(async () =>
    {
        fs.mkdirSync(originalDir, { recursive: true })
        for(const file of ['Terrain.js', 'SimplexNoise.js'])
        {
            const source = execFileSync('git', ['show', `${ORIGINAL}:sources/Game/Workers/${file}`], { cwd: root })
            fs.writeFileSync(path.join(originalDir, file), source)
        }
        runCurrent = await loadWorker(current)
        runOriginal = await loadWorker(path.join(originalDir, 'Terrain.js'))
    })

    for(const seed of ['p', 'hello'])
        for(const tile of TILES)
            it(`seed "${seed}", tile ${tile.x},${tile.z} (${tile.size} m) matches the original`, () =>
            {
                const request = terrainRequest(seed, tile)
                const now = runCurrent(request)
                const then = runOriginal(request)
                expect(now.positions.length).toBe(then.positions.length)
                expect(digest(now)).toBe(digest(then))
            })

    it('is deterministic: the same request gives the same terrain', () =>
    {
        const request = terrainRequest('p')
        expect(digest(runCurrent(request))).toBe(digest(runCurrent(request)))
    })

    it('different seeds give different valleys', () =>
    {
        expect(digest(runCurrent(terrainRequest('p')))).not.toBe(digest(runCurrent(terrainRequest('hello'))))
    })

    it('the default seed is still "p"', () =>
    {
        const game = fs.readFileSync(path.join(root, 'sources/Game/Game.js'), 'utf8')
        const entry = fs.readFileSync(path.join(root, 'sources/index.js'), 'utf8')
        expect(game).toMatch(/_options\.seed \?\? 'p'/)
        expect(entry).toMatch(/DEFAULT_SEED = 'p'/)
    })
})
