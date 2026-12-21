import { defineConfig } from 'vite-plus'

export default defineConfig({
  build: {
    target: 'es2022',
    lib: { entry: 'index.ts', formats: ['es'], fileName: () => 'index.js' },
  },
})
