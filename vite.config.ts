import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths so the static build works from any subdirectory,
  // including itch.io game pages and Netlify previews.
  base: './',
})
