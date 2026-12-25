import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // A new build must reach an installed copy by itself. iOS resumes a killed web
  // app from a snapshot instead of navigating, so this runs on resume as well as
  // on a cold load: compare the served stamp, reload once when it moved.
  async function checkFresh() {
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
      if (!res.ok) return
      const { v } = await res.json()
      const seen = localStorage.getItem('dutylens.seen')
      localStorage.setItem('dutylens.seen', v)
      if (!seen || seen === v) return
      const reg = await navigator.serviceWorker.getRegistration()
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' })
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
        return
      }
      location.reload()
    } catch {
      /* offline */
    }
  }

  void checkFresh()

  // The screens are laid out for a tall phone. Ask the shell to keep it upright;
  // the camera sheet still rotates itself while it is open.
  void (async () => {
    try {
      const standalone = (window.navigator as { standalone?: boolean }).standalone === true
      if (!standalone) return
      await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('portrait')
    } catch {
      /* unsupported: CSS still holds the layout together */
    }
  })()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    // Ask the browser for a new worker as well as the stamp: whichever finds
    // something wins, so an update lands even if the stamp never moved.
    void checkFresh()

  // The screens are laid out for a tall phone. Ask the shell to keep it upright;
  // the camera sheet still rotates itself while it is open.
  void (async () => {
    try {
      const standalone = (window.navigator as { standalone?: boolean }).standalone === true
      if (!standalone) return
      await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('portrait')
    } catch {
      /* unsupported: CSS still holds the layout together */
    }
  })()
    navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {})
  })

  window.addEventListener('load', () => {
    // Relative to the page, so the scope follows wherever the built copy sits.
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const next = reg.installing
          next?.addEventListener('statechange', () => {
            if (next.state === 'installed' && navigator.serviceWorker.controller) {
              next.postMessage({ type: 'SKIP_WAITING' })
            }
          })
        })
      })
      .catch(() => undefined)
  })

  // The worker taking over is the reliable signal: reload then, once.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (sessionStorage.getItem('dl.reloaded') === '1') return
    sessionStorage.setItem('dl.reloaded', '1')
    location.reload()
  })
}
