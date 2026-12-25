// One-off regression probe: counts getUserMedia calls and exercises both capture
// modes. Temporary; not part of the app build.
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PORT = 9341
const URL_ = process.argv[2] ?? 'http://127.0.0.1:4179/'

class CDP {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.waiters = new Map()
    this.exceptions = []
    this.logs = []
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id != null && this.waiters.has(msg.id)) {
        const { resolve, reject } = this.waiters.get(msg.id)
        this.waiters.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
        return
      }
      if (msg.method === 'Runtime.exceptionThrown') this.exceptions.push(msg.params.exceptionDetails.text)
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') this.logs.push(JSON.stringify(msg.params.args.map((a) => a.value ?? a.description)))
    })
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id
    this.ws.send(JSON.stringify({ id, method, params, sessionId }))
    return new Promise((resolve, reject) => this.waiters.set(id, { resolve, reject }))
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, this.session)
    if (r.exceptionDetails) {
      const d = r.exceptionDetails
      throw new Error(`${d.exception?.description ?? d.text} :: ${expression.replace(/\s+/g, ' ').slice(0, 110)}`)
    }
    return r.result.value
  }
}

async function open() {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--no-default-browser-check', `--remote-debugging-port=${PORT}`,
    '--window-size=390,844', '--user-data-dir=/tmp/dl-audit-profile',
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    'about:blank',
  ], { stdio: 'ignore' })
  let info
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (r.ok) { info = await r.json(); break }
    } catch {}
    await sleep(250)
  }
  if (!info) throw new Error('DevTools never answered')
  const ws = new WebSocket(info.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }) })
  const cdp = new CDP(ws)
  const spawned = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const attached = await cdp.send('Target.attachToTarget', { targetId: spawned.targetId, flatten: true })
  cdp.session = attached.sessionId
  await cdp.send('Runtime.enable', {}, cdp.session)
  await cdp.send('Page.enable', {}, cdp.session)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, cdp.session)
  cdp.chrome = chrome
  return cdp
}

const results = []
const note = (name, pass, detail) => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`) }

const COUNT = `(() => {
  window.__gum = 0
  const md = navigator.mediaDevices
  if (!md) return 'no mediaDevices'
  const orig = md.getUserMedia.bind(md)
  md.getUserMedia = (...a) => { window.__gum++; return orig(...a) }
  return 'patched'
})()`

const cdp = await open()
try {
  // --- 1. cold open does not touch the camera, and lands on Library
  await cdp.send("Page.navigate", { url: URL_ }, cdp.session)
  await sleep(1800)
  await cdp.eval(COUNT)
  await sleep(2500)
  note('cold open: zero getUserMedia', (await cdp.eval('window.__gum')) === 0, `gum=${await cdp.eval('window.__gum')}`)
  const firstScreen = await cdp.eval(`document.querySelector('h1')?.textContent ?? ''`)
  note('cold open lands on the library', firstScreen === 'Duty Photos', `h1="${firstScreen}"`)

  // --- 2. opening the camera screen in system mode still does not ask
  await cdp.eval(`document.querySelectorAll('.dock-inner button')[1].click()`)
  await sleep(2500)
  note('camera screen in system mode: zero getUserMedia', (await cdp.eval('window.__gum')) === 0, `gum=${await cdp.eval('window.__gum')}`)
  note('system mode shows the iPhone-camera badge', await cdp.eval(`[...document.querySelectorAll('p,span')].some(e => /The shutter opens the iPhone camera/.test(e.textContent))`))
  note('system mode has a sheet input wired', await cdp.eval(`!!document.querySelector('input[type=file][capture]')`))
  note('default capture method is system', await cdp.eval(`(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('dutylens-v2'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
    const row = await new Promise((res) => { const t = db.transaction('settings').objectStore('settings').get('settings'); t.onsuccess = () => res(t.result) })
    return (row?.value?.captureMethod ?? 'missing') === 'system'
  })()`))

  // --- 3. the flip button in system mode must not open a stream
  await cdp.eval(`document.querySelector('.flip-btn').click()`)
  await sleep(1200)
  note('flip in system mode: zero getUserMedia', (await cdp.eval('window.__gum')) === 0, `gum=${await cdp.eval('window.__gum')}`)
  note('flip still switched the side', (await cdp.eval(`document.querySelector('input[type=file]').getAttribute('capture')`)) === 'user', 'capture=user')

  // --- 4. switching to the integrated preview asks exactly once
  // There is no tab bar on the camera screen; the last-photo square leads out.
  await cdp.eval(`document.querySelector('.thumb-btn').click()`)
  await sleep(700)
  await cdp.eval(`document.querySelector('[aria-label="Settings"]')?.click()`)
  await sleep(900)
  await cdp.eval(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'DutyLens')?.click()`)
  await sleep(700)
  await cdp.eval(`document.querySelector('.dock').querySelectorAll('button')[1].click()`)
  await sleep(1800)
  const afterSwitch = await cdp.eval('window.__gum')
  note('integrated mode waits for the Start preview tap', afterSwitch === 0, `gum=${afterSwitch}`)
  await cdp.eval(`[...document.querySelectorAll('button')].find(b => /Start preview/.test(b.textContent))?.click()`)
  await sleep(2000)
  const afterStart = await cdp.eval('window.__gum')
  note('Start preview asks exactly once', afterStart === 1, `gum=${afterStart}`)

  // --- 5. a torn-down stream plus two rapid starts must not fire two requests
  await cdp.eval(`window.__gum = 0`)
  await cdp.eval(`(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })()`)
  await sleep(600)
  await cdp.eval(`(() => {
    const b = [...document.querySelectorAll('button')].find(b => /Try again|Start preview/.test(b.textContent))
    if (b) { b.click(); b.click(); b.click() }
  })()`)
  await sleep(2500)
  const rapid = await cdp.eval('window.__gum')
  note('three rapid starts still send one request', rapid === 1, `gum=${rapid}`)
  note('the stream came back live', await cdp.eval(`!!document.querySelector('video')?.srcObject`))

  // --- 6. a real capture still runs the full verified save
  await cdp.eval(`window.__gum = 0`)
  await cdp.eval(`document.querySelector('.shutter').click()`)
  await sleep(4000)
  const saved = await cdp.eval(`(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open('dutylens-v2'); r.onsuccess = () => res(r.result) })
    const rows = await new Promise((res) => { const t = db.transaction('media').objectStore('media').getAll(); t.onsuccess = () => res(t.result) })
    const p = await new Promise((res) => { const t = db.transaction('pending').objectStore('pending').getAll(); t.onsuccess = () => res(t.result) })
    return JSON.stringify({ count: rows.length, last: rows[rows.length - 1] ?? null, pending: p.length })
  })()`)
  const rec = JSON.parse(saved)
  note('a photo was saved', rec.count === 1, `count=${rec.count}`)
  note('the record carries a checksum and a verify time', !!(rec.last?.sha256 && rec.last?.verifiedAt), `sha=${rec.last?.sha256?.slice(0, 8)}…`)
  note('the journal entry was cleared', rec.pending === 0, `pending=${rec.pending}`)
  note('the saved photo kept full size', (rec.last?.width ?? 0) >= 640 && (rec.last?.height ?? 0) >= 480, `${rec.last?.width}x${rec.last?.height}`)
  note('capture did not open a second stream', (await cdp.eval('window.__gum')) === 0)
  note('the still came from the sensor path, not the video frame', rec.last?.source === 'sensor', `source=${rec.last?.source}`)
  note('the library shows it', await cdp.eval(`(async () => { document.querySelector('.thumb-btn').click(); await new Promise(r => setTimeout(r, 900)); return document.querySelectorAll('.tile img').length > 0 })()`))

  await sleep(500)

  note('no console errors', cdp.exceptions.length === 0 && cdp.logs.length === 0, [...cdp.exceptions, ...cdp.logs].slice(0, 2).join(' | '))
} finally {
  cdp.chrome.kill()
}

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
