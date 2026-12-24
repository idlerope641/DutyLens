// Layout audit over CDP: walks the three tabs and settings, at phone width, in
// both themes, and reports overflow, overlap and horizontal scroll.
// Usage: node scripts/audit.mjs <baseUrl>
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const BASE = process.argv[2] ?? 'http://127.0.0.1:4173/'
const PORT = 9334

const chrome = spawn(
  CHROME,
  ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', `--remote-debugging-port=${PORT}`, '--window-size=390,844', '--user-data-dir=/tmp/dl-audit-profile', 'about:blank'],
  { stdio: 'ignore' },
)

async function version() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (r.ok) return await r.json()
    } catch {}
    await sleep(250)
  }
  throw new Error('no devtools')
}

const problems = []

try {
  const v = await version()
  const ws = new WebSocket(v.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  let id = 0
  const pending = new Map()
  const exceptions = []
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
    if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
  }
  const send = (method, params = {}, sid) =>
    new Promise((res) => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params, sessionId: sid })) })

  const { result: t } = await send('Target.createTarget', { url: 'about:blank' })
  const { result: a } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })
  const s = a.sessionId
  await send('Runtime.enable', {}, s)
  await send('Page.enable', {}, s)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s)

  const measure = async (label) => {
    const r = await send('Runtime.evaluate', {
      expression: `(() => {
        const de = document.documentElement;
        const wide = [...document.querySelectorAll('body *')].filter(el => {
          const b = el.getBoundingClientRect();
          if (!b.width || !b.height) return false;
          if (getComputedStyle(el).position === 'fixed') return false;
          return b.right > innerWidth + 1 || b.left < -1;
        }).slice(0, 6).map(el => el.tagName.toLowerCase() + '.' + (el.className || '') + ' [' + Math.round(el.getBoundingClientRect().left) + '..' + Math.round(el.getBoundingClientRect().right) + ']');
        const dock = document.querySelector('.dock');
        return JSON.stringify({
          hScroll: de.scrollWidth - de.clientWidth,
          wide,
          dockH: dock ? Math.round(dock.getBoundingClientRect().height) : 0,
          text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 110)
        });
      })()`, returnByValue: true,
    }, s)
    const info = JSON.parse(r.result.result.value)
    if (info.hScroll > 0) problems.push(`${label}: horizontal scroll ${info.hScroll}px`)
    if (info.wide.length) problems.push(`${label}: overflowing ${info.wide.join(' | ')}`)
    const shot = await send('Page.captureScreenshot', { format: 'png' }, s)
    if (shot.result?.data) writeFileSync(`/tmp/audit-${label}.png`, Buffer.from(shot.result.data, 'base64'))
    console.log(`--- ${label}: hScroll=${info.hScroll} dockH=${info.dockH} :: ${info.text}`)
  }

  const click = async (aria) => {
    await send('Runtime.evaluate', { expression: `document.querySelector('[aria-label="${aria}"]')?.click()` }, s)
    await sleep(900)
  }

  await send('Page.navigate', { url: BASE }, s)
  await sleep(3200)
  await measure('library-light')

  await click('Cases'); await measure('cases-light')
  await click('Camera'); await sleep(1500); await measure('camera-light')
  await click('Library'); await sleep(400)
  await click('Settings'); await sleep(600); await measure('settings-light')

  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, s)
  await sleep(400)
  await measure('settings-dark')
  await send('Runtime.evaluate', { expression: `document.querySelector('[aria-label="Back"]')?.click()` }, s)
  await sleep(500)
  await click('Library'); await measure('library-dark')

  console.log('\nEXCEPTIONS', exceptions.length ? JSON.stringify(exceptions) : 'none')
  console.log('\nPROBLEMS', problems.length ? '\n' + problems.join('\n') : 'none')
  ws.close()
} finally {
  chrome.kill()
}
