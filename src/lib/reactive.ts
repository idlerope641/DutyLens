/** Tiny writable value for state that has no React owner. */
export function ref<T>(initial: T) {
  const listeners = new Set<(v: T) => void>()
  const box = {
    value: initial,
    get() {
      return box.value
    },
    set(next: T) {
      box.value = next
      listeners.forEach((l) => l(next))
    },
    onChange(fn: (v: T) => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
  return box
}
