import glsl from 'vite-plugin-glsl'
import { defineConfig } from 'vite'
import path from 'path'

const dirname = path.resolve()

export default defineConfig({
    // relative asset paths: the built game works from any folder it is served from
    base: './',
    resolve:
    {
        alias:
        {
            '@': path.resolve(dirname, './sources/Game')
        }
    },
    plugins:
    [
        glsl({ watch: true })
    ],
    server:
    {
        host: true,
        port: 5173
    },
    preview:
    {
        port: 4173
    },
    worker:
    {
        format: 'es'
    },
    test:
    {
        environment: 'node',
        include: [ 'tests/**/*.test.js' ],
        testTimeout: 60000
    }
})
