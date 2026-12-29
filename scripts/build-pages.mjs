// Publishes the repository to GitHub Pages (served from docs/), as the repo's
// AGENTS.md asks. Builds absolute under /DutyLens/, mirrors dist/ into docs/,
// and moves the service worker to the docs root so its scope covers the site.
// Usage: node scripts/build-pages.mjs
import { execSync } from 'node:child_process'
import { readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const APP = fileURLToPath(new URL('../', import.meta.url))
const DOCS = join(APP, 'docs')
const DIST = join(APP, 'dist')

console.log('building…')
// npm run build writes both layouts: /DutyLens/ (canonical) and a root entry.
// execSync, not execFileSync: on Windows npm is npm.cmd and needs a shell.
execSync('npm run build', { cwd: APP, stdio: 'inherit' })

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

// One worker at the docs root, scoped to /DutyLens/, reached by both entries.
// The /DutyLens/ copy keeps its own identical worker so both scopes resolve.
const sw = await readFile(join(DIST, 'sw.js'), 'utf8')
const scoped = sw.replace('const scopePath = new URL(self.registration.scope).pathname', 'const scopePath = "/DutyLens/"')
await writeFile(join(DOCS, 'sw.js'), scoped)
await writeFile(join(DOCS, 'DutyLens', 'sw.js'), scoped)

// The docs root sits one level above /DutyLens/, and Pages serves the folder at
// /DutyLens/, so both documents must resolve against /DutyLens/ absolutely.
const rootHtml = await readFile(join(DOCS, 'index.html'), 'utf8')
await writeFile(join(DOCS, 'index.html'), rootHtml.replaceAll('"/assets/', '"/DutyLens/assets/'))
for (const at of [join(DOCS, 'index.html'), join(DOCS, 'DutyLens', 'index.html')]) {
  const html = await readFile(at, 'utf8')
  await writeFile(
    at,
    html.replaceAll('"./icons/', '"/DutyLens/icons/').replaceAll('"./manifest.webmanifest"', '"/DutyLens/manifest.webmanifest"'),
  )
}

// Build stamp: the app compares this and reloads itself when it moved, so an
// update arrives without deleting and re-adding the Home Screen copy.
const assets = (await readdir(join(DOCS, 'assets'))).sort().join(',')
const stamp = createHash('sha256').update(rootHtml).update(assets).digest('hex').slice(0, 12)
for (const at of [join(DOCS, 'version.json'), join(DOCS, 'DutyLens', 'version.json')]) {
  await writeFile(at, JSON.stringify({ v: stamp }))
}

await writeFile(join(DOCS, '.nojekyll'), '')
console.log('docs/ updated (root entry + /DutyLens/)')
