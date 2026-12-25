// Generates the PNG app icons with no dependencies: a rounded blue tile with a
// magnifier and a scan line, matching the SVG. Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

const OUT = new URL('../public/icons/', import.meta.url)
// A supplied icon-source.png wins: the procedural drawing below is only a
// fallback for when there is no artwork.
import { existsSync, copyFileSync } from 'node:fs'
if (existsSync(new URL('icon-source.png', OUT))) {
  for (const size of [180, 192, 512]) {
    copyFileSync(new URL('icon-source.png', OUT), new URL(`icon-${size}.png`, OUT))
    console.log(`kept icon-${size}.png from icon-source.png`)
  }
  copyFileSync(new URL('icon-source.png', OUT), new URL('icon-maskable-512.png', OUT))
  process.exit(0)
}
mkdirSync(OUT, { recursive: true })

const crcTable = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = (c >>> 8) ^ crcTable[(c ^ b) & 0xff]
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function png(size, paint, maskable) {
  const px = new Float32Array(size * size * 4)
  const S = size / 512
  const radius = maskable ? 0 : 112 * S
  const ring = 104 * S
  const cx = 228 * S
  const cy = 228 * S
  const ringW = 26 * S
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      // outside the rounded tile?
      const dx = Math.max(radius - x, 0, x - (size - radius))
      const dy = Math.max(radius - y, 0, y - (size - radius))
      const inside = dx * dx + dy * dy <= radius * radius || radius === 0
      if (!inside) continue
      paint(x, y, i, px, { S, cx, cy, ring, ringW })
    }
  }
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 4
      const d = y * (size * 4 + 1) + 1 + x * 4
      raw[d] = px[s]
      raw[d + 1] = px[s + 1]
      raw[d + 2] = px[s + 2]
      raw[d + 3] = px[s + 3]
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const dark = { r: 0x12, g: 0x3a, b: 0x86 }
const light = { r: 0x3d, g: 0x8b, b: 0xff }
const white = { r: 255, g: 255, b: 255 }

function paint(x, y, i, px, g) {
  const t = Math.min(1, Math.max(0, (x + y) / (1024 * g.S)))
  px[i] = light.r + (dark.r - light.r) * t
  px[i + 1] = light.g + (dark.g - light.g) * t
  px[i + 2] = light.b + (dark.b - light.b) * t
  px[i + 3] = 255

  const dist = Math.hypot(x - g.cx, y - g.cy)
  const aa = 1.1
  let cover = 0
  if (Math.abs(dist - g.ring) < g.ringW / 2) cover = 1
  else if (Math.abs(dist - g.ring) < g.ringW / 2 + aa) cover = 0.5
  // handle
  const hx = x - (g.cx + 77 * g.S)
  const hy = y - (g.cy + 77 * g.S)
  const along = hx * 0.7071 + hy * 0.7071
  const across = Math.abs(hx * -0.7071 + hy * 0.7071)
  if (along > -6 * g.S && along < 90 * g.S && across < 15 * g.S) cover = 1
  // scan line through the lens
  if (Math.abs(y - g.cy) < 9 * g.S && Math.abs(x - g.cx) < 78 * g.S) cover = 0.85
  // solid centre dot
  if (dist < 34 * g.S) cover = 1

  if (cover > 0) {
    px[i] = px[i] + (white.r - px[i]) * cover
    px[i + 1] = px[i + 1] + (white.g - px[i + 1]) * cover
    px[i + 2] = px[i + 2] + (white.b - px[i + 2]) * cover
  }
}

for (const [size, name, maskable] of [
  [192, 'icon-192.png', false],
  [512, 'icon-512.png', false],
  [512, 'icon-maskable-512.png', true],
  [180, 'icon-180.png', false],
]) {
  writeFileSync(new URL(name, OUT), png(size, paint, maskable))
  console.log('wrote', name)
}
