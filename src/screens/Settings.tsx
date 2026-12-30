import { useEffect, useRef, useState } from 'react'
import { useStore, updateSettings, verifyAll, grantPersistent, refreshHealthPublic, toast, wipeEverything, setScreen, type Health as Health_ } from '../lib/store'
import { humanBytes, fmtDateTime } from '../lib/media'
import Icon from '../components/Icon'
import type { AuditEvent, MediaRecord } from '../lib/types'

const VERSION = '1.0.6'

export default function Settings() {
  const s = useStore((x) => x.settings)
  const health = useStore((x) => x.health)
  const media = useStore((x) => x.media)
  const audit = useStore((x) => x.audit)
  const encryptionOn = useStore((x) => x.encryptionOn)
  const [sub, setSub] = useState<'main' | 'health' | 'security' | 'backup' | 'about' | 'diag'>('main')
  const [scanning, setScanning] = useState(false)
  const restoreRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    refreshHealthPublic()
    const t = window.setInterval(refreshHealthPublic, 15_000)
    return () => window.clearInterval(t)
  }, [])

  const photos = media.filter((m) => m.kind === 'photo').length
  const videos = media.filter((m) => m.kind === 'video').length
  const unexported = media.filter((m) => !m.exportedAt).length
  const free = Math.max(0, (health.quota || 0) - (health.usage || 0))
  const usedPct = health.quota ? Math.min(100, (health.usage / health.quota) * 100) : 0
  const level = health.integrity === 'critical' ? 'Critical' : health.integrity === 'attention' || health.unresolved.length ? 'Attention required' : health.integrity === 'healthy' ? 'Healthy' : 'Not checked yet'
  const tone = health.integrity === 'critical' ? 'bad' : health.integrity === 'attention' || health.unresolved.length ? 'warn' : 'ok'

  if (sub === 'health') return <Health onBack={() => setSub('main')} health={health} usedPct={usedPct} free={free} level={level} tone={tone} photos={photos} videos={videos} unexported={unexported} scanning={scanning} setScanning={setScanning} restoreRef={restoreRef} audit={audit} media={media} />
  if (sub === 'security') return <Security onBack={() => setSub('main')} />
  if (sub === 'backup') return <Backup onBack={() => setSub('main')} />
  if (sub === 'diag') return <Diagnostics onBack={() => setSub('main')} />
  if (sub === 'about') return <About onBack={() => setSub('main')} />

  return (
    <div className="screen">
      <header className="masthead">
        <div>
          <h1 className="name" style={{ fontSize: 27 }}>Settings</h1>
          <p className="small muted">Version {VERSION} · local only</p>
        </div>
        <button className="icon-btn" onClick={() => setScreen('library')} aria-label="Close settings">
          <Icon name="close" />
        </button>
      </header>

      <div className={`card stack`} style={{ borderColor: tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : undefined }}>
        <div className="row">
          <span className={`pill ${tone}`}>{level}</span>
          <strong className="grow">Storage health</strong>
          <button className="btn ghost small" onClick={() => setSub('health')}>Open</button>
        </div>        <div className="bar">
          <i style={{ width: `${usedPct}%` }} />
        </div>
        <p className="small muted">
          {humanBytes(health.usage)} used · about {humanBytes(free)} free to this app · {health.persistent === 'granted' ? 'persistent storage granted' : 'persistent storage not granted'}
        </p>
      </div>

      <h2 className="section-title">Capture</h2>
      <div className="stack">
        <div className="card stack">
          <div className="stack" style={{ gap: 6 }}>
            <span className="small">Camera</span>
            <div className="chips">
              <button
                className={`chip ${s.captureMethod === 'integrated' ? 'on' : ''}`}
                onClick={() => void updateSettings({ captureMethod: 'integrated' })}
              >
                In-app viewfinder
              </button>
              <button
                className={`chip ${s.captureMethod === 'system' ? 'on' : ''}`}
                onClick={() => void updateSettings({ captureMethod: 'system' })}
              >
                iPhone camera
              </button>
            </div>
            <span className="tiny dim">
              The in-app viewfinder is the one with pinch zoom, torch, grid and timer. The iPhone camera is the phone's own screen: no zoom from us, but the
              full sensor still with its EXIF. Either way the photo is saved into DutyLens, never the Camera Roll.
            </span>
          </div>
        </div>
      </div>

      <h2 className="section-title">Evidence stamps</h2>
      <div className="card stack">
        <Row label="Stamp date, time and case into photos" hint="Written into the pixels, so it cannot be stripped by accident.">
          <Switch on={s.stamp} onChange={(v) => void updateSettings({ stamp: v })} />
        </Row>
        <Row label="Record coordinates" hint="Stored with the item and in the manifest. Asks for location once.">
          <Switch on={s.gps} onChange={(v) => void updateSettings({ gps: v })} />
        </Row>
      </div>

      <h2 className="section-title">Appearance</h2>
      <div className="card">
        <Row label="Theme" hint="Auto follows the system.">
          <div />
        </Row>
        <div className="chips">
          {(['system', 'light', 'dark'] as const).map((t) => (
            <button key={t} className={`chip ${s.theme === t ? 'on' : ''}`} onClick={() => void updateSettings({ theme: t })}>
              {t === 'system' ? 'Auto' : t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>
      </div>

      <h2 className="section-title">Privacy and security</h2>
      <div className="stack">
        <button className="list-btn" onClick={() => setSub('security')}>
          <Icon name="lock" />
          <span className="grow">
            <strong>App lock and encryption</strong>
            <span className="small dim" style={{ display: 'block' }}>
              {s.lockEnabled ? 'Lock on · ' : ''}
              {encryptionOn ? 'AES-GCM encryption on' : 'stored unencrypted'}
            </span>
          </span>
          <Icon name="chevron" />
        </button>
      </div>

      <h2 className="section-title">Storage</h2>
      <div className="stack">
        <button className="list-btn" onClick={() => setSub('health')}>
          <Icon name="shield" />
          <span className="grow">
            <strong>Storage health</strong>
            <span className="small dim" style={{ display: 'block' }}>{level} · {photos} photos · {videos} videos</span>
          </span>
          <Icon name="chevron" />
        </button>
        <button className="list-btn" onClick={() => setSub('backup')}>
          <Icon name="cloud" />
          <span className="grow">
            <strong>Backup and export</strong>
            <span className="small dim" style={{ display: 'block' }}>{unexported} item{unexported === 1 ? '' : 's'} not exported</span>
          </span>
          <Icon name="chevron" />
        </button>
        <div className="card stack">
          <Row label="Low storage warning" hint={`Warn below ${s.lowStorageWarnMb} MB free.`}>
            <div className="chips">
              {[200, 400, 800].map((v) => (
                <button key={v} className={`chip ${s.lowStorageWarnMb === v ? 'on' : ''}`} onClick={() => void updateSettings({ lowStorageWarnMb: v })}>{v} MB</button>
              ))}
            </div>
          </Row>
          <Row label="Block capture below" hint="Capture stops rather than risk a broken save.">
            <div className="chips">
              {[60, 90, 200].map((v) => (
                <button key={v} className={`chip ${s.lowStorageBlockMb === v ? 'on' : ''}`} onClick={() => void updateSettings({ lowStorageBlockMb: v })}>{v} MB</button>
              ))}
            </div>
          </Row>
        </div>
      </div>

      <h2 className="section-title">Cases and export</h2>
      <div className="card stack">
        <label className="field">
          <span>Case number prefix</span>
          <input
            className="input mono"
            value={s.casePrefix}
            onChange={(e) => void updateSettings({ casePrefix: e.target.value })}
            placeholder="25-"
          />
        </label>
        <div className="row">
          <span className="small muted grow">Next number: {s.casePrefix}{String(s.caseNext).padStart(4, '0')}</span>
          <button className="btn ghost small" onClick={() => void updateSettings({ caseNext: s.caseNext + 1 })}>
            Skip one
          </button>
        </div>
        <Row label="Case numbers in filenames" hint="Exports are named by case number and time.">
          <Switch on={s.filenameWithCase} onChange={(v) => void updateSettings({ filenameWithCase: v })} />
        </Row>
        <Row label="Include JSON + CSV manifest" hint="Lists checksums so an export can be verified.">
          <Switch on={s.exportManifest} onChange={(v) => void updateSettings({ exportManifest: v })} />
        </Row>
        <Row label="Include SHA-256 checksums">
          <Switch on={s.exportChecksums} onChange={(v) => void updateSettings({ exportChecksums: v })} />
        </Row>
        <Row label="Include metadata">
          <Switch on={s.exportMetadata} onChange={(v) => void updateSettings({ exportMetadata: v })} />
        </Row>
        <div className="stack" style={{ gap: 6 }}>
          <span className="small">Move exported items to Recently deleted after</span>
          <div className="chips">
            {([0, 30, 60, 90] as const).map((d) => (
              <button
                key={d}
                className={`chip ${s.retentionDays === d ? 'on' : ''}`}
                onClick={() => void updateSettings({ retentionDays: d })}
              >
                {d === 0 ? 'Never' : `${d} days`}
              </button>
            ))}
          </div>
          <span className="tiny dim">
            Runs at launch. Items stay in the trash until you remove them, so the copy in an export is never the only one.
          </span>
        </div>
        <label className="field">
          <span>Work email for sharing</span>
          <input className="input" type="email" value={s.workEmail} onChange={(e) => void updateSettings({ workEmail: e.target.value })} placeholder="name@agency.gov" />
        </label>
        <p className="tiny dim">
          Sharing goes through the share sheet exactly as Photos does it: the photos ride along as attachments, nothing typed in the subject or body, and
          the case number and time are in the file names. Mail limits a whole message to about 20 MB, so a big selection can wait in the Outbox — send
          fewer at a time when it does. DutyLens cannot read your mail app, so it never claims an export arrived.
        </p>
      </div>

      <h2 className="section-title">Diagnostics and about</h2>
      <div className="stack">
        <button className="list-btn" onClick={() => setSub('diag')}>
          <Icon name="info" />
          <span className="grow"><strong>Diagnostics</strong><span className="small dim" style={{ display: 'block' }}>Feature support on this device</span></span>
          <Icon name="chevron" />
        </button>
        <button className="list-btn" onClick={() => setSub('about')}>
          <Icon name="shield" />
          <span className="grow"><strong>About DutyLens</strong><span className="small dim" style={{ display: 'block' }}>Version {VERSION} · limits</span></span>
          <Icon name="chevron" />
        </button>
      </div>

      <h2 className="section-title">Danger zone</h2>
      <div className="card stack">
        <p className="small muted">Erasing removes every photo, video, case and key on this device. Export a backup first.</p>
        <button className="btn wide danger" onClick={async () => {
          if (!confirm('Erase all DutyLens data on this device?')) return
          await wipeEverything()
          toast('All local data erased')
        }}>
          <Icon name="trash" /> Erase all local data
        </button>
      </div>

      <p className="tiny dim" style={{ marginTop: 20, textAlign: 'center' }}>
        Local records only — not a certified chain of custody.
      </p>
    </div>
  )
}

function SubHeader({ onBack, title }: { onBack: () => void; title: string }) {
  return (
    <header className="masthead">
      <button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="back" /></button>
      <div className="grow"><h1 className="name" style={{ fontSize: 22 }}>{title}</h1></div>
    </header>
  )
}

function Security({ onBack }: { onBack: () => void }) {
  const s = useStore((x) => x.settings)
  const encryptionOn = useStore((x) => x.encryptionOn)
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [bio, setBio] = useState(false)

  useEffect(() => {
    void import('../lib/webauthn').then(({ webauthnAvailable }) => webauthnAvailable().then(setBio))
  }, [])

  async function turnOn() {
    if (pass.length < 8) return setErr('Use at least 8 characters.')
    setBusy(true)
    try {
      const { enableEncryption } = await import('../lib/store')
      await enableEncryption(pass)
      setPass('')
      setErr('')
      toast('Library encrypted. Keep the passphrase safe — there is no recovery without it.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen">
      <SubHeader onBack={onBack} title="App lock and encryption" />

      <div className="card stack">
        <Row label="Lock screen" hint={s.lockEnabled ? 'DutyLens asks before it opens.' : 'Off — the app opens straight into the library.'}>
          <Switch on={s.lockEnabled} onChange={(v) => void updateSettings({ lockEnabled: v })} />
        </Row>
        <Row label="Auto-lock after" hint="Counted from when the app leaves the screen.">
          <div className="chips">
            {[30_000, 60_000, 300_000, 900_000].map((v) => (
              <button key={v} className={`chip ${s.lockTimeout === v ? 'on' : ''}`} onClick={() => void updateSettings({ lockTimeout: v })}>
                {v < 60_000 ? `${v / 1000}s` : `${v / 60_000}m`}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Hide content when backgrounded" hint="A cover sheet, so the app-switcher preview shows nothing.">
          <Switch on={s.level} onChange={(v) => void updateSettings({ level: v })} />
        </Row>
      </div>

      <h2 className="section-title">Encryption</h2>
      <div className="card stack">
        {encryptionOn ? (
          <>
            <p className="small">Encryption is on. Each file has its own AES-GCM key, wrapped by a master key derived from your passphrase.</p>
            <button className="btn wide" onClick={async () => {
              const { lock } = await import('../lib/store')
              await lock()
            }}>
              <Icon name="lock" /> Lock now
            </button>
            <button className="btn wide ghost" onClick={async () => {
              if (!confirm('Turn encryption off? Every file is rewritten unencrypted, which takes a while.')) return
              setBusy(true)
              try {
                const { disableEncryption } = await import('../lib/store')
                await disableEncryption()
                toast('Encryption off — files are stored as they are')
              } finally {
                setBusy(false)
              }
            }}>
              {busy ? 'Working…' : 'Turn encryption off'}
            </button>
          </>
        ) : (
          <>
            <p className="small muted">Media is stored unencrypted but inside the app's private storage. A passphrase wraps a key so a copied file cannot be opened elsewhere.</p>
            <input className="input" type="password" value={pass} onChange={(e) => { setPass(e.target.value); setErr('') }} placeholder="New passphrase (8+ characters)" autoComplete="new-password" />
            {err && <p className="small" style={{ color: 'var(--bad)' }}>{err}</p>}
            <button className="btn wide primary" disabled={busy} onClick={() => void turnOn()}>
              <Icon name="lock" /> {busy ? 'Encrypting…' : 'Turn on encryption'}
            </button>
            <p className="tiny dim">If the passphrase is lost the encrypted media cannot be read. There is no escrow, no reset, no support key.</p>
          </>
        )}
      </div>

      {encryptionOn && (
        <>
          <h2 className="section-title">Face ID / Touch ID</h2>
          <div className="card stack">
            {bio ? (
              <>
                <p className="small muted">A passkey proves it is you, then unlocks the device copy of the key. The passphrase still works if the authenticator is lost.</p>
                <button className="btn wide" onClick={async () => {
                  const { registerBiometric } = await import('../lib/webauthn')
                  const id = await registerBiometric(s.officer)
                  if (!id) return toast('No passkey was created', 'warn')
                  await updateSettings({ biometric: true })
                  toast('Enrolled — the lock screen now offers Face ID / Touch ID')
                }}>
                  <Icon name="sparkle" /> {s.biometric ? 'Enrol again' : 'Enrol this device'}
                </button>
              </>
            ) : (
              <p className="small dim">Not available on this device or browser. It needs a platform authenticator and a secure page.</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function Backup({ onBack }: { onBack: () => void }) {
  const media = useStore((x) => x.media)
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const unexported = media.filter((m) => !m.exportedAt).length

  return (
    <div className="screen">
      <SubHeader onBack={onBack} title="Backup and export" />
      <div className="card stack">
        <p className="small muted">Exports are zips with a manifest and a checksum per file. Originals are never moved or re-compressed.</p>
        <div className="row small"><span className="muted grow">Items not yet exported</span><strong>{unexported}</strong></div>
        <button className="btn wide primary" disabled={busy || media.length === 0} onClick={async () => {
          setBusy(true)
          try {
            const { backupToFile } = await import('../lib/export')
            await backupToFile('all')
          } finally {
            setBusy(false)
          }
        }}>
          <Icon name="cloud" /> {busy ? 'Packaging…' : 'Back up everything'}
        </button>
        <button className="btn wide" onClick={() => ref.current?.click()}>
          <Icon name="restore" /> Restore from a backup
        </button>
        <input
          ref={ref}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              const { restoreBackup } = await import('../lib/export')
              const r = await restoreBackup(f)
              toast(`Restored ${r.restored}, skipped ${r.skipped}${r.errors.length ? `, ${r.errors.length} problems` : ''}`, r.errors.length ? 'warn' : 'ok')
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Restore failed', 'bad')
            }
          }}
        />
        <p className="tiny dim">Restore merges: duplicates by checksum are skipped and nothing already stored is overwritten.</p>
      </div>
    </div>
  )
}

function Diagnostics({ onBack }: { onBack: () => void }) {
  const media = useStore((x) => x.media)
  const [caps, setCaps] = useState<string[]>([])

  useEffect(() => {
    const out: string[] = []
    out.push(`Secure page: ${window.isSecureContext ? 'yes' : 'no'}`)
    out.push(`Standalone: ${matchMedia('(display-mode: standalone)').matches ? 'yes' : 'no'}`)
    out.push(`OPFS: ${'getDirectory' in navigator.storage ? 'available' : 'absent'}`)
    out.push(`Persistent storage API: ${'persist' in navigator.storage ? 'available' : 'absent'}`)
    out.push(`Share files: ${navigator.canShare({ files: [new File([], 'a.jpg', { type: 'image/jpeg' })] }) ? 'available' : 'absent'}`)
    out.push(`Encoding: ${'MediaRecorder' in window ? 'available' : 'absent'}`)
    setCaps(out)
  }, [])

  const dupes = media.length - new Set(media.map((m) => m.sha256)).size
  const totalBytes = media.reduce((n, m) => n + m.bytes, 0)

  return (
    <div className="screen">
      <SubHeader onBack={onBack} title="Diagnostics" />
      <div className="card stack">
        {caps.map((c, i) => <p key={i} className="small">{c}</p>)}
      </div>
      <h2 className="section-title">Library</h2>
      <div className="card stack">
        <div className="row small"><span className="muted grow">Items</span><strong>{media.length}</strong></div>
        <div className="row small"><span className="muted grow">Total size</span><strong>{humanBytes(totalBytes)}</strong></div>
        <div className="row small"><span className="muted grow">Identical checksums</span><strong>{dupes}</strong></div>
      </div>
      <p className="tiny dim" style={{ marginTop: 12 }}>Nothing here is sent anywhere. These are this device's own answers.</p>
    </div>
  )
}

function About({ onBack }: { onBack: () => void }) {
  return (
    <div className="screen">
      <SubHeader onBack={onBack} title="About DutyLens" />
      <div className="card stack">
        <p className="small"><strong>Capture. Organize. Protect.</strong></p>
        <p className="small muted">A work camera and evidence library that keeps media out of your personal Camera Roll. Everything stays on this device; there is no account, no server and no upload.</p>
        <p className="small muted">Saving is verified: the file is hashed, written, read back and compared before DutyLens says it worked.</p>
      </div>
      <h2 className="section-title">What is not real here</h2>
      <div className="card stack">
        <p className="small muted">No HEIC, ProRAW or Live Photo capture; lens switching only where the browser reports it; video is re-encoded; persistent storage is a request, not a guarantee; and audio recording while filming can vary by device.</p>
        <p className="tiny dim">Local records only — not a certified chain of custody.</p>
      </div>
      <p className="tiny dim" style={{ marginTop: 16, textAlign: 'center' }}>Version {VERSION}</p>
    </div>
  )
}

function Health(props: {
  onBack: () => void
  health: Health_
  usedPct: number
  free: number
  level: string
  tone: string
  photos: number
  videos: number
  unexported: number
  scanning: boolean
  setScanning: (v: boolean) => void
  restoreRef: React.RefObject<HTMLInputElement>
  audit: AuditEvent[]
  media: MediaRecord[]
}) {
  const { health, usedPct, free, level, tone, photos, videos, unexported, scanning, setScanning, restoreRef, audit, media } = props
  const [report, setReport] = useState<string | null>(null)

  return (
    <div className="screen">
      <header className="masthead">
        <button className="icon-btn" onClick={props.onBack} aria-label="Back"><Icon name="back" /></button>
        <div className="grow"><h1 className="name" style={{ fontSize: 22 }}>Storage health</h1></div>
      </header>

      <div className="gauge" style={{ borderColor: tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : undefined, marginBottom: 14 }}>
        <span className={`pill ${tone}`}>{level}</span>
        <h3>{health.integrity === 'healthy' ? 'Everything checks out' : 'Details below'}</h3>
        <p className="small muted" style={{ textAlign: 'center' }}>
          {level === 'Critical' ? 'Some files are missing or changed since they were saved.' : level === 'Healthy' ? 'Files match their checksums.' : 'Run a verification to be sure.'}
        </p>
      </div>

      <div className="card stack">
        <div className="row small"><span className="muted grow">Used by DutyLens</span><strong>{humanBytes(health.usage)}</strong></div>
        <div className="bar"><i style={{ width: `${usedPct}%` }} /></div>
        <div className="row small"><span className="muted grow">Room left to this app (estimated)</span><strong>{humanBytes(free)}</strong></div>
        <p className="tiny dim">These are browser storage estimates, not the phone's free space.</p>
      </div>

      <h2 className="section-title">Contents</h2>
      <div className="card stack">
        <div className="row small"><span className="muted grow">Photos</span><strong>{photos}</strong></div>
        <div className="row small"><span className="muted grow">Videos</span><strong>{videos}</strong></div>
        <div className="row small"><span className="muted grow">Awaiting export</span><strong>{unexported}</strong></div>
        <div className="row small"><span className="muted grow">Pending saves</span><strong>{health.pending}</strong></div>
        <div className="row small"><span className="muted grow">Persistent storage</span><span className={`pill ${health.persistent === 'granted' ? 'ok' : 'warn'}`}>{health.persistent}</span></div>
      </div>

      <h2 className="section-title">Integrity</h2>
      <div className="card stack">
        <div className="row small"><span className="muted grow">Files altered since saving</span><strong>{health.badFiles}</strong></div>
        <div className="row small"><span className="muted grow">Records with no file</span><strong>{health.missingRecords}</strong></div>
        <div className="row small"><span className="muted grow">Loose files adopted</span><strong>{health.orphanFiles}</strong></div>
        <div className="row small"><span className="muted grow">Last full scan</span><span>{health.lastScan ? fmtDateTime(health.lastScan) : 'never'}</span></div>
        <div className="row small"><span className="muted grow">Last recovery</span><span>{health.lastRecovery ? fmtDateTime(health.lastRecovery) : 'none'}</span></div>
        {report && <p className="small" style={{ color: 'var(--warn)' }}>{report}</p>}
      </div>

      {health.unresolved.length > 0 && (
        <>
          <h2 className="section-title">Unresolved</h2>
          <div className="card stack">
            {health.unresolved.map((u, i) => (
              <p key={i} className="small">• {u}</p>
            ))}
            <p className="tiny dim">These writes never completed, so no original was lost — just capture again.</p>
          </div>
        </>
      )}

      <h2 className="section-title">Actions</h2>
      <div className="stack">
        <button className="btn wide" disabled={scanning} onClick={async () => {
          setScanning(true)
          setReport(null)
          const r = await verifyAll()
          setScanning(false)
          setReport(`Checked ${r.ok + r.bad + r.missing}: ${r.ok} good, ${r.bad} altered, ${r.missing} missing.`)
        }}>
          <Icon name="refresh" /> {scanning ? 'Verifying…' : 'Verify entire library'}
        </button>
        <button className="btn wide" onClick={() => void grantPersistent()}>
          <Icon name="shield" /> Request persistent storage
        </button>
        <button className="btn wide" onClick={async () => {
          const { backupToFile } = await import('../lib/export')
          await backupToFile('all')
        }}>
          <Icon name="cloud" /> Back up all media
        </button>
        <button className="btn wide" onClick={() => restoreRef.current?.click()}>
          <Icon name="restore" /> Restore from a backup
        </button>
        <input
          ref={restoreRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              const { restoreBackup } = await import('../lib/export')
              const r = await restoreBackup(f)
              toast(`Restored ${r.restored}, skipped ${r.skipped}${r.errors.length ? `, ${r.errors.length} problems` : ''}`, r.errors.length ? 'warn' : 'ok')
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Restore failed', 'bad')
            }
          }}
        />
      </div>

      <h2 className="section-title">Recovery log</h2>
      <div className="card stack">
        {audit.slice(-12).reverse().map((a, i) => (
          <div key={i} className="row tiny">
            <span className="dim">{new Date(a.at).toLocaleTimeString()}</span>
            <span className="grow">{a.kind}</span>
            <span className="muted ellipsis">{a.detail}</span>
          </div>
        ))}
        {audit.length === 0 && <p className="small dim">No events yet.</p>}
      </div>
      <p className="tiny dim" style={{ marginTop: 12 }}>
        {media.filter((m) => m.quarantined).length} item(s) were adopted from loose files and are flagged for review.
      </p>
    </div>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="stack">
      <div className="row">
        <span className="grow">
          <strong className="small">{label}</strong>
          {hint && <span className="tiny dim" style={{ display: 'block' }}>{hint}</span>}
        </span>
        {children}
      </div>
    </div>
  )
}

function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <i />
    </button>
  )
}

export { VERSION }
