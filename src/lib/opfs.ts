/**
 * Origin Private File System media storage.
 *
 * Files are written to <opfs>/dutylens/media/<shard>/<id>.<ext> and are treated
 * as authoritative. IndexedDB only ever holds pointers and metadata, so a lost
 * database record never destroys an original file.
 */
const ROOT = 'dutylens'
const MEDIA_DIR = 'media'
const THUMB_DIR = 'thumbs'

/** Iteration over directory handles is in the modern typing but not the legacy one. */
type IterableDir = FileSystemDirectoryHandle & {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
}

export function opfsSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.storage && 'getDirectory' in navigator.storage
}

async function dir(parts: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
  if (!opfsSupported()) throw new Error('This browser has no Origin Private File System.')
  let handle = await navigator.storage.getDirectory()
  for (const part of [ROOT, ...parts]) {
    handle = await handle.getDirectoryHandle(part, create ? { create: true } : {})
  }
  return handle
}

function shard(id: string): string {
  return id.slice(0, 2)
}

export async function writeMedia(id: string, ext: string, data: Blob): Promise<void> {
  const target = await dir([MEDIA_DIR, shard(id)], true)
  const handle = await target.getFileHandle(`${id}.${ext}`, { create: true })
  const writable = await handle.createWritable()
  await writable.write(data)
  // finalise: the write is only durable once closed
  await writable.close()
}

export async function readMedia(id: string, ext: string): Promise<File> {
  const target = await dir([MEDIA_DIR, shard(id)], false)
  const handle = await target.getFileHandle(`${id}.${ext}`)
  return handle.getFile()
}

export async function deleteMedia(id: string, ext: string): Promise<void> {
  try {
    const target = await dir([MEDIA_DIR, shard(id)], false)
    await target.removeEntry(`${id}.${ext}`)
  } catch {
    /* already gone */
  }
}

export async function mediaExists(id: string, ext: string): Promise<boolean> {
  try {
    const target = await dir([MEDIA_DIR, shard(id)], false)
    await target.getFileHandle(`${id}.${ext}`)
    return true
  } catch {
    return false
  }
}

/** Every media file on disk as { id, ext, size }. */
export async function listMediaFiles(): Promise<{ id: string; ext: string; size: number; lastModified: number }[]> {
  if (!opfsSupported()) return []
  const out: { id: string; ext: string; size: number; lastModified: number }[] = []
  try {
    const media = (await dir([MEDIA_DIR], false)) as IterableDir
    for await (const [, handle] of media.entries()) {
      if (handle.kind !== 'directory') continue
      for await (const [file, fh] of (handle as IterableDir).entries()) {
        if (fh.kind !== 'file') continue
        const dot = file.lastIndexOf('.')
        const id = dot > 0 ? file.slice(0, dot) : file
        const ext = dot > 0 ? file.slice(dot + 1) : 'bin'
        try {
          const f = await (fh as FileSystemFileHandle).getFile()
          out.push({ id, ext, size: f.size, lastModified: f.lastModified })
        } catch {
          out.push({ id, ext, size: 0, lastModified: 0 })
        }
      }
    }
  } catch {
    /* no media folder yet */
  }
  return out
}

export async function writeThumb(id: string, blob: Blob): Promise<void> {
  const target = await dir([THUMB_DIR], true)
  const handle = await target.getFileHandle(`${id}.jpg`, { create: true })
  const w = await handle.createWritable()
  await w.write(blob)
  await w.close()
}

export async function readThumb(id: string): Promise<Blob | null> {
  try {
    const target = await dir([THUMB_DIR], false)
    const handle = await target.getFileHandle(`${id}.jpg`)
    return await handle.getFile()
  } catch {
    return null
  }
}

export async function deleteThumb(id: string): Promise<void> {
  try {
    const target = await dir([THUMB_DIR], false)
    await target.removeEntry(`${id}.jpg`)
  } catch {
    /* none */
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number }> {
  try {
    const est = await navigator.storage.estimate()
    return { usage: est.usage ?? 0, quota: est.quota ?? 0 }
  } catch {
    return { usage: 0, quota: 0 }
  }
}

export async function persistentStatus(): Promise<'granted' | 'denied' | 'unknown'> {
  try {
    if (!navigator.storage?.persisted) return 'unknown'
    if (await navigator.storage.persisted()) return 'granted'
    return 'denied'
  } catch {
    return 'unknown'
  }
}

export async function requestPersistent(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false
    return await navigator.storage.persist()
  } catch {
    return false
  }
}
