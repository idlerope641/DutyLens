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
  // A new build must reach an installed copy by itself: compare the served stamp
  // with the last one seen, and reload once when it moved.
  void (async () => {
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
  })()

  window.addEventListener('load', () => {
    // Relative to the page, so the scope follows wherever the built copy sits.
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined)
  })
}
