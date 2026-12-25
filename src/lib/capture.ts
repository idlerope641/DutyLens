// The phone's own camera is opened from a tap on the tab bar. A file input only
// survives inside the gesture that clicked it, so the inputs live at app level
// and the click is made synchronously from that handler — no intermediate
// screen, no effect-after-paint race.
type Kind = 'photo' | 'video'

let opener: ((kind: Kind) => void) | null = null

export function registerCapture(fn: ((kind: Kind) => void) | null) {
  opener = fn
}

export function openCapture(kind: Kind = 'photo') {
  opener?.(kind)
}

export const captureReady = () => opener !== null
