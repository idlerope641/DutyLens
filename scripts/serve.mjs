// Serves the built site. This is the project's start command, so Craft Anything
// (or a person) can open the finished build with `npm start`. Defaults to port
// 4173 and all interfaces; PORT overrides. Falls back to dist/ only — the build
// command is `npm run build`.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = fileURLToPath(new URL('../', import.meta.url))
const ROOT = join(APP, 'dist')
const PORT = Number(process.env.PORT ?? 4173)
const HOST = process.env.HOST ?? '0.0.0.0'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
}

const handler = async (req, res) => {
  let path = decodeURIComponent(req.url.split('?')[0])
  if (path.endsWith('/')) path += 'index.html'
  // Keep requests inside dist/.
  const file = join(ROOT, normalize(path).replace(/^(\.\.[/\\])+/, ''))
  try {
    const body = await readFile(file)
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    })
    res.end(body)
  } catch {
    // Single page app: unknown paths get the shell.
    try {
      const body = await readFile(join(ROOT, 'index.html'))
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-cache' })
      res.end(body)
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Build first: npm run build')
    }
  }
}

const server = createServer(handler)

// If the port is busy, walk upwards instead of dying: a start command that
// exits is indistinguishable from having no build at all.
function listen(port, tries = 12) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && tries > 0) listen(port + 1, tries - 1)
    else {
      console.error(err.message)
      process.exit(1)
    }
  })
  server.listen(port, HOST, () => {
    const shown = HOST === '0.0.0.0' ? 'localhost' : HOST
    console.log(`DutyLens ${port}\n  http://${shown}:${port}/`)
  })
}
listen(PORT)
