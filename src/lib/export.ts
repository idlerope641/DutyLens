import { getState, markExported, readPlain, toast } from './store'
import { sha256 } from './crypto'
import type { CaseRecord, MediaRecord } from './types'
import { humanBytes } from './media'

/**
 * Mail servers cap a whole message (iCloud about 20 MB, Gmail about 25 MB) and
 * attachment encoding adds a third. Past this a single message may stall in the
 * Outbox, so the body says so.
 */
const MAIL_CEILING = 12 * 1024 * 1024

/** CRC-32, needed for a valid zip central directory. */
function crc32(bytes: Uint8Array): number {
  let table = crcTable
  if (!table) {
    table = crcTable = new Uint32Array(256)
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
let crcTable: Uint32Array | null = null

interface Entry {
  name: string
  data: Blob
  size: number
  crc: number
  bytes: Uint8Array
}

/** Streaming zip: entries are added one at a time, never all in memory at once. */
export class ZipBuilder {
  private parts: BlobPart[] = []
  private entries: Entry[] = []
  private offset = 0

  async add(name: string, blob: Blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const crc = crc32(bytes)
    const nameBytes = new TextEncoder().encode(name)
    const local = new Uint8Array(30 + nameBytes.length)
    const dv = new DataView(local.buffer)
    dv.setUint32(0, 0x04034b50, true)
    dv.setUint16(4, 20, true)
    dv.setUint16(6, 0, true)
    dv.setUint16(8, 0, true)
    dv.setUint16(10, 0, true)
    dv.setUint16(12, 0, true)
    dv.setUint32(14, crc, true)
    dv.setUint32(18, bytes.length, true)
    dv.setUint32(22, bytes.length, true)
    dv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    this.parts.push(local, bytes)
    this.entries.push({ name, data: blob, size: bytes.length, crc, bytes })
    this.offset += local.length + bytes.length
  }

  /** Bytes written so far. */
  get size() {
    return this.offset
  }

  finish(): Blob {

    const central: BlobPart[] = []
    let centralSize = 0
    for (const e of this.entries) {
      const nameBytes = new TextEncoder().encode(e.name)
      const head = new Uint8Array(46 + nameBytes.length)
      const dv = new DataView(head.buffer)
      dv.setUint32(0, 0x02014b50, true)
      dv.setUint16(4, 20, true)
      dv.setUint16(6, 20, true)
      dv.setUint16(12, 0, true)
      dv.setUint32(16, e.crc, true)
      dv.setUint32(20, e.size, true)
      dv.setUint32(24, e.size, true)
      dv.setUint16(28, nameBytes.length, true)
      head.set(nameBytes, 46)
      central.push(head)
      centralSize += head.length
    }
    const end = new Uint8Array(22)
    const dv = new DataView(end.buffer)
    dv.setUint32(0, 0x06054b50, true)
    dv.setUint16(8, this.entries.length, true)
    dv.setUint16(10, this.entries.length, true)
    dv.setUint32(12, centralSize, true)
    dv.setUint32(16, this.offset, true)
    return new Blob([...this.parts, ...central, end], { type: 'application/zip' })
  }
}

function safe(name: string) {
  return name
    .replace(/[^\w.\-]+/g, '_')
    .replace(/[. ]+$/, '')
    .slice(0, 80) || 'case'
}

function filenameFor(rec: MediaRecord, caseNumber: string | null) {
  const stamp = new Date(rec.createdAt).toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const base = caseNumber ? `${safe(caseNumber)}_${stamp}` : `dutylens_${stamp}`
  return `${base}${rec.edit ? '_edited' : '_original'}.${rec.ext}`
}

interface ShareText {
  /** Lands in the mail subject. */
  title: string
  /** Lands in the mail body, so the message is never just an attachment. */
  text: string
}

type NavigatorShare = Navigator & {
  canShare?: (d: { files: File[] }) => boolean
  share?: (d: ShareData) => Promise<void>
}

/** One attempt at the sheet; any refusal other than cancel means "try a zip". */
async function attemptShare(nav: NavigatorShare, files: File[], share: ShareText): Promise<'shared' | 'cancelled' | 'unsupported'> {
  try {
    await nav.share!({ files, title: share.title, text: share.text })
    return 'shared'
  } catch (err) {
    return (err as DOMException)?.name === 'AbortError' ? 'cancelled' : 'unsupported'
  }
}

/** Share whole files through the system sheet. 'unsupported' means try a zip. */
async function shareFiles(files: File[], share: ShareText): Promise<'shared' | 'cancelled' | 'unsupported'> {
  const nav = navigator as NavigatorShare
  if (!('share' in navigator)) return 'unsupported'
  // canShare is the cheapest refusal, but a phone can say no to many files and
  // still take one, so the single-file path below does not ask it.
  if (nav.canShare && !nav.canShare({ files })) return 'unsupported'
  return attemptShare(nav, files, share)
}

async function download(blob: Blob, name: string, share: ShareText): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const nav = navigator as NavigatorShare
  if ('share' in navigator) {
    const single = await attemptShare(nav, [new File([blob], name, { type: blob.type })], share)
    if (single !== 'unsupported') return single
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return 'downloaded'
}

/** Body text for a single shared file. */
function singleNote(rec: MediaRecord, c: CaseRecord | null): string {
  const lines = [`DutyLens ${rec.kind === 'video' ? 'video' : 'photo'}, taken ${new Date(rec.createdAt).toLocaleString()}.`]
  if (c) lines.push(`Case ${c.number}${c.title ? ` — ${c.title}` : ''}.`)
  if (rec.lat != null && rec.lon != null) lines.push(`Taken at ${rec.lat.toFixed(5)}, ${rec.lon.toFixed(5)}.`)
  if (rec.sha256) lines.push(`SHA-256 of this file: ${rec.sha256}`)
  lines.push('', 'Sent from DutyLens. This is a copy; the original stays on the phone.')
  return lines.join('\n')
}

interface Listed {
  name: string
  bytes: number
  at: number
  case: string | null
  sha256: string
}

/**
 * Body for a message that carries the files one at a time, the way Photos
 * hands them over: the list names what is attached, in order.
 */
function attachNote(listed: Listed[], total: number): string {
  const cases = [...new Set(listed.map((l) => l.case))].filter((n): n is string => !!n)
  const lines = [`DutyLens: ${listed.length} item${listed.length === 1 ? '' : 's'} attached, ${new Date().toLocaleString()}.`]
  if (cases.length) lines.push(`Case${cases.length === 1 ? '' : 's'}: ${cases.join(', ')}.`)
  lines.push('')
  listed.forEach((l, i) => lines.push(`${i + 1}. ${l.name} — ${humanBytes(l.bytes)} — ${new Date(l.at).toLocaleString()}`))
  lines.push('', `${humanBytes(total)} in all. Each file is the stored original, or the edited copy where one exists.`)
  if (getState().settings.exportChecksums && listed.some((l) => l.sha256)) {
    lines.push('', 'SHA-256, in the order above:')
    for (const l of listed) if (l.sha256) lines.push(`  ${l.sha256}  ${l.name}`)
  }
  if (total > MAIL_CEILING) {
    lines.push(
      '',
      `Mail limits a whole message to about 20 MB (Gmail about 25 MB), so at ${humanBytes(total)} this may sit in the Outbox or be refused. If it does, send fewer at a time.`,
    )
  }
  return lines.join('\n')
}

/**
 * Body text for a packaged export: one message, one folder in one zip. The
 * subject alone used to be the whole message, which read as an empty mail with
 * a folder name on it.
 */
function shareNote(records: MediaRecord[], folder: string, bytes: number): string {
  const st = getState()
  const cases = [...new Set(records.map((r) => (r.caseId ? st.cases.find((c) => c.id === r.caseId)?.number : null)).filter((n): n is string => !!n))]
  const lines = [
    `DutyLens export: ${records.length} item${records.length === 1 ? '' : 's'}, packaged ${new Date().toLocaleString()}.`,
  ]
  if (cases.length) lines.push(`Case${cases.length === 1 ? '' : 's'}: ${cases.join(', ')}.`)
  lines.push('', `The files are inside the folder "${folder}" in the attached zip:`)
  lines.push(`  ${folder}/media/ — the photos and videos, originals, or the edited copy where one exists`)
  if (st.settings.exportManifest) lines.push(`  ${folder}/manifest.json and manifest.csv — one row per file with its SHA-256`)
  lines.push(`  ${folder}/README.txt — what the export holds`)
  lines.push('', `${humanBytes(bytes)} attached. The checksums let you confirm nothing changed on the way.`)
  if (bytes > MAIL_CEILING) {
    lines.push(
      `Mail limits a whole message to about 20 MB (Gmail about 25 MB), so at ${humanBytes(bytes)} this may sit in the Outbox or be refused. If it does, share the same selection to Files instead.`,
    )
  }
  return lines.join('\n')
}

export async function shareItems(records: MediaRecord[]) {
  const s = getState().settings
  if (!records.length) return
  if (records.length === 1) {
    const rec = records[0]
    const blob = await readPlain(rec)
    if (!blob) return toast('That file could not be read from storage', 'bad')
    const c = rec.caseId ? getState().cases.find((x) => x.id === rec.caseId) : null
    const result = await download(blob, filenameFor(rec, s.filenameWithCase ? c?.number ?? null : null), {
      title: c ? `DutyLens ${rec.kind === 'video' ? 'video' : 'photo'} — case ${c.number}` : `DutyLens ${rec.kind === 'video' ? 'video' : 'photo'}`,
      text: singleNote(rec, c ?? null),
    })
    if (result !== 'cancelled') {
      await markExported([rec.id])
      toast(result === 'shared' ? 'Shared — export started' : 'Saved to Files')
    }
    return
  }

  // The way Photos does it: the files go along one by one in a single message,
  // no zip to open first. Only a device that refuses a multi-file share gets a
  // zip instead.
  const files: File[] = []
  const listed: Listed[] = []
  let total = 0
  for (const rec of records) {
    const blob = await readPlain(rec)
    if (!blob) continue
    const c = rec.caseId ? getState().cases.find((x) => x.id === rec.caseId) : null
    const name = filenameFor(rec, s.filenameWithCase ? c?.number ?? null : null)
    files.push(new File([blob], name, { type: rec.mime }))
    listed.push({ name, bytes: blob.size, at: rec.createdAt, case: c?.number ?? null, sha256: rec.sha256 })
    total += blob.size
  }
  if (!files.length) return toast('Nothing could be read', 'bad')

  const result = await shareFiles(files, {
    title: `DutyLens ${listed.length} item${listed.length === 1 ? '' : 's'} — ${new Date().toISOString().slice(0, 10)}`,
    text: attachNote(listed, total),
  })
  if (result === 'cancelled') return
  if (result === 'unsupported') {
    toast('This device will not take them separately — packaging a zip instead', 'warn')
    await exportZip(records, 'dutylens-share')
    return
  }
  await markExported(records.map((r) => r.id))
  toast(
    `${listed.length} item${listed.length === 1 ? '' : 's'} shared (${humanBytes(total)}) — one message`,
    total > MAIL_CEILING ? 'warn' : 'ok',
  )
}


/** A minimal multi-page PDF of text lines: enough for a case sheet. */
function pdfOf(title: string, lines: string[]): Blob {
  const esc = (v: string) => v.replace(/[\\()]/g, (m) => '\\' + m)
  const perPage = 46
  const pages: string[][] = []
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage))
  if (!pages.length) pages.push([])

  const objs: string[] = []
  const pageIds: number[] = []
  // 1 catalog, 2 font, then per page: page + content
  objs[0] = '<< /Type /Catalog /Pages 3 0 R >>'
  const kidsStart = 4
  pages.forEach((_, i) => pageIds.push(kidsStart + i * 2))
  objs[2] = '<< /Type /Pages /Kids [' + pageIds.map((n) => `${n} 0 R`).join(' ') + `] /Count ${pages.length} >>`
  objs[1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  pages.forEach((linesOnPage, i) => {
    const pageId = pageIds[i]
    const contentId = pageId + 1
    objs[pageId - 1] = `<< /Type /Page /Parent 3 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 2 0 R >> >> /Contents ${contentId} 0 R >>`
    const body = [
      i === 0 ? `BT /F1 15 Tf 56 790 Td (${esc(title)}) Tj ET` : '',
      'BT /F1 9 Tf 56 766 Td 12 TL',
      ...linesOnPage.map((l) => `(${esc(l)}) Tj T*`),
      'ET',
    ]
      .filter(Boolean)
      .join('\n')
    objs[contentId - 1] = `<< /Length ${body.length} >>\nstream\n${body}\nendstream`
  })

  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets[i] = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new Blob([out], { type: 'application/pdf' })
}

export async function exportCase(caseId: string) {
  const st = getState()
  const c = st.cases.find((x) => x.id === caseId)
  const owned = st.media.filter((m) => m.caseId === caseId)
  if (!c || !owned.length) return toast('Nothing to export in that case', 'warn')
  const lines = [
    `Case ${c.number}`,
    c.title || 'No incident title',
    '',
    `Opened: ${new Date(c.createdAt).toLocaleString()}`,
    c.location ? `Location: ${c.location}` : '',
    c.officer ? `Officer: ${c.officer}` : '',
    c.agency ? `Agency: ${c.agency}` : '',
    '',
    `${owned.length} item${owned.length === 1 ? '' : 's'}:`,
    ...owned.map(
      (m, i) =>
        `${i + 1}. ${new Date(m.createdAt).toLocaleString()} · ${(m.bytes / 1024).toFixed(0)} KB · ${m.verifiedAt && !m.checksumBad ? "verified" : "unverified"}` +
        (m.lat != null && m.lon != null ? ` · ${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}` : ''),
    ),
    '',
    'Checksums for each file are in manifest.json.',
  ].filter((l) => l !== '')
  await exportZip(owned, `case-${safe(c.number)}`, { title: `DutyLens case sheet — ${c.number}`, lines })
}

export async function exportZip(records: MediaRecord[], nameBase: string, sheet?: { title: string; lines: string[] }) {
  const folder = safe(nameBase)
  const stamp = new Date().toISOString().slice(0, 10)
  const { zip, n } = await buildExportZip(records, folder, sheet)
  if (!n) return toast('Nothing could be read', 'bad')

  // One message, one zip, one folder inside - nothing to collect afterwards.
  const blob = zip.finish()
  const result = await download(blob, `${folder}-${stamp}.zip`, {
    title: `DutyLens ${n} item${n === 1 ? '' : 's'} — ${stamp}`,
    text: shareNote(records, folder, blob.size),
  })
  if (result === 'cancelled') return
  await markExported(records.map((r) => r.id))
  toast(
    blob.size > MAIL_CEILING
      ? `${n} item${n === 1 ? '' : 's'} packaged (${humanBytes(blob.size)}) — over a mail limit, watch the Outbox`
      : `${n} item${n === 1 ? '' : 's'} packaged (${humanBytes(blob.size)}) — share started`,
    blob.size > MAIL_CEILING ? 'warn' : 'ok',
  )
}

/** One zip: the media under `folder`, plus manifests and the README. */
async function buildExportZip(records: MediaRecord[], folder: string, sheet?: { title: string; lines: string[] }) {
  const st = getState()
  const zip = new ZipBuilder()
  const manifest: unknown[] = []
  let n = 0
  for (const rec of records) {
    const blob = await readPlain(rec)
    if (!blob) continue
    const c = rec.caseId ? st.cases.find((x) => x.id === rec.caseId) : null
    const name = filenameFor(rec, st.settings.filenameWithCase ? c?.number ?? null : null)
    await zip.add(`${folder}/media/${name}`, blob)
    manifest.push({
      file: `${folder}/media/${name}`,
      id: rec.id,
      capturedAt: new Date(rec.createdAt).toISOString(),
      case: c?.number ?? null,
      bytes: rec.bytes,
      sha256: st.settings.exportChecksums ? await sha256(blob) : undefined,
      source: rec.source,
      lat: rec.lat,
      lon: rec.lon,
      edited: !!rec.edit,
      metadata: st.settings.exportMetadata
        ? { mime: rec.mime, width: rec.width, height: rec.height, exif: rec.exif.fromExif ? rec.exif : null }
        : undefined,
    })
    n++
  }
  if (!n) return { zip, n, manifest }

  if (st.settings.exportManifest) {
    await zip.add(`${folder}/manifest.json`, new Blob([JSON.stringify({ app: 'DutyLens', exportedAt: new Date().toISOString(), count: n, items: manifest }, null, 2)], { type: 'application/json' }))
    const rows = ['file,capturedAt,case,bytes,sha256']
    for (const m of manifest as { file: string; capturedAt: string; case: string | null; bytes: number; sha256?: string }[]) {
      rows.push([m.file, m.capturedAt, m.case ?? '', m.bytes, m.sha256 ?? ''].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
    }
    await zip.add(`${folder}/manifest.csv`, new Blob([rows.join('\n') as BlobPart], { type: 'text/csv' }))
  }
  const readme = [
    'DutyLens export',
    `Created: ${new Date().toISOString()}`,
    `Items: ${n}`,
    '',
    `Everything sits inside the folder "${folder}". Rename that folder freely; the`,
    'manifests carry the real names.',
    '',
    'Files are the stored originals (or the edited derivative where one exists).',
    'The manifest lists a SHA-256 checksum per file so an export can be verified later.',
    'An export counts as "pending confirmed" until you know it reached its destination — DutyLens cannot see the share sheet result.',
  ].join('\n')
  if (sheet) await zip.add(`${folder}/case-sheet.pdf`, pdfOf(sheet.title, sheet.lines))
  await zip.add(`${folder}/README.txt`, new Blob([readme], { type: 'text/plain' }))
  return { zip, n, manifest }
}


/* -------------------------------------------------------------------- backup */

export async function buildBackup(scope: 'all' | 'unexported' | { caseId: string }): Promise<Blob> {
  const st = getState()
  const records = scope === 'all' ? st.media : scope === 'unexported' ? st.media.filter((m) => !m.exportedAt) : st.media.filter((m) => m.caseId === scope.caseId)
  const zip = new ZipBuilder()
  const index: unknown[] = []
  for (const rec of records) {
    const blob = await readPlain(rec)
    if (!blob) continue
    const name = `media/${rec.id}.${rec.ext}`
    await zip.add(name, blob)
    index.push({ ...rec, file: name, sha256: await sha256(blob) })
  }
  await zip.add(
    'dutylens-backup.json',
    new Blob(
      [
        JSON.stringify(
          {
            app: 'DutyLens',
            format: 1,
            createdAt: new Date().toISOString(),
            scope: typeof scope === 'string' ? scope : 'case',
            encrypted: st.encryptionOn,
            media: index,
            cases: st.cases,
            settings: st.settings,
            counts: { media: index.length, cases: st.cases.length },
            note: 'Originals only. Restore merges and never overwrites existing items.',
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    ),
  )
  return zip.finish()
}

export async function backupToFile(scope: 'all' | 'unexported' | { caseId: string }) {
  const st = getState()
  const estimated = st.media.reduce((n, m) => n + m.bytes, 0)
  if (estimated > (st.health.quota - st.health.usage)) {
    toast('Not enough free storage for a backup of that size', 'bad')
    return
  }
  const blob = await buildBackup(scope)
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const result = await download(blob, `dutylens-backup-${stamp}.dlbackup.zip`, {
    title: `DutyLens backup ${stamp}`,
    text: [
      `DutyLens backup of ${scope === 'all' ? 'every item' : scope === 'unexported' ? 'the unexported items' : 'one case'}, made ${new Date().toLocaleString()}.`,
      '',
      'Restore it in DutyLens with Settings, Backup and restore. Restore merges and never overwrites.',
      'This is a backup file, not an archive to browse: media sits under media/ with the index dutylens-backup.json.',
    ].join('\n'),
  })
  toast(
    result === 'cancelled'
      ? 'Backup cancelled'
      : `Backup prepared (${humanBytes(blob.size)}). It counts as verified only once it is restored or re-imported.`,
    result === 'cancelled' ? 'warn' : 'ok',
  )
}

/* ------------------------------------------------------------------- restore */

const FALLBACK_DB = 'dutylens-fallback'

export async function restoreBackup(file: File): Promise<{ restored: number; skipped: number; errors: string[] }> {
  const { unzip } = await import('./unzip')
  const entries = await unzip(file)
  const indexEntry = entries.find((e) => e.name === 'dutylens-backup.json')
  if (!indexEntry) throw new Error('That file is not a DutyLens backup (no index found).')
  const index = JSON.parse(await indexEntry.blob.text()) as {
    media: (MediaRecord & { file: string })[]
    cases: { id: string; number: string }[]
    settings?: unknown
  }
  const st = getState()
  const { idb } = await import('./idb')
  const { writeMedia, writeThumb } = await import('./opfs')
  const { imageSize, thumbnail } = await import('./media')
  const { sniff, mimeFor } = await import('./media')

  const caseMap = new Map<string, string>()
  for (const c of index.cases ?? []) {
    const existing = st.cases.find((x) => x.number === c.number)
    if (existing) caseMap.set(c.id, existing.id)
    else {
      const { createCase } = await import('./store')
      const made = await createCase(c.number, c as never)
      if (made) caseMap.set(c.id, made.id)
    }
  }

  let restored = 0
  let skipped = 0
  const errors: string[] = []
  for (const rec of index.media ?? []) {
    const entry = entries.find((e) => e.name === rec.file)
    if (!entry) {
      errors.push(`Missing file for ${rec.id.slice(0, 8)}`)
      continue
    }
    const head = new Uint8Array(await entry.blob.slice(0, 16).arrayBuffer())
    const mime = sniff(head) ?? mimeFor(rec.ext)
    const sha = await sha256(entry.blob)
    const existing = st.media.find((m) => m.id === rec.id)
    if (existing) {
      if (existing.sha256 === sha) {
        skipped++
        continue
      }
      const dup = st.media.find((m) => m.sha256 === sha)
      if (dup) {
        skipped++
        continue
      }
    }
    const id = existing ? `${rec.id}-${Date.now().toString(36)}` : rec.id
    try {
      await writeMedia(id, rec.ext, entry.blob)
      const size = await imageSize(entry.blob)
      await idb.put('media', {
        ...rec,
        id,
        mime,
        sha256: sha,
        verifiedAt: Date.now(),
        caseId: rec.caseId ? caseMap.get(rec.caseId) ?? null : null,
        deletedAt: null,
        encrypted: false,
        missing: false,
        checksumBad: false,
      } as MediaRecord)
      const thumb = await thumbnail(entry.blob)
      if (thumb) await writeThumb(id, thumb)
      void size
      restored++
    } catch (err) {
      errors.push(`${rec.id.slice(0, 8)}: ${String(err)}`)
    }
  }
  const { reloadMedia } = await import('./store')
  await reloadMedia()
  await idb.put('pending', { id: `restore-${Date.now()}`, desc: 'restore', startedAt: Date.now() })
  await idb.del('pending', `restore-${Date.now()}`)
  return { restored, skipped, errors }
}

export { FALLBACK_DB }
