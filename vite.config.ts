import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative asset paths let the build be served from any sub-path.
export default defineConfig({
  plugins: [react()],
  base: './',
})
