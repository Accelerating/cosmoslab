import { version } from './package.json'
import { defineConfig } from 'vite'

export default defineConfig({
  define: { __VERSION__: JSON.stringify(version) },
  base: './',
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/three/')) return 'three'
        },
      },
    },
  },
})
