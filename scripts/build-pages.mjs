// Publishes the repository to GitHub Pages (served from docs/), as the repo's
// AGENTS.md asks. Builds absolute under /DutyLens/, mirrors dist/ into docs/,
// and moves the service worker to the docs root so its scope covers the site.
// Usage: node scripts/build-pages.mjs
import { execFileSync } from 'node:child_process'
import { readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = fileURLToPath(new URL('../', import.meta.url))
const DOCS = join(APP, 'docs')
const DIST = join(APP, 'dist')

console.log('building…')
execFileSync('npx', ['vite', 'build', '--base=/DutyLens/', '--outDir=dist'], { cwd: APP, stdio: 'inherit' })

await rm(DOCS, { recursive: true, force: true })
await mkdir(DOCS, { recursive: true })

async function copy(from, to) {
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const src = join(from, entry.name)
    const dst = join(to, entry.name)
    if (entry.isDirectory()) {
      await mkdir(dst, { recursive: true })
      await copy(src, dst)
    } else {
      await writeFile(dst, await readFile(src))
    }
  }
}
await copy(DIST, DOCS)

// Root-level worker with an explicit scope so it can still cache app assets.
const sw = await readFile(join(DOCS, 'sw.js'), 'utf8')
await writeFile(join(DOCS, 'sw.js'), sw.replace('const scopePath = new URL(self.registration.scope).pathname', 'const scopePath = "/DutyLens/"'))
await rm(join(DIST, 'sw.js'), { force: true })

await writeFile(join(DOCS, '.nojekyll'), '')
console.log('docs/ updated')
