import { useEffect, useRef, useState } from 'react'
import { init, saveCapture, useStore, setScreen, toast, lock, unlock, enableEncryption, resetSave } from './lib/store'
import { openCapture, registerCapture } from './lib/capture'
import Library from './screens/Library'
import Camera from './screens/Camera'
import Cases from './screens/Cases'
import Settings from './screens/Settings'
import Editor from './screens/Editor'
import Icon, { Logo } from './components/Icon'

export default function App() {
  const ready = useStore((s) => s.ready)
  const screen = useStore((s) => s.screen)
  const save = useStore((s) => s.save)
  const toastMsg = useStore((s) => s.toast)
  const locked = useStore((s) => s.locked)
  const updateReady = useStore((s) => s.updateReady)
  const encryptionOn = useStore((s) => s.encryptionOn)
  const bootError = useStore((s) => s.bootError)
  const [editId, setEditId] = useState<string | null>(null)
  const captureMethod = useStore((s) => s.settings.captureMethod)
  const aspectNow = useStore((s) => s.settings.aspect)
  const lookNow = useStore((s) => s.settings.look)
  const formatNow = useStore((s) => s.settings.format)
  const stampNow = useStore((s) => s.settings.stamp)
  const gpsNow = useStore((s) => s.settings.gps)
  const caseNow = useStore((s) => (s.activeCaseId ? s.cases.find((c) => c.id === s.activeCaseId)?.number ?? '' : ''))

  // One pair of inputs for the whole app: the dock can click them inside the tap.
  const photoInput = useRef<HTMLInputElement>(null)
  const clipInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    registerCapture((kind) => (kind === 'video' ? clipInput : photoInput).current?.click())
    return () => registerCapture(null)
  }, [])

  // Opened cold: land on the camera rather than the library. The picker needs a
  // gesture, so it is attempted here too — iOS takes it when it will, and the
  // tap on the frame covers it when it will not.
  const landed = useRef(false)
  useEffect(() => {
    if (!ready || landed.current) return
    landed.current = true
    if (location.search) return
    setScreen('camera')
    // Only the phone-camera mode needs the picker; the in-app one starts itself.
    if (captureMethod === 'system') openCapture('photo')
  }, [ready, captureMethod])

  // The sheet hands back the full frame; crop, look and encoding happen here.
  async function prepared(file: File, coordsNow: { lat: number; lon: number } | null): Promise<Blob> {
    const look = lookNow
    const format = formatNow
    const type = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg'
    const filter = look === 'mono' ? 'grayscale(1) contrast(1.05)' : look === 'vivid' ? 'saturate(1.35) contrast(1.08)' : look === 'warm' ? 'sepia(0.22) saturate(1.15)' : 'none'
    const needCanvas = aspectNow !== 'original' || look !== 'none' || format !== 'jpeg' || stampNow
    if (!needCanvas) return file
    try {
      const bmp = await createImageBitmap(file)
      const target = aspectNow === 'original' ? bmp.width / bmp.height : aspectNow === '1:1' ? 1 : aspectNow === '4:3' ? 4 / 3 : 16 / 9
      let w = bmp.width
      let h = Math.round(w / target)
      if (h > bmp.height) {
        h = bmp.height
        w = Math.round(h * target)
      }
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return file
      ctx.imageSmoothingQuality = 'high'
      ctx.filter = filter
      ctx.drawImage(bmp, (bmp.width - w) / 2, (bmp.height - h) / 2, w, h, 0, 0, w, h)
      if (stampNow) {
        const pad = Math.round(w * 0.022)
        const line = Math.max(13, Math.round(w * 0.026))
        const rows = [
          new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          caseNow ? `Case ${caseNow}` : 'No case',
          coordsNow ? `${coordsNow.lat.toFixed(5)}, ${coordsNow.lon.toFixed(5)}` : '',
        ].filter(Boolean)
        ctx.filter = 'none'
        ctx.font = `600 ${line}px -apple-system, system-ui, sans-serif`
        const widest = Math.max(...rows.map((r) => ctx.measureText(r).width))
        ctx.fillStyle = 'rgba(0,0,0,0.55)'
        ctx.fillRect(pad / 2, h - pad / 2 - rows.length * (line + 6), widest + pad, rows.length * (line + 6) + 6)
        ctx.fillStyle = '#fff'
        rows.forEach((r, i) => ctx.fillText(r, pad, h - pad + 4 - (rows.length - 1 - i) * (line + 6)))
      }
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.95))
      return blob ?? file
    } catch {
      return file
    }
  }

  function where(): Promise<{ lat: number; lon: number } | null> {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null)
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 },
      )
    })
  }

  async function stored(file: File, kind: 'photo' | 'video') {
    try {
      const pos = kind === 'photo' && gpsNow ? await where() : null
      const blob = kind === 'photo' ? await prepared(file, pos) : file
      await saveCapture({
        blob,
        kind,
        source: 'system',
        originalName: file.name,
        ...(pos ? { lat: pos.lat, lon: pos.lon } : {}),
      } as Parameters<typeof saveCapture>[0])
      window.dispatchEvent(new Event('dl-captured'))
      toast('Saved to your library')
    } catch {
      toast('Could not save that', 'bad')
    }
  }

  useEffect(() => {
    void init()
  }, [])

  // The banner is an acknowledgement, not a state: clear it on its own.
  useEffect(() => {
    if (save.status !== 'saved' && save.status !== 'failed') return
    const t = window.setTimeout(() => resetSave(), 2600)
    return () => window.clearTimeout(t)
  }, [save.status])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const s = params.get('screen')
    if (s === 'camera' || s === 'library' || s === 'cases') setScreen(s)
    // deep links from other apps
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail
      setEditId(null)
      setScreen('library')
      void detail
    }
    const onEdit = (e: Event) => setEditId((e as CustomEvent<string>).detail)
    window.addEventListener('dl-open', onOpen)
    window.addEventListener('dl-edit', onEdit)
    return () => {
      window.removeEventListener('dl-open', onOpen)
      window.removeEventListener('dl-edit', onEdit)
    }
  }, [])

  useEffect(() => {
    if (!updateReady) return
    const id = window.setInterval(() => {
      if (useStore((s) => s.save).status === 'idle') return
    }, 4000)
    return () => window.clearInterval(id)
  }, [updateReady])

  useEffect(() => {
    let hiddenAt = 0
    const onVis = async () => {
      const { getState } = await import('./lib/store')
      const s = getState().settings
      if (document.hidden) {
        hiddenAt = Date.now()
        if (s.lockEnabled) return
        document.documentElement.dataset.privacy = 'on'
      } else {
        delete document.documentElement.dataset.privacy
        if (s.lockEnabled && hiddenAt && Date.now() - hiddenAt > s.lockTimeout) await lock()
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    document.title = encryptionOn ? 'DutyLens 🔒' : 'DutyLens'
  }, [encryptionOn])

  if (!ready) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
        <div style={{ textAlign: 'center' }}>
          <Logo />
          <p className="small dim" style={{ marginTop: 14 }}>Opening your library…</p>
        </div>
      </div>
    )
  }

  if (locked) return <LockScreen />

  const busy = save.status === 'writing' || save.status === 'verifying'

  return (
    <div className="app">
      {bootError && (
        <div className="card stack" style={{ position: 'fixed', top: 'calc(var(--safe-t) + 8px)', left: 12, right: 12, zIndex: 70, borderColor: 'var(--bad)' }}>
          <div className="row"><Icon name="warn" /><strong className="small grow">Storage could not be opened</strong></div>
          <p className="tiny">{bootError}</p>
          <p className="tiny dim">Nothing was deleted. Close other DutyLens tabs and reload; private browsing has almost no storage.</p>
          <button className="btn tiny" onClick={() => location.reload()}>Reload</button>
        </div>
      )}
      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ position: 'fixed', top: 0, left: 0, width: 1, height: 1, opacity: 0, zIndex: -1 }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void stored(f, 'photo')
        }}
      />
      <input
        ref={clipInput}
        type="file"
        accept="video/*"
        capture="environment"
        style={{ position: 'fixed', top: 0, left: 0, width: 1, height: 1, opacity: 0, zIndex: -1 }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void stored(f, 'video')
        }}
      />

      {screen === 'library' && <Library />}
      {screen === 'cases' && <Cases />}
      {screen === 'settings' && <Settings />}
      {screen === 'camera' && <Camera />}

      {screen !== 'camera' && (
        <nav className="dock">
          <div className="dock-inner">
            <button className={screen === 'library' ? 'on' : ''} onClick={() => setScreen('library')} aria-label="Library">
              <Icon name="library" />
              Library
            </button>
            <button
              className={`center ${screen === ('camera' as string) ? 'on' : ''}`}
              onClick={() => {
                setScreen('camera')
                // Same tap, so iOS still counts it as the gesture.
                if (captureMethod === 'system') openCapture('photo')
              }}
              aria-label="Camera"
            >
              <Icon name="camera" />
              Camera
            </button>
            <button className={screen === 'cases' ? 'on' : ''} onClick={() => setScreen('cases')} aria-label="Cases">
              <Icon name="cases" />
              Cases
            </button>
          </div>
        </nav>
      )}

      {screen === 'library' && (
        <button className="icon-btn" style={{ position: 'absolute', top: 'calc(var(--safe-t) + 14px)', right: 16, zIndex: 30 }} aria-label="Settings" onClick={() => setScreen('settings')}>
          <Icon name="gear" />
        </button>
      )}

      {(save.status === 'saved' || save.status === 'failed') && screen !== 'camera' && (
        <div className={`save-banner ${save.status === 'failed' ? 'bad' : 'ok'}`}>
          <Icon name={save.status === 'saved' ? 'check' : 'warn'} />
          {save.status === 'saved' ? 'Saved and verified' : `Save failed: ${save.message}`}
        </div>
      )}

      {toastMsg && <div className={`toast ${toastMsg.kind}`}>{toastMsg.text}</div>}

      {updateReady && !busy && <UpdatePrompt />}

      {editId && <Editor id={editId} onClose={() => setEditId(null)} />}
    </div>
  )
}

function UpdatePrompt() {
  const [notes, setNotes] = useState(false)
  return (
    <div className="card" style={{ position: 'fixed', bottom: 'calc(var(--nav-h) + var(--safe-b) + 16px)', left: 16, right: 16, zIndex: 60, maxWidth: 420, margin: '0 auto' }}>
      <div className="row">
        <Icon name="refresh" />
        <strong className="grow small">Update available</strong>
        <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => setNotes(!notes)} aria-label="Release notes">
          <Icon name="info" />
        </button>
      </div>
      {notes && <p className="tiny muted" style={{ margin: '8px 0' }}>Newer build of DutyLens. Updating keeps every photo, case and key. It waits until nothing is saving.</p>}
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <button className="btn grow primary" onClick={async () => {
          const { applyUpdate } = await import('./lib/update')
          await applyUpdate()
        }}>
          Update now
        </button>
      </div>
    </div>
  )
}

function LockScreen() {
  const settings = useStore((s) => s.settings)
  const [pass, setPass] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState(false)
  const [stored, setStored] = useState(false)
  const [bio, setBio] = useState(false)

  useEffect(() => {
    void import('./lib/store').then(({ hasStoredKey }) => hasStoredKey().then(setStored))
    void import('./lib/webauthn').then(({ biometricEnrolled, webauthnAvailable }) => {
      webauthnAvailable().then((ok) => setBio(ok && biometricEnrolled()))
    })
  }, [])

  async function unlockWithBiometric() {
    const { assertBiometric } = await import('./lib/webauthn')
    if (!(await assertBiometric())) {
      toast('Face ID / Touch ID did not confirm', 'warn')
      return
    }
    const { unlockFromDevice } = await import('./lib/store')
    await unlockFromDevice()
  }

  return (
    <div className="lock">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!settings.passphraseSet) {
            if (pass.length < 8) return setErr(true)
            if (pass !== confirm) return setErr(true)
            await enableEncryption(pass)
            toast('Library encrypted. Keep the passphrase safe — there is no recovery.')
            return
          }
          const ok = await unlock(pass)
          if (!ok) setErr(true)
          setPass('')
        }}
      >
        <Logo />
        <h1 className="name">{settings.passphraseSet ? 'DutyLens is locked' : 'Set a passphrase'}</h1>
        <p className="small muted" style={{ marginBottom: 12 }}>
          {settings.passphraseSet
            ? 'Your library is encrypted on this device.'
            : 'At least 8 characters. If you lose it, the encrypted media cannot be read.'}
        </p>
        <input className="input" type="password" value={pass} onChange={(e) => { setPass(e.target.value); setErr(false) }} placeholder="Passphrase" autoFocus autoComplete="current-password" />
        {!settings.passphraseSet && (
          <input className="input" type="password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setErr(false) }} placeholder="Repeat passphrase" />
        )}
        {err && <p className="small" style={{ color: 'var(--bad)' }}>{settings.passphraseSet ? 'That passphrase does not open this library.' : 'Use at least 8 characters, matching both fields.'}</p>}
        <button className="btn primary wide" type="submit">
          <Icon name="lock" /> {settings.passphraseSet ? 'Unlock' : 'Turn on encryption'}
        </button>
        {bio && (
          <button type="button" className="btn wide" onClick={() => void unlockWithBiometric()}>
            <Icon name="sparkle" /> Unlock with Face ID / Touch ID
          </button>
        )}
        {stored && !bio && (
          <button type="button" className="btn ghost wide" onClick={() => void import('./lib/store').then(({ unlockFromDevice }) => unlockFromDevice())}>
            Use device key instead
          </button>
        )}
      </form>
    </div>
  )
}
