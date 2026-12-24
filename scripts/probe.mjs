// Real-browser check over the Chrome DevTools Protocol, no dependencies.
// Node 26 has a global WebSocket, so this needs nothing installed.
// Usage: node scripts/probe.mjs <url> <out.png> [width] [height] [waitMs]
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const [url, out, w = '390', h = '844', waitMs = '3500'] = process.argv.slice(2)
const PORT = 9333

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`,
    `--window-size=${w},${h}`,
    '--user-data-dir=/tmp/dl-cdp-profile',
    'about:blank',
  ],
  { stdio: 'ignore' },
)

async function version() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
    } catch {}
    await sleep(250)
  }
  throw new Error('DevTools never answered')
}

const logs = []
const exceptions = []

try {
  const v = await version()
  const ws = new WebSocket(v.webSocketDebuggerUrl)
  await new Promise((r, j) => {
    ws.onopen = r
    ws.onerror = j
  })
  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
      return
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`)
    }
    if (msg.method === 'Log.entryAdded') logs.push(`${msg.params.entry.level}: ${msg.params.entry.text}`)
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails
      exceptions.push(d.exception?.description ?? d.text)
    }
  }
  const send = (method, params = {}, sessionId) =>
    new Promise((res) => {
      const mid = ++id
      pending.set(mid, res)
      ws.send(JSON.stringify({ id: mid, method, params, sessionId }))
    })

  const { result: target } = await send('Target.createTarget', { url: 'about:blank' })
  const { result: attached } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })
  const s = attached.sessionId

  await send('Runtime.enable', {}, s)
  await send('Log.enable', {}, s)
  await send('Page.enable', {}, s)
  await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 2, mobile: true }, s)
  await send('Page.navigate', { url }, s)
  await sleep(+waitMs)

  const state = await send(
    'Runtime.evaluate',
    {
      expression: `(async () => {
        const regs = await navigator.serviceWorker.getRegistrations();
        return JSON.stringify({
          text: document.body.innerText.slice(0, 300),
          rootChildren: document.getElementById('root')?.children.length ?? -1,
          dock: !!document.querySelector('.dock-inner'),
          theme: document.documentElement.dataset.theme,
          scopes: regs.map(r => r.scope)
        });
      })()`,
      awaitPromise: true,
      returnByValue: true,
    },
    s,
  )
  const shot = await send('Page.captureScreenshot', { format: 'png' }, s)
  if (shot.result?.data) writeFileSync(out, Buffer.from(shot.result.data, 'base64'))

  console.log('STATE', state.result?.result?.value ?? JSON.stringify(state.result))
  console.log('LOGS', logs.length ? JSON.stringify(logs.slice(0, 12)) : 'none')
  console.log('EXCEPTIONS', exceptions.length ? JSON.stringify(exceptions.slice(0, 6)) : 'none')
  console.log('SHOT', shot.result?.data ? `${Buffer.from(shot.result.data, 'base64').length} bytes -> ${out}` : 'failed')
  ws.close()
} finally {
  chrome.kill()
}
