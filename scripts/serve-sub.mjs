// Serves a folder under a fixed sub-path prefix, like GitHub Pages does.
// Usage: node scripts/serve-sub.mjs <folder> <prefix> <port>
//   e.g. node scripts/serve-sub.mjs docs /DutyLens/ 4175
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [folder = 'docs', prefix = '/DutyLens/', port = '4175'] = process.argv.slice(2)
const ROOT = fileURLToPath(new URL(`../${folder}/`, import.meta.url))
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (!path.startsWith(prefix)) {
    res.writeHead(404).end('outside the prefix')
    return
  }
  const rel = path.slice(prefix.length) || 'index.html'
  try {
    const body = await readFile(join(ROOT, decodeURIComponent(rel === '' ? 'index.html' : rel)))
    res.writeHead(200, { 'content-type': TYPES[extname(rel)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    const body = await readFile(join(ROOT, 'index.html'))
    res.writeHead(200, { 'content-type': 'text/html' })
    res.end(body)
  }
}).listen(Number(port), '127.0.0.1', () => console.log(`serving ${folder} at http://127.0.0.1:${port}${prefix}`))
