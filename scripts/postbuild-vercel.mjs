// Vercel deploys into the domain root, but the app must live under /DutyLens/ so
// its URLs match the Pages deployment. This replaces the stray root index.html
// with a redirect and clears the duplicate root assets, leaving /DutyLens/ as
// the only real route.
import { rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))

await rm(join(DIST, 'icons'), { recursive: true, force: true })
await rm(join(DIST, 'assets'), { recursive: true, force: true })
await rm(join(DIST, 'manifest.webmanifest'), { force: true })
await rm(join(DIST, 'sw.js'), { force: true })

await writeFile(
  join(DIST, 'index.html'),
  `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>DutyLens</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="canonical" href="/DutyLens/" />
    <script>location.replace('/DutyLens/' + location.search + location.hash)</script>
    <style>body{margin:0;height:100vh;display:grid;place-items:center;background:#070b12;color:#c9d6ea;font:16px system-ui,sans-serif}a{color:#6aa9ff}</style>
  </head>
  <body><p>Opening <a href="/DutyLens/">DutyLens</a>…</p></body>
</html>
`,
)
console.log('root redirect written, /DutyLens/ is the only route')
