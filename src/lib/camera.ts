import { useEffect, useRef, useState } from 'react'

export interface CamDevice {
  deviceId: string
  label: string
  kind: 'back' | 'front' | 'external' | 'unknown'
}

export interface Caps {
  zoom?: { min: number; max: number; step: number }
  torch?: boolean
  focusDistance?: boolean
  focusMode?: boolean
  width?: number
  height?: number
  frameRate?: number
}

export type CamError = 'denied' | 'nodevice' | 'insecure' | 'inuse' | 'unknown' | null

function classify(label: string, index: number, count: number): CamDevice['kind'] {
  const l = label.toLowerCase()
  if (l.includes('back') || l.includes('rear') || l.includes('environment')) return 'back'
  if (l.includes('front') || l.includes('facetime') || l.includes('user')) return 'front'
  if (l.includes('usb') || l.includes('external')) return 'external'
  if (/ultra|wide|tele|macro/.test(l)) return 'back'
  if (count === 1) return 'unknown'
  return index === 0 ? 'back' : 'front'
}

export async function listCameras(): Promise<CamDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const all = await navigator.mediaDevices.enumerateDevices()
  const cams = all.filter((d) => d.kind === 'videoinput')
  return cams.map((d, i) => ({
    deviceId: d.deviceId,
    label: d.label || `Camera ${i + 1}`,
    kind: classify(d.label, i, cams.length),
  }))
}

export function readCaps(track: MediaStreamTrack): Caps {
  const caps = (track.getCapabilities?.() ?? {}) as Record<string, unknown>
  const settings = (track.getSettings?.() ?? {}) as Record<string, unknown>
  const out: Caps = {}
  const zoom = caps.zoom as { min?: number; max?: number; step?: number } | undefined
  if (zoom && typeof zoom.max === 'number' && zoom.max > (zoom.min ?? 1)) {
    out.zoom = { min: zoom.min ?? 1, max: zoom.max, step: zoom.step || 0.1 }
  }
  if (caps.torch) out.torch = true
  if (caps.focusDistance) out.focusDistance = true
  if (Array.isArray(caps.focusMode) && caps.focusMode.length) out.focusMode = true
  out.width = Number(settings.width) || undefined
  out.height = Number(settings.height) || undefined
  out.frameRate = Number(settings.frameRate) || undefined
  return out
}

export function zoomRange(track: MediaStreamTrack | null): [number, number] | null {
  if (!track) return null
  const caps = (track.getCapabilities?.() ?? {}) as { zoom?: { min?: number; max?: number } }
  const max = caps.zoom?.max
  if (typeof max === 'number' && max > 1) return [1, max]
  return null
}

export interface UseCamera {
  videoRef: React.RefObject<HTMLVideoElement>
  stream: MediaStream | null
  track: MediaStreamTrack | null
  devices: CamDevice[]
  caps: Caps
  facing: 'environment' | 'user'
  error: CamError
  zoom: number
  torch: boolean
  start: () => Promise<void>
  stop: () => void
  flip: () => void
  /** Swap the chosen side without opening a stream (the sheet does the rest). */
  flipOnly: () => void
  setZoom: (z: number) => void
  setTorch: (on: boolean) => void
  focusAt: (x: number, y: number) => void
}

/**
 * A single long-lived stream: it is created once per screen visit, reused across
 * mode and zoom changes, and only torn down when the camera is left.
 */
export function useCamera(options: { resolution: { width: number; height: number }; fps: number; audio: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [devices, setDevices] = useState<CamDevice[]>([])
  const [facing, setFacing] = useState<'environment' | 'user'>('environment')
  const [caps, setCaps] = useState<Caps>({})
  const [error, setError] = useState<CamError>(null)
  const [zoom, setZoomState] = useState(1)
  const [torch, setTorchState] = useState(false)
  const { resolution, fps, audio } = options

  const stop = stopStream()

  function stopStream() {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      setStream(null)
      setCaps({})
      setTorchState(false)
    }
  }

  async function startStream(facingMode: 'environment' | 'user') {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(location.protocol === 'http:' && location.hostname !== 'localhost' ? 'insecure' : 'unknown')
      return
    }
    streamRef.current?.getTracks().forEach((t) => t.stop())
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio,
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: resolution.width },
          height: { ideal: resolution.height },
          frameRate: { ideal: fps },
        },
      })
      streamRef.current = s
      setStream(s)
      setError(null)
      const track = s.getVideoTracks()[0]
      // Ask for the largest frame the sensor will give. The ideal size can be
      // ignored, and the capabilities are the only honest source of the maximum.
      const caps = track?.getCapabilities?.() as
        | { width?: { max?: number }; height?: { max?: number } }
        | undefined
      const maxW = caps?.width?.max
      const maxH = caps?.height?.max
      if (track && maxW && maxH && (maxW > resolution.width || maxH > resolution.height)) {
        await track
          .applyConstraints({ width: { ideal: maxW }, height: { ideal: maxH } })
          .catch(() => undefined)
      }
      setCaps(track ? readCaps(track) : {})
      const range = zoomRange(track)
      setZoomState(range ? range[0] : 1)
      if (videoRef.current) {
        videoRef.current.srcObject = s
        await videoRef.current.play().catch(() => undefined)
      }
      const cams = await listCameras()
      setDevices(cams)
    } catch (err) {
      const name = (err as DOMException)?.name
      setError(name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'nodevice' : name === 'NotReadableError' ? 'inuse' : 'unknown')
    }
  }

  async function startSafe() {
    await startStream(facing)
  }

  function flipOnly() {
    setFacing(facing === 'environment' ? 'user' : 'environment')
  }

  function flip() {
    const next = facing === 'environment' ? 'user' : 'environment'
    setFacing(next)
    void startStream(next)
  }

  function setZoom(z: number) {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track || !caps.zoom) return
    const clamped = Math.min(caps.zoom.max, Math.max(caps.zoom.min, z))
    setZoomState(clamped)
    track.applyConstraints({ advanced: [{ zoom: clamped } as MediaTrackConstraintSet] }).catch(() => undefined)
  }

  function setTorch(on: boolean) {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track || !caps.torch) return
    setTorchState(on)
    track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => setTorchState(false))
  }

  function focusAt(x: number, y: number) {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track?.getCapabilities) return
    const caps2 = track.getCapabilities() as { focusMode?: string[] }
    if (!caps2.focusMode?.includes('single-shot')) return
    track
      .applyConstraints({ advanced: [{ pointsOfInterest: [{ x, y }], focusMode: 'single-shot' } as unknown as MediaTrackConstraintSet] })
      .catch(() => undefined)
  }

  return { videoRef, stream, track: stream?.getVideoTracks()[0] ?? null, devices, caps, facing, error, zoom, torch, start: startSafe, stop, flip, flipOnly, setZoom, setTorch, focusAt } satisfies UseCamera
}

/** Draw the current frame, cropped to the chosen aspect ratio. */
export function grabFrame(video: HTMLVideoElement, aspect: '4:3' | '16:9' | '1:1', mirror: boolean): Promise<Blob | null> {
  const vw = video.videoWidth
  const vh = video.videoHeight
  if (!vw || !vh) return Promise.resolve(null)
  const target = aspect === '1:1' ? 1 : aspect === '4:3' ? 4 / 3 : 16 / 9
  let cw = vw
  let ch = Math.round(vw / target)
  if (ch > vh) {
    ch = vh
    cw = Math.round(vh * target)
  }
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)
  ctx.imageSmoothingQuality = 'high'
  if (mirror) {
    ctx.translate(cw, 0)
    ctx.scale(-1, 1)
  }
  ctx.drawImage(video, (vw - cw) / 2, (vh - ch) / 2, cw, ch, 0, 0, cw, ch)
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.96))
}

export function pickRecorderMime(): { mime: string; ext: string } | null {
  const candidates: [string, string][] = [
    ['video/mp4;codecs=h264,aac', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'],
    ['video/webm;codecs=vp8,opus', 'webm'],
    ['video/webm', 'webm'],
  ]
  for (const [mime, ext] of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return { mime, ext }
  }
  return null
}

/** Keep a stream warm without destroying it. */
export function useWarmStream(active: boolean, start: () => Promise<void>, stop: () => void) {
  useEffect(() => {
    if (active) void start()
    return () => {
      if (active) stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])
}
