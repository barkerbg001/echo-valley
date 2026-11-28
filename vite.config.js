import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import glsl from 'vite-plugin-glsl';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname ?? '.');

export default defineConfig({
  // glsl only touches .glsl files, which only Echo Valley (src/valley) uses
  plugins: [react(), glsl()],
  resolve: {
    // Echo Valley's modules import each other as '@/…'
    alias: { '@': resolve(root, 'src/valley/Game') },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  worker: { format: 'es' },
  build: {
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        valley: resolve(root, 'valley.html'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    testTimeout: 60000,
  },
});
