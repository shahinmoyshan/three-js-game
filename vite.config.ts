import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths so the static build works from any subdirectory,
  // including itch.io game pages and Netlify previews.
  base: './',
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three'
          return undefined
        },
      },
    },
  },
})
