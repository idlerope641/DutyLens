// Headless-Chrome capture over the Chrome DevTools Protocol, no dependencies.
// Node's global WebSocket and fetch are enough. Exported so serve.mjs can reuse
// it for --screenshot.
import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
]

export function findChrome() {
  return CHROME_CANDIDATES.find((path) => existsSync(path)) ?? null
}

/** Screenshot `url` into `out`. Resolves once the PNG is written. */
export async function capture(url, out, { width = 390, height = 844, waitMs = 3000, port = 9334 } = {}) {
  const chromePath = findChrome()
  if (!chromePath) throw new Error('no Chrome, Chromium, Edge or Brave to draw with')
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${port}`,
      `--window-size=${width},${height}`,
      `--user-data-dir=/tmp/dl-cdp-shot-${port}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  )

  try {
    let version
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`)
        if (res.ok) {
          version = await res.json()
          break
        }
      } catch {
        /* not up yet */
      }
      await sleep(250)
    }
    if (!version) throw new Error('browser never answered')

    const ws = new WebSocket(version.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      ws.onopen = resolve
      ws.onerror = reject
    })

    let id = 0
    const pending = new Map()
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg)
        pending.delete(msg.id)
      }
    }
    const send = (method, params = {}, sessionId) =>
      new Promise((resolve) => {
        const mid = ++id
        pending.set(mid, resolve)
        ws.send(JSON.stringify({ id: mid, method, params, sessionId }))
      })

    const { result: target } = await send('Target.createTarget', { url: 'about:blank' })
    const { result: attached } = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })
    const s = attached.sessionId

    await send('Page.enable', {}, s)
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }, s)
    await send('Page.navigate', { url }, s)
    await sleep(waitMs)

    const shot = await send('Page.captureScreenshot', { format: 'png' }, s)
    if (!shot.result?.data) throw new Error('the browser returned no picture')
    writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
    ws.close()
    return out
  } finally {
    chrome.kill()
  }
}
