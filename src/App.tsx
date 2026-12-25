import { useEffect, useState, useRef } from 'react'
import { init, useStore, setScreen, toast, lock, unlock, enableEncryption } from './lib/store'
import Library from './screens/Library'
import { saveCapture, storageWarnLevel } from './lib/store'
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
  const photoInput = useRef<HTMLInputElement>(null)
  const videoInput = useRef<HTMLInputElement>(null)
  const [captureMenu, setCaptureMenu] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)

  useEffect(() => {
    void init()
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const s = params.get('screen')
    if (s === 'camera') setScreen('library')
    else if (s === 'library' || s === 'cases') setScreen(s)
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
      {screen === 'library' && <Library />}
      {screen === 'cases' && <Cases />}
      {screen === 'settings' && <Settings />}
      {screen === 'camera' && <Library />}
      <input ref={photoInput} type="file" accept="image/*" capture="environment" style={{position:'absolute',width:1,height:1,opacity:0,left:-9999}} onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (await storageWarnLevel() === 'block') { toast('Not enough storage to save a new capture', 'bad'); return }; await saveCapture({blob:f,kind:'photo',source:'system',originalName:f.name}); setScreen('library') }} />
      <input ref={videoInput} type="file" accept="video/*" capture="environment" style={{position:'absolute',width:1,height:1,opacity:0,left:-9999}} onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (await storageWarnLevel() === 'block') { toast('Not enough storage to save a new capture', 'bad'); return }; await saveCapture({blob:f,kind:'video',source:'system',originalName:f.name}); setScreen('library') }} />

      {(
        <nav className="dock">
          <div className="dock-inner">
            <button className={screen === 'library' ? 'on' : ''} onClick={() => setScreen('library')} aria-label="Library">
              <Icon name="library" />
              Library
            </button>
            <button className={`center ${screen === ('camera' as string) ? 'on' : ''}`} onClick={() => photoInput.current?.click()} aria-label="Camera">
              <Icon name="camera" />
              Camera
            </button>
            <button onClick={() => setCaptureMenu(!captureMenu)} aria-label="Video"><Icon name="camera" />Video</button>
            <button className={screen === 'cases' ? 'on' : ''} onClick={() => setScreen('cases')} aria-label="Cases">
              <Icon name="cases" />
              Cases
            </button>
          </div>
        </nav>
      )}

      {captureMenu && <div className="card" style={{position:'fixed',bottom:'calc(var(--nav-h) + var(--safe-b) + 16px)',left:16,right:16,zIndex:60}}><button className="btn wide" onClick={() => {setCaptureMenu(false); videoInput.current?.click()}}>Record video</button><button className="btn wide" onClick={() => setCaptureMenu(false)}>Cancel</button></div>}
      {screen === 'library' && (
        <button className="icon-btn" style={{ position: 'fixed', top: 'calc(var(--safe-t) + 14px)', right: 16, zIndex: 30 }} aria-label="Settings" onClick={() => setScreen('settings')}>
          <Icon name="gear" />
        </button>
      )}

      {(save.status === 'saved' || save.status === 'failed') && screen !== 'camera' && (
        <div className={`save-banner ${save.status === 'failed' ? 'bad' : 'ok'}`} style={{ right: 16, left: 'auto', transform: 'none' }}>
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
