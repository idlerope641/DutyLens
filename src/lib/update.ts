import { useStore } from './store'

let waiting: { version: string } | null = null

export function markUpdate(version: string) {
  waiting = { version }
  useStore
  document.dispatchEvent(new CustomEvent('dl-update'))
}

export async function applyUpdate() {
  if (!waiting) return
  const reg = await navigator.serviceWorker?.getRegistration()
  if (reg?.waiting) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' })
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
    return
  }
  location.reload()
}

export function versionOf(): string {
  return waiting?.version ?? ''
}
