// Sanity check for the start command: every start script must run, serve the
// built page with its assets, and survive an occupied port. Run: node scripts/check-start.mjs
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const failures = []

function start(port) {
  const child = spawn('node', ['scripts/serve.mjs'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  return { child, output: () => out }
}

// 1. it serves
const first = start(4300)
await sleep(1200)
try {
  const index = await fetch('http://127.0.0.1:4300/')
  if (!index.ok) failures.push(`root answered ${index.status}`)
  const html = await index.text()
  const asset = html.match(/src="([^"]+\.js)"/)?.[1]
  if (!asset) failures.push('index.html names no script')
  else {
    const js = await fetch(`http://127.0.0.1:4300${asset}`)
    if (!js.ok) failures.push(`asset answered ${js.status}`)
  }
} catch (err) {
  failures.push(`fetch failed: ${err.message}`)
}

// 2. it survives its port being taken
const second = start(4300)
await sleep(1200)
const moved = /http:\/\/127\.0\.0\.1:4301/.test(second.output()) || /DutyLens 4301/.test(second.output())
if (!moved) failures.push(`did not move off an occupied port: ${second.output()}`)
if (!moved) failures.push('did not move off an occupied port')
const alive = second.child.exitCode === null
if (!alive) failures.push(`second start exited: ${second.output()}`)

first.child.kill()
second.child.kill()

console.log(failures.length ? `PROBLEMS\n${failures.join('\n')}` : 'START OK')
process.exit(failures.length ? 1 : 0)
