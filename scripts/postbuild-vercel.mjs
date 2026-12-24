// Vercel serves a sub-path build from the project root, so after the real build
// this makes the root entry work too: it writes the same document the /DutyLens/
// copy serves, with paths rebased to the root. Nothing is deleted — /DutyLens/
// stays the canonical route for installed copies — and the root document boots
// the app directly rather than redirecting, so a plain-root host or static
// preview runs properly.
import { readFile, writeFile, cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const APP = join(DIST, 'DutyLens')

// Root-level copies of the assets, so the rebased document resolves them.
await cp(join(APP, 'assets'), join(DIST, 'assets'), { recursive: true })
await cp(join(APP, 'icons'), join(DIST, 'icons'), { recursive: true })
await cp(join(APP, 'manifest.webmanifest'), join(DIST, 'manifest.webmanifest'))
await cp(join(APP, 'sw.js'), join(DIST, 'sw.js'))

const rootHtml = await readFile(join(APP, 'index.html'), 'utf8')
const rooted = rootHtml
  .replaceAll('"/DutyLens/assets/', '"/assets/')
  .replaceAll('"./icons/', '"/icons/')
  .replaceAll('"./manifest.webmanifest"', '"/manifest.webmanifest"')
  .replace('</head>', '    <link rel="canonical" href="/DutyLens/" />\n  </head>')

await writeFile(join(DIST, 'index.html'), rooted)

console.log('root entry boots the app; /DutyLens/ stays canonical')
