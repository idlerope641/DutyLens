// After the plain build, adds the canonical /DutyLens/ copy of the site beside
// the root one. Both entries work: dist/index.html is an ordinary page and
// dist/DutyLens/index.html is the same page with its paths rebased, so a deploy
// that serves the folder at a site root behaves.
import { readFile, writeFile, cp, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const SUB = join(DIST, 'DutyLens')

// Everything the page needs, copied to the canonical path.
for (const name of await readdir(DIST)) {
  if (name === 'DutyLens') continue
  await cp(join(DIST, name), join(SUB, name), { recursive: true })
}

const html = await readFile(join(DIST, 'index.html'), 'utf8')
const rebased = html
  .replaceAll('"/assets/', '"/DutyLens/assets/')
  .replaceAll('"./icons/', '"./icons/') // icons stay relative to the page
  .replaceAll('"/icons/', '"/DutyLens/icons/')
  .replaceAll('"/manifest.webmanifest"', '"/DutyLens/manifest.webmanifest"')

await writeFile(join(SUB, 'index.html'), rebased)
console.log('canonical /DutyLens/ copy written beside the root page')
