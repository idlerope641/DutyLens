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
  const pending = useRef<Promise<void> | null>(null)
  const streamFacing = useRef<'environment' | 'user' | null>(null)
  const { resolution, fps, audio } = options

  const stop = stopStream()

  function stopStream() {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      streamFacing.current = null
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
    // One request at a time: a second getUserMedia while the first is still
    // pending races it and can leave the older stream orphaned.
    if (pending.current) await pending.current
    if (streamRef.current?.getVideoTracks()[0]?.readyState === 'live') {
      // A live stream of the same side is reused, so returning to the screen or
      // switching mode does not prompt again.
      if (streamFacing.current === facingMode) {
        if (videoRef.current && videoRef.current.srcObject !== streamRef.current) {
          videoRef.current.srcObject = streamRef.current
          await videoRef.current.play().catch(() => undefined)
        }
        return
      }
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      setStream(null)
    }
    const run = (async () => {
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
        streamFacing.current = facingMode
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
    })()
    pending.current = run
    try {
      await run
    } finally {
      pending.current = null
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

/** Draw the current frame, cropped to the chosen aspect ratio and zoom. */
export function grabFrame(video: HTMLVideoElement, aspect: 'original' | '4:3' | '16:9' | '1:1', mirror: boolean, quality = 0.96, zoom = 1): Promise<Blob | null> {
  const vw = video.videoWidth
  const vh = video.videoHeight
  if (!vw || !vh) return Promise.resolve(null)
  const canvas = cropCanvas(vw, vh, aspect, zoom)
  if (!canvas) return Promise.resolve(null)
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)
  ctx.imageSmoothingQuality = 'high'
  if (mirror) {
    ctx.translate(canvas.width, 0)
    ctx.scale(-1, 1)
  }
  ctx.drawImage(video, (vw - canvas.width) / 2, (vh - canvas.height) / 2, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality))
}

/**
 * The canvas for a crop: the aspect window, then the zoom window inside it. A
 * zoom above 1 is a crop of the frame, so it costs resolution — the honest way
 * to magnify when the camera reports no zoom of its own.
 */
function cropCanvas(vw: number, vh: number, aspect: 'original' | '4:3' | '16:9' | '1:1', zoom = 1): HTMLCanvasElement | null {
  const z = Math.max(1, zoom)
  const aw = Math.max(1, Math.round(vw / z))
  const ah = Math.max(1, Math.round(vh / z))
  const target = aspect === 'original' ? aw / ah : aspect === '1:1' ? 1 : aspect === '4:3' ? 4 / 3 : 16 / 9
  let cw = aw
  let ch = Math.round(aw / target)
  if (ch > ah) {
    ch = ah
    cw = Math.round(ah * target)
  }
  if (!cw || !ch) return null
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  return canvas
}

/** The slice of ImageCapture this app uses (not in the DOM typings). */
interface ImageCaptureLike {
  takePhoto: (options?: { imageWidth?: number; imageHeight?: number }) => Promise<Blob>
  getPhotoCapabilities?: () => Promise<{ imageWidth?: { max?: number }; imageHeight?: { max?: number } }>
}
type ImageCaptureCtor = new (track: MediaStreamTrack) => ImageCaptureLike

/**
 * Ask the browser for a real still. ImageCapture.takePhoto() triggers the
 * camera's own photo path, so the frame keeps the sensor's resolution instead
 * of the much smaller video one. Returns null whenever the API is missing or
 * throws, which is the signal to fall back to a canvas copy.
 */
async function takePhotoNative(
  track: MediaStreamTrack,
  aspect: 'original' | '4:3' | '16:9' | '1:1',
  quality: number,
  zoom: number,
): Promise<Blob | null> {
  const Ctor = (globalThis as { ImageCapture?: ImageCaptureCtor }).ImageCapture
  if (!Ctor) return null
  try {
    const capture = new Ctor(track)
    let caps: { imageWidth?: { max?: number }; imageHeight?: { max?: number } } | null = null
    try {
      caps = (await capture.getPhotoCapabilities?.()) ?? null
    } catch {
      caps = null
    }
    const maxW = caps?.imageWidth?.max
    const maxH = caps?.imageHeight?.max
    const blob = await capture.takePhoto(maxW && maxH ? { imageWidth: maxW, imageHeight: maxH } : undefined)
    if (!blob?.size) return null
    return (await cropStill(blob, aspect, quality, zoom)) ?? blob
  } catch {
    return null
  }
}

/** Crop a full-size still to the chosen aspect ratio and zoom, keeping its resolution. */
async function cropStill(blob: Blob, aspect: 'original' | '4:3' | '16:9' | '1:1', quality: number, zoom = 1): Promise<Blob | null> {
  const bitmap = await createImageBitmap(blob)
  const canvas = cropCanvas(bitmap.width, bitmap.height, aspect, zoom)
  if (!canvas) {
    bitmap.close()
    return null
  }
  if (canvas.width === bitmap.width && canvas.height === bitmap.height) {
    bitmap.close()
    return blob
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    return null
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (bitmap.width - canvas.width) / 2, (bitmap.height - canvas.height) / 2, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality))
}

/**
 * A still for the library: the sensor path when it genuinely works, the video
 * frame otherwise. `native` says which one happened, so the UI can be honest.
 */
export async function takePhoto(
  video: HTMLVideoElement,
  track: MediaStreamTrack | null,
  aspect: 'original' | '4:3' | '16:9' | '1:1',
  mirror: boolean,
  quality: number,
  zoom = 1,
): Promise<{ blob: Blob; native: boolean } | null> {
  const nativeStill = track ? await takePhotoNative(track, aspect, quality, zoom) : null
  if (nativeStill) return { blob: nativeStill, native: true }
  const frame = await grabFrame(video, aspect, mirror, quality, zoom)
  return frame ? { blob: frame, native: false } : null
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
