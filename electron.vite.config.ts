import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: resolve('electron/main.ts') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: resolve('electron/preload.ts') } }
  },
  renderer: {
    root: resolve('src'),
    base: './',
    // assets/ is served at "/" in dev and copied next to index.html in builds
    // (e.g. assets/characters/sample.vrm -> characters/sample.vrm)
    publicDir: resolve('assets'),
    plugins: [react()],
    build: { rollupOptions: { input: resolve('src/index.html') } }
  }
})
