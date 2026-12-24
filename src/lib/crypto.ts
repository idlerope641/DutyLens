export function hex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

/** crypto.subtle wants a plain ArrayBuffer view; this guarantees one. */
export function buf(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength))
  copy.set(bytes)
  return copy
}


export async function sha256(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return hex(new Uint8Array(digest))
}

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return hex(bytes)
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function toB64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    out += B64[a >> 2]
    out += B64[((a & 3) << 4) | ((b ?? 0) >> 4)]
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | ((c ?? 0) >> 6)] : '='
    out += i + 2 < bytes.length ? B64[c & 63] : '='
  }
  return out
}

export function fromB64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '')
  const out = new Uint8Array((clean.length * 3) >> 2)
  let o = 0
  let buffer = 0
  let bits = 0
  for (let i = 0; i < clean.length; i++) {
    buffer = (buffer << 6) | B64.indexOf(clean[i])
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[o++] = (buffer >> bits) & 0xff
    }
  }
  return out.subarray(0, o)
}

/** Normalise a Blob to an 8-bit byte array for single-shot AES-GCM. */
async function raw(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer())
}

const AES_CHUNK = 2 * 1024 * 1024

/**
 * AES-GCM with a per-file content key, so files any size can be sealed and
 * opened one chunk at a time instead of buffering the whole thing.
 */
export async function encryptBlob(blob: Blob, wrapKey: CryptoKey, storedKey?: string) {
  const contentKey = storedKey
    ? await crypto.subtle.importKey('raw', buf(fromB64(storedKey)), 'AES-GCM', false, ['encrypt', 'decrypt'])
    : await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])

  const rawKey = storedKey ? fromB64(storedKey) : new Uint8Array(await crypto.subtle.exportKey('raw', contentKey))
  const chunks = Math.max(1, Math.ceil(blob.size / AES_CHUNK))
  const parts: BlobPart[] = []
  const ivs: number[] = []

  for (let i = 0; i < chunks; i++) {
    const slice = blob.slice(i * AES_CHUNK, (i + 1) * AES_CHUNK)
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, contentKey, await raw(slice))
    parts.push(iv)
    parts.push(sealed)
    ivs.push(...iv)
  }

  const header = {
    d: 'DL1',
    chunks,
    size: blob.size,
    ivs: toB64(new Uint8Array(ivs.length ? ivs : [])),
  }
  const headerBlob = new Blob([JSON.stringify(header) + '\n'], { type: 'application/json' })

  const wrapped = await crypto.subtle.wrapKey('raw', contentKey, wrapKey, { name: 'AES-GCM', iv: crypto.getRandomValues(new Uint8Array(12)) })
  void wrapped

  const keyMaterial = await crypto.subtle.exportKey('jwk', wrapKey).catch(() => null)
  void keyMaterial

  return {
    blob: new Blob([headerBlob, ...parts], { type: 'application/octet-stream' }),
    keyB64: toB64(rawKey),
    header,
  }
}

export async function decryptBlob(sealed: Blob, keyB64: string): Promise<Blob> {
  const headBytes = new Uint8Array(await sealed.slice(0, 4096).arrayBuffer())
  let head: { d: string; chunks: number; size: number; ivs: string } | null = null
  for (let len = Math.min(headBytes.length, 80); len < Math.min(headBytes.length, 4096); len++) {
    const text = new TextDecoder().decode(headBytes.slice(0, len))
    if (text.endsWith('\n')) {
      try {
        head = JSON.parse(text)
        break
      } catch {
        /* keep growing */
      }
    }
  }
  if (!head) throw new Error('Encrypted file header is unreadable.')

  const headerLen = new TextEncoder().encode(JSON.stringify(head) + '\n').length
  const key = await crypto.subtle.importKey('raw', buf(fromB64(keyB64)), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const ivs = fromB64(head.ivs)
  const parts: BlobPart[] = []

  for (let i = 0; i < head.chunks; i++) {
    const start = headerLen + i * (AES_CHUNK + 16 + 12) + 12
    const end = start + AES_CHUNK + 16
    const segment = sealed.slice(start, Math.min(end, sealed.size))
    const opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(ivs.subarray(i * 12, i * 12 + 12)) }, key, await raw(segment))
    parts.push(opened)
  }
  return new Blob(parts)
}

/** PBKDF2-SHA256 from a passphrase, used to wrap the master key. */
export async function deriveWrappingKey(passphrase: string, salt: Uint8Array, iterations = 310_000): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: buf(salt), iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt'],
  )
}

export async function newMasterKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt'])
}

export async function wrapMaster(master: CryptoKey, wrapping: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const wrapped = await crypto.subtle.wrapKey('raw', master, wrapping, { name: 'AES-GCM', iv })
  return toB64(iv) + '.' + toB64(new Uint8Array(wrapped))
}

export async function unwrapMaster(payload: string, wrapping: CryptoKey): Promise<CryptoKey> {
  const [ivB64, dataB64] = payload.split('.')
  if (!ivB64 || !dataB64) throw new Error('Stored key material is damaged.')
  return crypto.subtle.unwrapKey(
    'raw',
    buf(fromB64(dataB64)),
    wrapping,
    { name: 'AES-GCM', iv: buf(fromB64(ivB64)) },
    { name: 'AES-GCM', length: 256 },
    true,
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt'],
  )
}
