// One-shot smoke test: serves dist/ on a loopback port, requests every built
// file, then exits. No watcher. Run: node scripts/smoke.mjs
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'

import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../dist/', import.meta.url))
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

const files = ['/', '/manifest.webmanifest', '/sw.js', '/icons/icon-192.png', '/icons/icon-512.png']
for (const dir of ['assets', 'icons']) {
  for (const name of await readdir(join(ROOT, dir))) files.push(`/${dir}/${name}`)
}

const server = createServer(async (req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url.split('?')[0]
  try {
    const body = await readFile(join(ROOT, path))
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404).end('missing')
  }
})

await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

let bad = 0
for (const f of files) {
  const res = await fetch(base + f)
  const body = res.ok ? await res.text() : ''
  const note = res.ok ? `${body.length} bytes` : 'FAILED'
  if (!res.ok) bad++
  console.log(res.status, f, note)
}

// The shell must reference the built bundle, and the SW must precache the shell.
const html = await (await fetch(base + '/')).text()
console.log(html.includes('/assets/index-') ? 'OK  shell references the bundle' : 'FAIL shell has no bundle')
const sw = await (await fetch(base + '/sw.js')).text()
console.log(sw.includes('SKIP_WAITING') ? 'OK  worker handles SKIP_WAITING' : 'FAIL worker missing SKIP_WAITING')
const manifest = await (await fetch(base + '/manifest.webmanifest')).json()
console.log(manifest.start_url.startsWith('.') ? 'OK  manifest is scope-relative' : `FAIL manifest start_url ${manifest.start_url}`)
console.log(manifest.icons.length >= 3 ? 'OK  icons listed' : 'FAIL icons missing')

server.close()
console.log(bad === 0 ? 'ALL FILES SERVED' : `${bad} FAILURES`)
process.exit(bad === 0 ? 0 : 1)
