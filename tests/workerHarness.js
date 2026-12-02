// Runs a terrain worker module in Node: the worker assigns the global `onmessage` and calls `postMessage`.
import { pathToFileURL } from 'node:url'
import seedrandom from 'seedrandom'

let instance = 0

export async function loadWorker(file)
{
    globalThis.onmessage = null
    globalThis.postMessage = () => {}
    // a fresh module instance per load, so two copies of the worker never share state
    await import(`${pathToFileURL(file).href}?instance=${++instance}`)
    const handler = globalThis.onmessage
    return (data) =>
    {
        let posted = null
        globalThis.postMessage = (out) => { posted = out }
        handler({ data })
        return posted
    }
}

/** The request State/Terrains.js sends for a tile, for a game seed. */
export function terrainRequest(gameSeed, { x = 0, z = 0, size = 320, iterations = 6, id = 1 } = {})
{
    const seed = gameSeed + 'b'
    const random = new seedrandom(seed)
    const iterationsOffsets = []
    for(let i = 0; i < 6; i++)
        iterationsOffsets.push([(random() - 0.5) * 200000, (random() - 0.5) * 200000])
    return {
        id, x, z, seed, size, iterations, iterationsOffsets,
        subdivisions: 40,
        lacunarity: 2.05,
        persistence: 0.45,
        baseFrequency: 0.003,
        baseAmplitude: 180,
        power: 2,
        elevationOffset: 1,
    }
}
