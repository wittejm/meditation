import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative asset paths let the build be served from any sub-path.
// The app lands in dist/timer so GitHub Pages serves it at <site>/timer/.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist/timer', emptyOutDir: true },
})
