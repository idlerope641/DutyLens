import type { ExifMeta } from './types'

/** Marker bytes that identify a real photo/video container. */
export function sniff(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null
  const at = (o: number, s: number[]) => s.every((b, i) => bytes[o + i] === b)
  if (at(0, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (at(0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png'
  if (at(4, [0x66, 0x74, 0x79, 0x70]) && at(8, [0x68, 0x65, 0x69, 0x63])) return 'image/heic'
  // Hero photos are HEIF with a 'mif2' brand, which used to fall through and be
  // recorded as mp4.
  if (at(4, [0x66, 0x74, 0x79, 0x70]) && (at(8, [0x6d, 0x69, 0x66, 0x31]) || at(8, [0x6d, 0x69, 0x66, 0x32]) || at(8, [0x6d, 0x73, 0x66, 0x31]))) return 'image/heif'
  if (at(4, [0x6d, 0x70, 0x34, 0x32]) || at(4, [0x69, 0x73, 0x6f, 0x6d]) || at(4, [0x71, 0x74, 0x20, 0x20])) return 'video/mp4'
  if (at(4, [0x77, 0x65, 0x62, 0x6d])) return 'video/webm'
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return 'image/gif'
  return null
}

export function extFor(mime: string): string {
  if (mime.includes('jpeg')) return 'jpg'
  if (mime.includes('png')) return 'png'
  if (mime.includes('heic')) return 'heic'
  if (mime.includes('heif')) return 'heif'
  if (mime.includes('webm')) return 'webm'
  if (mime.includes('quicktime')) return 'mov'
  if (mime.includes('mp4')) return 'mp4'
  return 'bin'
}

export function mimeFor(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'heic':
      return 'image/heic'
    case 'heif':
      return 'image/heif'
    case 'webm':
      return 'video/webm'
    case 'mov':
      return 'video/quicktime'
    case 'mp4':
      return 'video/mp4'
    default:
      return 'application/octet-stream'
  }
}

export function isVideoMime(mime: string): boolean {
  return mime.startsWith('video/')
}

/** iOS or iPadOS, including iPad Safari that claims to be a Mac. */
export function isIOS(): boolean {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

/** Minimal, read-only EXIF scan (APP1) — never invents values. */
export async function readExif(blob: Blob): Promise<ExifMeta> {
  const empty: ExifMeta = { fromExif: false }
  try {
    if (!blob.type.includes('jpeg') && blob.type !== '') return empty
    const buf = new DataView(await blob.slice(0, 128 * 1024).arrayBuffer())
    if (buf.byteLength < 4 || buf.getUint8(0) !== 0xff || buf.getUint8(1) !== 0xd8) return empty

    let offset = 2
    while (offset + 4 < buf.byteLength) {
      if (buf.getUint8(offset) !== 0xff) return empty
      const marker = buf.getUint8(offset + 1)
      const size = buf.getUint16(offset + 2)
      if (marker === 0xe1) {
        const start = offset + 4
        const head = String.fromCharCode(buf.getUint8(start), buf.getUint8(start + 1), buf.getUint8(start + 2), buf.getUint8(start + 3))
        if (head !== 'Exif') return empty
        return parseTiff(buf, start + 6)
      }
      offset += 2 + size
    }
    return empty
  } catch {
    return empty
  }
}

function parseTiff(v: DataView, base: number): ExifMeta {
  const meta: ExifMeta = { fromExif: false }
  try {
    const le = v.getUint16(base) === 0x4949
    const tag = (o: number) => (le ? v.getUint16(o, true) : v.getUint16(o, false))
    const long = (o: number) => (le ? v.getUint32(o, true) : v.getUint32(o, false))
    const ifd0 = base + long(base + 4)
    const readIfd = (ifd: number, target: ExifMeta | null) => {
      const count = tag(ifd)
      for (let i = 0; i < count && i < 128; i++) {
        const entry = ifd + 2 + i * 12
        const id = tag(entry)
        const type = tag(entry + 2)
        const num = long(entry + 4)
        const val = entry + 8
        const str = (len: number) => {
          let out = ''
          for (let k = 0; k < len; k++) {
            const c = v.getUint8(val + k)
            if (c === 0) break
            out += String.fromCharCode(c)
          }
          return out.trim()
        }
        const rational = () => {
          const n = long(val)
          const d = long(val + 4)
          return d ? n / d : 0
        }
        void num
        if (type === 2 && target) {
          if (id === 0x010f) target.make = str(32)
          if (id === 0x0110) target.model = str(32)
        }
        if (id === 0x0112 && target) target.orientation = v.getUint16(val, le)
        if (id === 0x8769 && target) {
          const sub = base + long(val)
          readIfd(sub, target)
        }
        if (target && target !== meta) {
          if (id === 0x829d) target.fNumber = rational()
          if (id === 0x829a) target.exposureTime = rational()
          if (id === 0x8827) target.iso = v.getUint16(val, le)
          if (id === 0x920a) target.focalLength = rational()
          if (id === 0xa434) target.lens = str(32)
        }
      }
    }
    readIfd(ifd0, meta)
    meta.fromExif = !!(meta.make || meta.model || meta.lens || meta.iso)
    return meta
  } catch {
    return meta
  }
}

export function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      resolve({ width: 0, height: 0 })
      URL.revokeObjectURL(url)
    }
    img.src = url
  })
}

export async function thumbnail(blob: Blob, max = 360): Promise<Blob | null> {
  try {
    const bitmap = await decodeForThumb(blob)
    const scale = Math.min(max / bitmap.width, max / bitmap.height, 1)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82))
  } catch {
    return null
  }
}

/** Decode a photo, falling back to an <img> for formats createImageBitmap skips (e.g. HEIC). */
async function decodeForThumb(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob)
  } catch {
    const url = URL.createObjectURL(blob)
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error('decode failed'))
        el.src = url
      })
      return await createImageBitmap(img)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

export function humanBytes(bytes: number): string {
  if (!isFinite(bytes) || bytes <= 0) return '0 MB'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

/** Full written date, as the Library head shows it: "December 22, 2026". */
export function fmtLongDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

export function fmtDay(ms: number): string {
  const d = new Date(ms)
  const today = new Date()
  const yest = new Date()
  yest.setDate(today.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  if (same(d, today)) return 'Today'
  if (same(d, yest)) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

export function fmtDateTime(ms: number): string {
  return `${fmtDay(ms)} · ${fmtTime(ms)}`
}
