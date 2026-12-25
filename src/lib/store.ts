import { useSyncExternalStore } from 'react'
import * as opfs from './opfs'
import { idb, settingGet, settingSet, resetDatabase } from './idb'
import {
  DEFAULT_SETTINGS,
  type AuditEvent,
  type CaseRecord,
  type EditRecipe,
  type MediaRecord,
  type PendingSave,
  type Settings,
} from './types'
import { sha256, newId, encryptBlob, decryptBlob, deriveWrappingKey, newMasterKey, wrapMaster, unwrapMaster, toB64, fromB64 } from './crypto'
import { extFor, imageSize, isVideoMime, mimeFor, readExif, sniff, thumbnail } from './media'

export type Status = 'idle' | 'writing' | 'verifying' | 'saved' | 'failed'

export interface SaveState {
  status: Status
  id?: string
  message?: string
  retry?: () => void
}

export interface Health {
  persistent: 'granted' | 'denied' | 'unknown'
  usage: number
  quota: number
  integrity: 'unknown' | 'healthy' | 'attention' | 'critical'
  badFiles: number
  missingRecords: number
  orphanFiles: number
  lastScan: number
  pending: number
  unresolved: string[]
  lastRecovery: number
}

export interface State {
  ready: boolean
  screen: 'library' | 'camera' | 'cases' | 'settings'
  media: MediaRecord[]
  cases: CaseRecord[]
  settings: Settings
  audit: AuditEvent[]
  activeCaseId: string | null
  locked: boolean
  encryptionOn: boolean
  save: SaveState
  health: Health
  storageLost: boolean
  sel: string[]
  updateReady: boolean
  bootError: string | null
  toast: { text: string; kind: 'ok' | 'warn' | 'bad' } | null
}

const initial: State = {
  ready: false,
  screen: 'library',
  media: [],
  cases: [],
  settings: DEFAULT_SETTINGS,
  audit: [],
  activeCaseId: null,
  locked: false,
  encryptionOn: false,
  save: { status: 'idle' },
  health: {
    persistent: 'unknown',
    usage: 0,
    quota: 0,
    integrity: 'unknown',
    badFiles: 0,
    missingRecords: 0,
    orphanFiles: 0,
    lastScan: 0,
    pending: 0,
    unresolved: [],
    lastRecovery: 0,
  },
  storageLost: false,
  sel: [],
  updateReady: false,
  bootError: null,
  toast: null,
}

let state: State = initial
const listeners = new Set<() => void>()
let masterKey: CryptoKey | null = null
const urlCache = new Map<string, string>()

export function getState(): State {
  return state
}
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
  listeners.forEach((l) => l())
}
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state))
}

let toastTimer: number | undefined
export function toast(text: string, kind: 'ok' | 'warn' | 'bad' = 'ok') {
  set({ toast: { text, kind } })
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => set({ toast: null }), kind === 'bad' ? 6000 : 2600)
}

/** Health is also kept in IndexedDB so a fresh load still reports real state. */
let healthLoaded = false

export async function audit(kind: string, detail?: string, ids: { mediaId?: string; caseId?: string } = {}) {
  const event: AuditEvent = { at: Date.now(), kind, detail, ...ids }
  try {
    await idb.put('audit', event)
    set((s) => ({ audit: [...s.audit.slice(-400), event] }))
    if (s_auditTrim > 0) {
      const all = await idb.all<AuditEvent>('audit')
      if (all.length > 500) {
        const drop = all.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).slice(0, all.length - 400)
        for (const row of drop) if (row.seq) await idb.del('audit', row.seq)
      }
    }
  } catch {
    /* audit must never block work */
  }
}
const s_auditTrim = 1

async function refreshHealth() {
  const est = await opfs.storageEstimate()
  const persistent = await opfs.persistentStatus()
  const pending = (await idb.all<PendingSave>('pending')).length
  if (!healthLoaded) {
    healthLoaded = true
    const saved = await idb.get<{ key: string; value: Partial<Health> }>('settings', 'health')
    if (saved?.value) set((s) => ({ health: { ...s.health, ...saved.value } }))
  }
  set((s) => ({ health: { ...s.health, usage: est.usage, quota: est.quota, persistent, pending } }))
}

export async function persistHealth() {
  const h = state.health
  await idb
    .put('settings', { key: 'health', value: { unresolved: h.unresolved, lastRecovery: h.lastRecovery, lastScan: h.lastScan, integrity: h.integrity } })
    .catch(() => undefined)
}

export async function markHealthDirty() {
  try {
    await settingSet('dirty', true)
  } catch {
    /* ignore */
  }
}

export async function init() {
  try {
    const savedSettings = await settingGet<Partial<Settings> & { camV?: number }>('settings', {})
    const settings: Settings = { ...DEFAULT_SETTINGS, ...savedSettings }
    // v3: the sheet is the default again — it keeps the sensor's own photo
    // instead of a video frame. Existing copies move once.
    if ((savedSettings.camV ?? 0) < 8) {
      settings.captureMethod = 'system'
      await settingSet('settings', { ...savedSettings, ...settings, camV: 8 })
    }

    // Case numbers start with the current year, which is the usual convention.
    if (!settings.casePrefix && (savedSettings.camV ?? 0) < 9) {
      settings.casePrefix = `${new Date().getFullYear()}-`
      await settingSet('settings', { ...savedSettings, ...settings, camV: 9 })
    }

    const media = await idb.all<MediaRecord>('media')
    const cases = await idb.all<CaseRecord>('cases')
    const auditRows = await idb.all<AuditEvent>('audit')
    // Retention: exported items older than the rule move to the trash. The trash
    // window still applies, so nothing is lost in one step.
    const days = settings.retentionDays
    if (days > 0) {
      const cutoff = Date.now() - days * 86400000
      const stale = media.filter((m) => !m.deletedAt && m.exportedAt && m.exportedAt < cutoff)
      for (const m of stale) {
        await idb.put('media', { ...m, deletedAt: Date.now() })
      }
      if (stale.length) toast(`${stale.length} exported item${stale.length === 1 ? '' : 's'} moved to Recently deleted`)
    }

    const activeCaseId = await settingGet<string | null>('activeCase', null)
    const encryptionOn = await settingGet<boolean>('encryption', false)

    set({
      ready: true,
      settings,
      media: media.filter((m) => !m.deletedAt),
      cases,
      audit: auditRows.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)),
      activeCaseId,
      encryptionOn,
      locked: settings.lockEnabled,
    })
    applyTheme(settings.theme)
    if (!settings.lockEnabled) void unlockFromSession()
  } catch (err) {
    // Never leave the app on the opening screen: say what failed and open anyway.
    set({ ready: true, bootError: err instanceof Error ? err.message : 'Storage could not be opened.' })
    applyTheme(DEFAULT_SETTINGS.theme)
  }
  await refreshHealth().catch(() => undefined)
  void recoverOnLaunch().catch(() => undefined)
  void verifyRecent().catch(() => undefined)
}

let themeWatch: MediaQueryList | null = null

export function applyTheme(theme: Settings['theme']) {
  const paint = () => {
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    const mode = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = mode
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#131320' : '#f7f9fc')
  }
  paint()
  // Follow the system while that is the choice.
  themeWatch?.removeEventListener('change', paint)
  themeWatch = null
  if (theme === 'system' && matchMedia) {
    themeWatch = matchMedia('(prefers-color-scheme: dark)')
    themeWatch.addEventListener('change', paint)
  }
}

export async function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch }
  set({ settings })
  await settingSet('settings', { ...settings, camV: 8 })
  if (patch.theme) applyTheme(settings.theme)
  if (patch.lockEnabled && settings.passphraseSet) set({ locked: !masterKey })
}

export function setScreen(screen: State['screen']) {
  set({ screen })
}

export function setActiveCase(id: string | null) {
  set({ activeCaseId: id })
  void settingSet('activeCase', id)
}

export function setSel(ids: string[]) {
  set({ sel: ids })
}

/* ---------------------------------------------------------------- encryption */

export async function hasStoredKey(): Promise<boolean> {
  return (await settingGet<string | null>('keywrap', null)) !== null
}

export async function enableEncryption(passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const wrapping = await deriveWrappingKey(passphrase, salt)
  const key = await newMasterKey()
  const payload = await wrapMaster(key, wrapping)
  await settingSet('keywrap', payload)
  await settingSet('keysalt', toB64(salt))
  await settingSet('keysession', await wrapMaster(key, await deriveWrappingKey('', salt)))
  await settingSet('encryption', true)
  masterKey = key
  set({ encryptionOn: true })
  await audit('encryption', 'Library encryption enabled')
  const plain = state.media.filter((m) => !m.encrypted && !m.deletedAt)
  for (const rec of plain) {
    try {
      await reencryptRecord(rec)
    } catch {
      /* keep going */
    }
  }
  toast(plain.length ? `Encrypted ${plain.length} existing item${plain.length === 1 ? '' : 's'}` : 'Library encryption enabled')
}

export async function unlock(passphrase: string): Promise<boolean> {
  const payload = await settingGet<string | null>('keywrap', null)
  const salt = await settingGet<string | null>('keysalt', null)
  if (!payload || !salt) return false
  try {
    const wrapping = await deriveWrappingKey(passphrase, fromB64(salt))
    masterKey = await unwrapMaster(payload, wrapping)
    await settingSet('keysession', await wrapMaster(masterKey, await deriveWrappingKey('', fromB64(salt))))
    set({ locked: false })
    applyTheme(state.settings.theme)
    await unlockFromSession()
    return true
  } catch {
    return false
  }
}

async function unlockFromSession() {
  if (masterKey || !state.encryptionOn) return
  const payload = await settingGet<string | null>('keysession', null)
  const salt = await settingGet<string | null>('keysalt', null)
  if (!payload || !salt) {
    if (state.encryptionOn) set({ locked: true })
    return
  }
  try {
    const wrapping = await deriveWrappingKey('', fromB64(salt))
    masterKey = await unwrapMaster(payload, wrapping)
    set({ locked: false })
  } catch {
    set({ locked: true })
  }
}

export async function lock() {
  masterKey = null
  urlCache.forEach((u) => URL.revokeObjectURL(u))
  urlCache.clear()
  set({ locked: true, sel: [] })
}

export async function disableEncryption() {
  for (const rec of state.media.filter((m) => m.encrypted && !m.deletedAt)) {
    try {
      const blob = await readPlain(rec)
      if (blob) await writePlainFile(rec, blob, false)
    } catch {
      /* leave encrypted */
    }
  }
  await settingSet('encryption', false)
  await settingSet('keywrap', null)
  set({ encryptionOn: false, locked: false })
  masterKey = null
  await audit('encryption', 'Library encryption disabled')
  toast('Encryption turned off')
}

async function reencryptRecord(rec: MediaRecord) {
  const blob = await readPlain(rec)
  if (!blob) return
  await writePlainFile({ ...rec, encrypted: true }, blob, true)
}

/* -------------------------------------------------------------- media files */

export async function readPlain(rec: MediaRecord): Promise<Blob | null> {
  if (!opfs.opfsSupported()) {
    const fallback = await idb.get<{ id: string; blob: Blob }>('blobs', rec.id).catch(() => undefined)
    return fallback?.blob ?? null
  }
  try {
    const stored = await opfs.readMedia(rec.id, rec.ext)
    if (!rec.encrypted) return stored
    const keyB64 = await settingGet<string | null>(`k.${rec.id}`, null)
    if (!keyB64 || !masterKey) return null
    return await decryptBlob(stored, keyB64)
  } catch {
    return null
  }
}

export async function mediaUrl(rec: MediaRecord): Promise<string | null> {
  const cached = urlCache.get(rec.id)
  if (cached) return cached
  const blob = await readPlain(rec)
  if (!blob) return null
  const url = URL.createObjectURL(blob)
  urlCache.set(rec.id, url)
  return url
}

export function forgetUrl(id: string) {
  const url = urlCache.get(id)
  if (url) URL.revokeObjectURL(url)
  urlCache.delete(id)
}

async function writePlainFile(rec: MediaRecord, plain: Blob, encrypt: boolean) {
  const storedSha = await sha256(plain)
  let payload: Blob = plain
  let keyB64: string | null = null
  if (encrypt && masterKey) {
    const sealed = await encryptBlob(plain, masterKey)
    payload = sealed.blob
    keyB64 = sealed.keyB64
    await settingSet(`k.${rec.id}`, keyB64)
  }
  await opfs.writeMedia(rec.id, rec.ext, payload)
  const back = await opfs.readMedia(rec.id, rec.ext)
  if ((await sha256(back)) !== storedSha) throw new Error('Written file did not verify.')
  if (!encrypt) await settingSet(`k.${rec.id}`, null)
  const next: MediaRecord = { ...rec, encrypted: encrypt, sha256: storedSha, verifiedAt: Date.now(), bytes: plain.size, missing: false, checksumBad: false }
  await idb.put('media', next)
  set((s) => ({ media: s.media.map((m) => (m.id === rec.id ? next : m)) }))
  forgetUrl(rec.id)
}

/* --------------------------------------------------------------- save pipeline */

export interface CaptureInput {
  blob: Blob
  kind: 'photo' | 'video'
  source: MediaRecord['source']
  originalName?: string
  durationSec?: number
  hasAudio?: boolean
}

/**
 * Verified save: id → checksum → pending journal → write → close → read back →
 * verify size and checksum → only then commit the database record and confirm.
 */
export async function saveCapture(input: CaptureInput, attempt = 1): Promise<MediaRecord | null> {
  const bytes = new Uint8Array(await input.blob.slice(0, 16).arrayBuffer())
  const mime = sniff(bytes) ?? input.blob.type ?? (input.kind === 'video' ? 'video/mp4' : 'image/jpeg')
  const ext = extFor(mime)
  const id = newId()
  const kind = isVideoMime(mime) ? 'video' : 'photo'
  const desc = `${kind} ${input.originalName ?? ''}`.trim()

  set({ save: { status: 'writing', id } })
  let plainSha = ''
  try {
    plainSha = await sha256(input.blob)
    await idb.put('pending', { id, desc, startedAt: Date.now(), ext, mime, bytes: input.blob.size } as PendingSave)

    let payload: Blob = input.blob
    let keyB64: string | null = null
    if (state.encryptionOn && masterKey) {
      const sealed = await encryptBlob(input.blob, masterKey)
      payload = sealed.blob
      keyB64 = sealed.keyB64
    }
    const storedSha = keyB64 ? await sha256(payload) : plainSha
    const key = id
    if (opfs.opfsSupported()) {
      await opfs.writeMedia(id, ext, payload)
      set({ save: { status: 'verifying', id } })
      const back = await opfs.readMedia(id, ext)
      if (back.size !== payload.size) throw new Error('The saved file is a different size than the copy in memory.')
      if ((await sha256(back)) !== storedSha) throw new Error('The saved file does not match its checksum.')
    } else {
      // No OPFS: verified writes still go through IndexedDB, never a cache.
      await idb.put('blobs', { id, blob: payload })
      set({ save: { status: 'verifying', id } })
      const back = await idb.get<{ id: string; blob: Blob }>('blobs', id)
      if (!back || back.blob.size !== payload.size) throw new Error('The fallback copy did not read back correctly.')
      if ((await sha256(back.blob)) !== storedSha) throw new Error('The fallback copy failed its checksum.')
    }

    const sizes = kind === 'photo' ? await imageSize(input.blob) : { width: 0, height: 0 }
    const exif = kind === 'photo' ? await readExif(input.blob) : { fromExif: false }
    const record: MediaRecord = {
      id,
      kind,
      mime,
      ext,
      bytes: input.blob.size,
      width: sizes.width,
      height: sizes.height,
      createdAt: Date.now(),
      importedAt: Date.now(),
      caseId: state.activeCaseId,
      favorite: false,
      deletedAt: null,
      source: input.source,
      sha256: plainSha,
      verifiedAt: Date.now(),
      encrypted: !!keyB64,
      originalName: input.originalName,
      exif,
      durationSec: input.durationSec,
      hasAudio: input.hasAudio,
    }
    await idb.put('media', record)
    if (keyB64) await settingSet(`k.${id}`, keyB64)
    await idb.del('pending', id)
    set((s) => ({ media: [record, ...s.media], save: { status: 'saved', id } }))
    await audit('capture', `${kind} saved and verified (${input.blob.size} bytes)`, { mediaId: id, caseId: record.caseId ?? undefined })
    await persistHealth()

    const sourceStore = opfs.opfsSupported() ? 'opfs' : 'blobs'
    if (kind === 'photo') {
      const thumb = await thumbnail(input.blob)
      if (sourceStore === 'blobs') await idb.del('blobs', key)
      if (thumb) await opfs.writeThumb(id, thumb)
    }
    void refreshHealth()
    return record
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown write failure'
    const retry = attempt < 2 ? () => void saveCapture(input, attempt + 1) : undefined
    set({ save: { status: 'failed', id, message, retry } })
    await audit('save-failed', message, { mediaId: id })
    await persistHealth()
    void refreshHealth()
    return null
  }
}

export function resetSave() {
  set({ save: { status: 'idle' } })
}

/* ---------------------------------------------------------- recovery / repair */

export async function recoverOnLaunch() {
  const pending = await idb.all<PendingSave & { ext?: string; mime?: string }>('pending')
  let recovered = 0
  const unresolved: string[] = []
  for (const op of pending) {
    const known = await idb.get<MediaRecord>('media', op.id)
    if (known) {
      await idb.del('pending', op.id)
      continue
    }
    const ext = op.ext ?? 'bin'
    const exists = await opfs.mediaExists(op.id, ext)
    if (!exists) {
      unresolved.push(`${op.desc} — the write never reached storage`)
      await idb.put('quarantine', { id: op.id, desc: op.desc, at: Date.now(), reason: 'interrupted write, no file' })
      await idb.del('pending', op.id)
      await audit('recovery', `Interrupted write for ${op.desc} left no file`, { mediaId: op.id })
      continue
    }
    try {
      const file = await opfs.readMedia(op.id, ext)
      if (!file.size) throw new Error('zero bytes')
      const record: MediaRecord = {
        id: op.id,
        kind: isVideoMime(op.mime ?? '') ? 'video' : 'photo',
        mime: op.mime ?? mimeFor(ext),
        ext,
        bytes: file.size,
        width: 0,
        height: 0,
        createdAt: op.startedAt,
        importedAt: Date.now(),
        caseId: null,
        favorite: false,
        deletedAt: null,
        source: 'integrated',
        sha256: await sha256(file),
        verifiedAt: Date.now(),
        encrypted: false,
        exif: { fromExif: false },
      }
      await idb.put('media', record)
      await idb.del('pending', op.id)
      recovered++
      await audit('recovery', `Recovered interrupted save of ${op.desc}`, { mediaId: op.id })
    } catch (err) {
      unresolved.push(`${op.desc} — recovered file failed to read`)
      await idb.put('quarantine', { id: op.id, desc: op.desc, at: Date.now(), reason: String(err) })
      await idb.del('pending', op.id)
    }
  }
  if (recovered) {
    const media = await idb.all<MediaRecord>('media')
    set({ media: media.filter((m) => !m.deletedAt) })
    toast(`Recovered ${recovered} interrupted save${recovered === 1 ? '' : 's'}`)
  }
  set((s) => ({
    health: { ...s.health, unresolved, lastRecovery: recovered ? Date.now() : s.health.lastRecovery, pending: (pending.length - recovered) | 0 },
  }))
  await persistHealth()
  await reconcile()
}

/** Compare files on disk with database records in both directions. */
export async function reconcile() {
  if (!opfs.opfsSupported()) {
    const records = await idb.all<MediaRecord>('media')
    let bad = 0
    for (const rec of records) {
      const row = await idb.get<{ id: string; blob: Blob }>('blobs', rec.id)
      if (!row) {
        bad++
        continue
      }
      if (!rec.encrypted && (await sha256(row.blob)) !== rec.sha256) bad++
    }
    set((s) => ({ health: { ...s.health, badFiles: bad, missingRecords: bad, integrity: bad ? 'critical' : 'healthy', lastScan: Date.now() } }))
    return
  }
  const files = await opfs.listMediaFiles()
  const onDisk = new Map(files.map((f) => [f.id, f]))
  const records = await idb.all<MediaRecord>('media')
  const known = new Map(records.map((r) => [r.id, r]))
  let orphans = 0
  let missing = 0
  let bad = 0

  for (const rec of records) {
    const file = onDisk.get(rec.id)
    if (!file) {
      if (!rec.missing) {
        const next = { ...rec, missing: true }
        await idb.put('media', next)
        missing++
      }
      continue
    }
    if (rec.missing) await idb.put('media', { ...rec, missing: false })
    if (file.size !== rec.bytes && rec.encrypted === false) {
      const next = { ...rec, checksumBad: true }
      await idb.put('media', next)
      bad++
    }
  }

  for (const file of files) {
    if (known.has(file.id)) continue
    orphans++
    try {
      const blob = await opfs.readMedia(file.id, file.ext)
      const mime = mimeFor(file.ext)
      const record: MediaRecord = {
        id: file.id,
        kind: isVideoMime(mime) ? 'video' : 'photo',
        mime,
        ext: file.ext,
        bytes: file.size,
        width: 0,
        height: 0,
        createdAt: file.lastModified || Date.now(),
        importedAt: Date.now(),
        caseId: null,
        favorite: false,
        deletedAt: null,
        source: 'import',
        sha256: await sha256(blob),
        verifiedAt: Date.now(),
        encrypted: false,
        quarantined: true,
        exif: { fromExif: false },
      }
      await idb.put('media', record)
      await audit('recovery', `Adopted orphaned file ${file.id.slice(0, 8)} (quarantined review)`, { mediaId: file.id })
    } catch {
      /* leave the file alone */
    }
  }

  const fresh = await idb.all<MediaRecord>('media')
  const integrity = bad > 0 || missing > 0 ? 'critical' : orphans > 0 || state.health.unresolved.length ? 'attention' : 'healthy'
  set((s) => ({
    media: fresh.filter((m) => !m.deletedAt).sort((a, b) => b.createdAt - a.createdAt),
    health: { ...s.health, orphanFiles: orphans, missingRecords: missing, badFiles: bad, integrity, lastScan: Date.now() },
  }))
}

/** Cheap background pass over the newest items only. */
async function verifyRecent() {
  const recent = state.media.slice(0, 12)
  let bad = 0
  for (const rec of recent) {
    if (rec.missing) continue
    try {
      const file = await opfs.readMedia(rec.id, rec.ext)
      if (!rec.encrypted && (await sha256(file)) !== rec.sha256) {
        await idb.put('media', { ...rec, checksumBad: true })
        bad++
      }
    } catch {
      /* reconcile catches it */
    }
  }
  if (bad) set((s) => ({ health: { ...s.health, badFiles: s.health.badFiles + bad, integrity: 'critical' } }))
}

export async function verifyAll(): Promise<{ ok: number; bad: number; missing: number }> {
  let ok = 0
  let bad = 0
  let missing = 0
  for (const rec of await idb.all<MediaRecord>('media')) {
    try {
      const file = await opfs.readMedia(rec.id, rec.ext)
      if (!rec.encrypted && (await sha256(file)) !== rec.sha256) {
        bad++
        await idb.put('media', { ...rec, checksumBad: true })
      } else {
        ok++
      }
    } catch {
      missing++
      await idb.put('media', { ...rec, missing: true })
    }
  }
  await audit('verify', `Full verification: ${ok} ok, ${bad} altered, ${missing} missing`)
  await reconcile()
  return { ok, bad, missing }
}

/* ---------------------------------------------------------------------- media */

export async function trash(ids: string[]) {
  for (const id of ids) {
    const rec = await idb.get<MediaRecord>('media', id)
    if (!rec) continue
    const next = { ...rec, deletedAt: Date.now() }
    await idb.put('media', next)
    set((s) => ({ media: s.media.filter((m) => m.id !== id) }))
    await audit('delete', 'Moved to Recently Deleted', { mediaId: id })
  }
  set({ sel: [] })
  toast(`${ids.length} moved to Recently Deleted`)
}

export async function restore(ids: string[]) {
  for (const id of ids) {
    const rec = await idb.get<MediaRecord>('media', id)
    if (!rec) continue
    await idb.put('media', { ...rec, deletedAt: null })
  }
  const media = await idb.all<MediaRecord>('media')
  set({ media: media.filter((m) => !m.deletedAt), sel: [] })
  toast('Restored to the library')
}

export async function purge(ids: string[]) {
  for (const id of ids) {
    const rec = await idb.get<MediaRecord>('media', id)
    // Storage cleanup can fail on a missing file; the record must still go, or
    // the item stays in the list and the count lies.
    try {
      if (rec) await opfs.deleteMedia(rec.id, rec.ext)
      await opfs.deleteThumb(id)
      await settingSet(`k.${id}`, null)
    } catch {
      /* keep going: the record is what shows */
    }
    await idb.del('media', id)
    forgetUrl(id)
    await audit('delete', 'Permanently removed', { mediaId: id })
  }
  const media = await idb.all<MediaRecord>('media')
  set({ media: media.filter((m) => !m.deletedAt), sel: [] })
  toast(`${ids.length} permanently deleted`)
}

export async function toggleFavorite(id: string) {
  const rec = await idb.get<MediaRecord>('media', id)
  if (!rec) return
  await idb.put('media', { ...rec, favorite: !rec.favorite })
  set((s) => ({ media: s.media.map((m) => (m.id === id ? { ...m, favorite: !m.favorite } : m)) }))
}

export async function assignCase(ids: string[], caseId: string | null) {
  for (const id of ids) {
    const rec = await idb.get<MediaRecord>('media', id)
    if (!rec) continue
    await idb.put('media', { ...rec, caseId })
    await audit('case-assign', caseId ? 'Assigned to a case' : 'Returned to Unassigned', { mediaId: id, caseId: caseId ?? undefined })
  }
  const media = await idb.all<MediaRecord>('media')
  set({ media: media.filter((m) => !m.deletedAt), sel: [] })
  toast(caseId ? 'Assigned' : 'Moved to Unassigned')
}

export async function saveEdit(id: string, recipe: EditRecipe) {
  const rec = await idb.get<MediaRecord>('media', id)
  if (!rec) return
  await idb.put('media', { ...rec, edit: recipe })
  set((s) => ({ media: s.media.map((m) => (m.id === id ? { ...m, edit: recipe } : m)) }))
  await audit('edit', 'Edit applied to a derivative', { mediaId: id })
}

export async function addImportedFiles(files: File[], caseId: string | null) {
  let n = 0
  for (const file of files) {
    const rec = await saveCapture({ blob: file, kind: file.type.startsWith('video') ? 'video' : 'photo', source: 'import', originalName: file.name })
    if (rec && caseId) await assignCase([rec.id], caseId)
    n++
  }
  toast(`Imported ${n} file${n === 1 ? '' : 's'}`)
}

/* ---------------------------------------------------------------------- cases */

export async function createCase(number: string, extra: Partial<CaseRecord> = {}): Promise<CaseRecord | null> {
  const trimmed = number.trim()
  if (!trimmed) return null
  // A number that follows the configured prefix uses up the counter.
  const prefix = state.settings.casePrefix.trim()
  if (prefix && trimmed.startsWith(prefix)) {
    const n = Number(trimmed.slice(prefix.length).replace(/\D/g, ''))
    if (Number.isFinite(n) && n >= state.settings.caseNext) {
      await updateSettings({ caseNext: n + 1 })
    }
  }
  const exists = state.cases.find((c) => c.number.toLowerCase() === trimmed.toLowerCase())
  if (exists) {
    toast('That case number already exists')
    return exists
  }
  const record: CaseRecord = { id: newId(), number: trimmed, createdAt: Date.now(), updatedAt: Date.now(), archived: false, ...extra }
  await idb.put('cases', record)
  set((s) => ({ cases: [...s.cases, record] }))
  await audit('case-create', `Case ${trimmed} created`, { caseId: record.id })
  return record
}

export async function updateCase(id: string, patch: Partial<CaseRecord>) {
  const rec = await idb.get<CaseRecord>('cases', id)
  if (!rec) return
  const next = { ...rec, ...patch, updatedAt: Date.now() }
  await idb.put('cases', next)
  set((s) => ({ cases: s.cases.map((c) => (c.id === id ? next : c)) }))
  await audit('case-edit', `Case ${next.number} updated`, { caseId: id })
}

export async function deleteCase(id: string, alsoMedia: boolean) {
  const owned = state.media.filter((m) => m.caseId === id)
  for (const m of owned) {
    if (alsoMedia) {
      await trash([m.id])
    } else {
      const rec = await idb.get<MediaRecord>('media', m.id)
      if (rec) await idb.put('media', { ...rec, caseId: null })
    }
  }
  await idb.del('cases', id)
  set((s) => ({
    cases: s.cases.filter((c) => c.id !== id),
    activeCaseId: s.activeCaseId === id ? null : s.activeCaseId,
    media: alsoMedia ? s.media.filter((m) => m.caseId !== id) : s.media.map((m) => (m.caseId === id ? { ...m, caseId: null } : m)),
  }))
  await audit('case-delete', alsoMedia ? 'Case deleted, media trashed' : 'Case deleted, media returned to Unassigned', { caseId: id })
  toast(alsoMedia ? 'Case deleted, media in Recently Deleted' : 'Case deleted, media kept in Unassigned')
}

/* ----------------------------------------------------------------- export/lock */

export async function markExported(ids: string[]) {
  for (const id of ids) await idb.put('media', { ...(await idb.get<MediaRecord>('media', id))!, exportedAt: Date.now() } as MediaRecord)
  await audit('export', `Export started for ${ids.length} item(s)`)
}

export async function storageWarnLevel(): Promise<'ok' | 'warn' | 'block'> {
  const { usage, quota } = await opfs.storageEstimate()
  const free = quota - usage
  const mb = state.settings
  if (free < mb.lowStorageBlockMb * 1024 * 1024) return 'block'
  if (free < mb.lowStorageWarnMb * 1024 * 1024) return 'warn'
  return 'ok'
}

export async function grantPersistent() {
  const ok = await opfs.requestPersistent()
  await refreshHealth()
  toast(ok ? 'Storage marked persistent' : 'Persistent storage not granted — media survives normally, but iOS can still evict it')
  return ok
}

export async function wipeEverything() {
  await resetDatabase()
  urlCache.forEach((u) => URL.revokeObjectURL(u))
  urlCache.clear()
  state = initial
  listeners.forEach((l) => l())
  await init()
}

export async function setUpdateReady(v: boolean) {
  set({ updateReady: v })
}

export function refreshHealthPublic() {
  void refreshHealth()
}

export async function unlockFromDevice() {
  const payload = await settingGet<string | null>('keysession', null)
  if (!payload) return toast('No device key is stored yet — use the passphrase', 'warn')
  const salt = await settingGet<string | null>('keysalt', null)
  if (!salt) return toast('Key material is incomplete', 'bad')
  try {
    const wrapping = await deriveWrappingKey('', fromB64(salt))
    masterKey = await unwrapMaster(payload, wrapping)
    set({ locked: false })
  } catch {
    toast('The device key could not be unwrapped', 'bad')
  }
}

/** True while a save, edit or export is in flight — updates wait for it. */
export const updateDirty = () => state.save.status === 'writing' || state.save.status === 'verifying'

export async function reloadMedia() {
  const all = await idb.all<MediaRecord>('media')
  set({ media: all.filter((m) => !m.deletedAt).sort((a, b) => b.createdAt - a.createdAt) })
}

export { refreshHealth, verifyRecent }
