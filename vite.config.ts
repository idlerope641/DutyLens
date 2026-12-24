import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// BASE_PATH is "/DutyLens/" for the Vercel build, which serves under a sub-path so
// the production origin never changes. Anything else (Vercel root, local preview)
// builds absolute. GitHub Pages is not used: its origin+path differs from Vercel,
// and IndexedDB/OPFS media is scoped to the origin, so media would not follow.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
  build: {
    target: 'es2022',
    outDir: process.env.OUT_DIR || 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 2048,
    sourcemap: false,
  },
  server: { port: 5173, strictPort: false },
})
