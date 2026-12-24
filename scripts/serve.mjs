#!/usr/bin/env node
// DutyLens entry point.
//
//   node scripts/serve.mjs                         serve the build, keep running
//   node scripts/serve.mjs --screenshot shot.png   serve, save a picture, exit
//
// The screenshot form is what Craft Anything runs after each build: start,
// draw, save a PNG, exit. Serving alone never exits, so both modes exist.
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { capture } from './capture.mjs'

const APP = fileURLToPath(new URL('../', import.meta.url))
const ROOT = join(APP, 'dist')
const PORT = Number(process.env.PORT ?? 4173)
const HOST = process.env.HOST ?? '0.0.0.0'

const args = process.argv.slice(2)
const shotAt = (() => {
  const i = args.findIndex((a) => a === '--screenshot' || a.startsWith('--screenshot='))
  if (i === -1) return null
  const inline = args[i].includes('=') ? args[i].split('=')[1] : ''
  return inline || args[i + 1] || 'screenshot.png'
})()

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

/** Listen, stepping past a busy port so a start never dies on one. */
function listen(port, tries = 12) {
  return new Promise((done, fail) => {
    const attempt = (port, left) => {
      const onError = (err) => {
        server.removeListener('listening', onListening)
        if (err.code === 'EADDRINUSE' && left > 0) attempt(port + 1, left - 1)
        else fail(err)
      }
      const onListening = () => {
        server.removeListener('error', onError)
        done(port)
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, HOST)
    }
    attempt(port, tries)
  })
}

try {
  const port = await listen(PORT)

  if (!shotAt) {
    const shown = HOST === '0.0.0.0' ? 'localhost' : HOST
    console.log(`DutyLens ${port}\n  http://${shown}:${port}/`)
  } else {
    const out = resolve(APP, shotAt)
    await mkdir(dirname(out), { recursive: true })
    await capture(`http://127.0.0.1:${port}/`, out)
    console.log(`saved ${out}`)
    server.close()
    process.exit(0)
  }
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
