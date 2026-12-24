/** Read a stored (uncompressed or deflate) zip in the browser. */
export async function unzip(file: Blob): Promise<{ name: string; blob: Blob }[]> {
  const buf = new Uint8Array(await file.arrayBuffer())
  const dv = new DataView(buf.buffer)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66_000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('This file is not a readable zip archive.')
  const count = dv.getUint16(eocd + 10, true)
  let ptr = dv.getUint32(eocd + 16, true)
  const out: { name: string; blob: Blob }[] = []

  for (let i = 0; i < count; i++) {
    if (dv.getUint32(ptr, true) !== 0x02014b50) throw new Error('The archive index is damaged.')
    const method = dv.getUint16(ptr + 10, true)
    const crc = dv.getUint32(ptr + 16, true)
    const compSize = dv.getUint32(ptr + 20, true)
    const size = dv.getUint32(ptr + 24, true)
    const nameLen = dv.getUint16(ptr + 28, true)
    const extraLen = dv.getUint16(ptr + 30, true)
    const commentLen = dv.getUint16(ptr + 32, true)
    const local = dv.getUint32(ptr + 42, true)
    const name = new TextDecoder().decode(buf.subarray(ptr + 46, ptr + 46 + nameLen))
    ptr += 46 + nameLen + extraLen + commentLen

    if (name.endsWith('/')) continue
    const lNameLen = dv.getUint16(local + 26, true)
    const lExtraLen = dv.getUint16(local + 28, true)
    const start = local + 30 + lNameLen + lExtraLen
    const data = buf.subarray(start, start + compSize)

    let bytes: Uint8Array
    if (method === 0) bytes = data
    else if (method === 8) bytes = await inflateRaw(data)
    else throw new Error(`Unsupported zip compression (${method}).`)

    if (crc && crc32(bytes) !== crc) throw new Error(`Checksum mismatch inside the archive for ${name}.`)
    if (size && bytes.length !== size && method === 0) throw new Error(`Size mismatch for ${name}.`)
    out.push({ name, blob: new Blob([bytes as BlobPart]) })
  }
  return out
}

function crc32(bytes: Uint8Array): number {
  let table = cached
  if (!table) {
    table = cached = new Uint32Array(256)
    for (let i = 0; i < 256; i++) {
      let c = i
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[i] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}
let cached: Uint32Array | null = null

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw')
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
