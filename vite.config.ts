import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Plain static output: dist/index.html at the top, referencing /assets/. A
// post-build step also writes a /DutyLens/ copy, because that is the canonical
// path the deployed app lives at (media is origin- and path-scoped, so it must
// not move). Keeping the root layout ordinary means any static server, and any
// tool that expects dist/index.html, just works.
export default defineConfig({
  base: '/',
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
