import { useCallback, useEffect, useRef, useState } from 'react'
import { useCamera, pickRecorderMime, zoomRange, takePhoto } from '../lib/camera'
import { useStore, saveCapture, toast, resetSave, setScreen, mediaUrl } from '../lib/store'
import { storageWarnLevel } from '../lib/store'
import { isIOS } from '../lib/media'
import Icon from '../components/Icon'
import type { Settings } from '../lib/types'

type Mode = 'photo' | 'video' | 'slo' | 'time'

/** The zoom steps the ring row offers, matching the mock-up. */
const ZOOMS = [0.5, 1, 2, 4]

export default function Camera() {
  const settings = useStore((s) => s.settings)
  const save = useStore((s) => s.save)
  const activeCaseId = useStore((s) => s.activeCaseId)
  const cases = useStore((s) => s.cases)
  const activeCase = activeCaseId ? cases.find((c) => c.id === activeCaseId) : null
  const media = useStore((s) => s.media)

  const [mode, setMode] = useState<Mode>('photo')
  const [sheet, setSheet] = useState(false)
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [countdown, setCountdown] = useState(0)
  const [previewAsked, setPreviewAsked] = useState(false)
  const [flash, setFlash] = useState(false)
  const [busy, setBusy] = useState(false)
  const [level, setLevel] = useState<'ok' | 'warn' | 'block'>('ok')
  const [burstLeft, setBurstLeft] = useState(0)
  const [focused] = useState<{ x: number; y: number } | null>(null)
  const [camSheetInfo, setCamSheetInfo] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedRef = useRef(0)
  const timerRef = useRef<number>()
  const sheetTimer = useRef<number>()
  const photoInput = useRef<HTMLInputElement>(null)
  const clipInput = useRef<HTMLInputElement>(null)
  const system = settings.captureMethod === 'system'

  // Stills are grabbed straight off the stream, so a photo uses the largest
  // frame the phone will give, not the (much smaller) video size.
  const res = mode === 'photo'
    ? { width: 4032, height: 3024 }
    : settings.videoResolution === '2160'
      ? { width: 3840, height: 2160 }
      : settings.videoResolution === '1080'
        ? { width: 1920, height: 1080 }
        : { width: 1280, height: 720 }
  const cam = useCamera({ resolution: res, fps: settings.videoFps, audio: mode !== 'photo' })

  useEffect(() => {
    // Nothing opens the camera by itself. In sheet mode no stream exists at
    // all; in in-app mode the preview waits for the Start preview tap. Either
    // way, arriving on this screen never asks for permission.
    if (system) return
    if (previewAsked) void cam.start()
    return () => cam.stop()
    // mode is in here so switching to photos re-negotiates at photo size
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.captureMethod, mode])

  useEffect(() => {
    // Stop holding the camera when the page is hidden, and only bring it back
    // if the stream was actually torn down (a sheet hand-off blurs, it does not
    // unload, so this must not restart anything on its own).
    const onVis = () => {
      if (system || !previewAsked) return
      if (document.hidden) cam.stop()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [system, previewAsked])

  useEffect(() => {
    void storageWarnLevel().then(setLevel)
  }, [save.status])

  useEffect(() => {
    const onVis = () => {
      if (!previewAsked) return
      if (document.hidden) cam.stop()
      else void cam.start()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!recording) return
    timerRef.current = window.setInterval(() => setElapsed(Date.now() - startedRef.current), 250)
    return () => window.clearInterval(timerRef.current)
  }, [recording])

  const lastThumb = media[0]
  const [lastUrl, setLastUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    if (!lastThumb) return setLastUrl(null)
    void mediaUrl(lastThumb).then((u) => live && setLastUrl(u))
    return () => {
      live = false
    }
  }, [lastThumb?.id])

  const shoot = useCallback(async () => {
    if (system) {
      // No stream and no timer: the sheet is opened and the picker's own change
      // event drives the save, so getUserMedia is never touched here.
      if (busy) return
      if (mode === 'video' || mode === 'slo' || mode === 'time') clipInput.current?.click()
      else photoInput.current?.click()
      return
    }
    const video = cam.videoRef.current
    if (!video || busy) return
    if (level === 'block') {
      toast('Not enough storage to save a new capture', 'bad')
      return
    }
    setBusy(true)
    try {
      if (mode === 'photo') {
        if (settings.selfTimer) {
          for (let i = settings.selfTimer; i > 0; i--) {
            setCountdown(i)
            await new Promise((r) => setTimeout(r, 1000))
          }
          setCountdown(0)
        }
        // A fresh capacity check, since the last one ran when the screen opened.
        const levelNow = await storageWarnLevel()
        setLevel(levelNow)
        if (levelNow === 'block') {
          toast('Not enough storage to save a new capture', 'bad')
          return
        }
        const shots = settings.burst ? 5 : 1
        setBurstLeft(shots)
        for (let i = 0; i < shots; i++) {
          const shot = await takePhoto(
            cam.videoRef.current!,
            cam.track,
            settings.aspect,
            cam.facing === 'user' && settings.mirrorFront,
            settings.quality,
          )
          setFlash(true)
          window.setTimeout(() => setFlash(false), 110)
          if (shot) {
            await saveCapture({
              blob: shot.blob,
              kind: 'photo',
              // 'sensor' means the camera's own still path; 'integrated' means a
              // video frame. The library shows which, so the two never blur.
              source: shot.native ? 'sensor' : 'integrated',
              originalName: `dutylens-${Date.now()}.jpg`,
            })
          }
          setBurstLeft(shots - i - 1)
          if (i < shots - 1) await new Promise((r) => setTimeout(r, 240))
        }
        setBurstLeft(0)
      } else {
        startRecording()
      }
    } finally {
      setBusy(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, settings, level, system, busy, cam.facing, cam.track, cam.videoRef])

  async function fromSheet(file: File, kind: 'photo' | 'video') {
    // The capacity check runs here too, so the sheet path is guarded like the
    // preview path. The file itself is stored untouched.
    const levelNow = await storageWarnLevel()
    setLevel(levelNow)
    if (levelNow === 'block') {
      toast('Not enough storage to save a new capture', 'bad')
      return
    }
    try {
      // No toast here: saveCapture only resolves after the checksum compare, and
      // the banner reports "Saved and verified" from that result.
      await saveCapture({ blob: file, kind, source: 'system', originalName: file.name })
    } catch {
      toast('Could not save that', 'bad')
    }
  }

  function startRecording() {
    const stream = cam.stream
    if (!stream) return
    const picked = pickRecorderMime()
    if (!picked) {
      toast('This browser cannot record video', 'bad')
      return
    }
    const rate = mode === 'slo' ? 120 : mode === 'time' ? 1 : 60
    const recorder = new MediaRecorder(stream, { mimeType: picked.mime, videoBitsPerSecond: mode === 'slo' ? 24_000_000 : 12_000_000, audioBitsPerSecond: 128_000 })
    chunksRef.current = []
    recorder.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data)
    recorder.onstop = async () => {
      const blob = new Blob(chunksRef.current, { type: picked.mime })
      const secs = Math.round((Date.now() - startedRef.current) / 1000)
      setRecording(false)
      if (blob.size > 0) {
        await saveCapture({ blob, kind: 'video', source: 'integrated', durationSec: secs, hasAudio: true, originalName: `dutylens-${Date.now()}.${picked.ext}` })
      } else {
        toast('Recording was empty', 'warn')
      }
    }
    recorderRef.current = recorder
    startedRef.current = Date.now()
    recorder.start(1000)
    setRecording(true)
    setElapsed(0)
    void rate
  }

  function stopRecording() {
    recorderRef.current?.stop()
    recorderRef.current = null
  }

  function onShutter() {
    if (recording) stopRecording()
    else void shoot()
  }

  const zoomRangeVals = zoomRange(cam.track)
  const stopped = !!cam.error

  return (
    <div className="cam">
      <div className={`viewfinder ${cam.facing === 'user' && settings.mirrorFront ? 'mirror' : ''}`}>
        <video ref={cam.videoRef} playsInline muted autoPlay hidden={system} />

        {/* Sheet mode has no stream, so the last shot fills the frame instead
            of leaving a black hole. */}
        {system && lastUrl && <img className="sheet-backdrop" src={lastUrl} alt="" />}
        {system && !lastUrl && (
          <div className="sheet-empty">
            <Icon name="camera" />
            <span>Tap the shutter</span>
          </div>
        )}

        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          capture={cam.facing === 'user' ? 'user' : 'environment'}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, left: 0, top: 0, pointerEvents: 'none' }}
          onChange={(e) => {
            window.clearTimeout(sheetTimer.current)
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void fromSheet(f, 'photo')
          }}
        />
        <input
          ref={clipInput}
          type="file"
          accept="video/*"
          capture={cam.facing === 'user' ? 'user' : 'environment'}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, left: 0, top: 0, pointerEvents: 'none' }}
          onChange={(e) => {
            window.clearTimeout(sheetTimer.current)
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void fromSheet(f, 'video')
          }}
        />
        <div className="grid-overlay">
          <i style={{ left: '33.33%', top: 0, bottom: 0, width: 1 }} />
          <i style={{ left: '66.66%', top: 0, bottom: 0, width: 1 }} />
          <i style={{ top: '33.33%', left: 0, right: 0, height: 1 }} />
          <i style={{ top: '66.66%', left: 0, right: 0, height: 1 }} />
        </div>
        {settings.level && <div className="level-line"><b /></div>}
        {focused && (
          <span
            style={{
              position: 'absolute',
              left: `calc(${focused.x * 100}% - 34px)`,
              top: `calc(${focused.y * 100}% - 34px)`,
              width: 68,
              height: 68,
              border: '1.5px solid #f2c14e',
              borderRadius: 6,
              zIndex: 3,
              animation: 'fade 220ms',
            }}
          />
        )}
        {flash && <span style={{ position: 'absolute', inset: 0, background: '#fff', zIndex: 4 }} />}
        {countdown > 0 && (
          <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 84, fontWeight: 200, color: '#fff', textShadow: '0 4px 30px rgba(0,0,0,.7)', zIndex: 5 }}>
            {countdown}
          </span>
        )}
        {recording && (
          <span className="glass-pill" style={{ position: 'absolute', top: 'calc(var(--safe-t) + 62px)', left: '50%', transform: 'translateX(-50%)', zIndex: 5, background: 'rgba(200,40,36,.85)', borderColor: 'transparent' }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#fff' }} className="spin" /> {fmtDur(elapsed)}
          </span>
        )}
        {system && (
          <p
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 14,
              textAlign: 'center',
              fontSize: 12,
              color: 'rgba(255,255,255,.62)',
              zIndex: 2,
            }}
          >
            The shutter opens the iPhone camera
          </p>
        )}
        {system && (
          <p
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 'calc(var(--safe-t) + 12px)',
              textAlign: 'center',
              fontSize: 11,
              letterSpacing: 0.4,
              textTransform: 'uppercase',
              color: 'rgba(255,255,255,.5)',
              zIndex: 2,
            }}
          >
            iPhone camera
          </p>
        )}
      </div>

      {!system && !cam.stream && !cam.error && (
        <div className="cam-error">
          <div>
            <h3>{previewAsked ? 'Starting the preview…' : 'Preview is off'}</h3>
            <p>
              {previewAsked
                ? 'Allow the camera when iOS asks. The picture appears as soon as it does.'
                : 'The in-app preview needs camera permission. Nothing is asked until you tap, and the iPhone camera mode above never asks at all.'}
            </p>
            {previewAsked && <p className="dim tiny">Blocked it before? Settings › Safari › Camera.</p>}
            <button
              className="btn primary"
              onClick={() => {
                setPreviewAsked(true)
                void cam.start()
              }}
            >
              Start preview
            </button>
          </div>
        </div>
      )}

      {stopped && (
        <div className="cam-error">
          <div>
            <h3>{cam.error === 'denied' ? 'Camera access is off' : cam.error === 'nodevice' ? 'No camera found' : cam.error === 'inuse' ? 'Camera is busy' : cam.error === 'insecure' ? 'Needs a secure address' : 'Camera unavailable'}</h3>
            <p>
              {cam.error === 'denied'
                ? isIOS()
                  ? 'Allow camera access for DutyLens in Settings › Safari › Camera, or in the address bar, then try again.'
                  : 'Allow camera access in the address bar, then try again.'
                : cam.error === 'insecure'
                  ? 'The browser only allows camera access over https or localhost.'
                  : 'Try closing other camera apps, then reload.'}
            </p>
            <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
              <button className="btn primary" onClick={() => void cam.start()}>
                <Icon name="refresh" /> Try again
              </button>
              <button className="btn ghost" style={{ color: '#fff', borderColor: 'rgba(255,255,255,.25)' }} onClick={() => setScreen('library')}>
                Library
              </button>
            </div>
            <p className="tiny" style={{ marginTop: 18, opacity: 0.5 }}>
              You can still capture with the iPhone camera app button below.
            </p>
            <SystemCaptureButton label="Use the system camera" />
          </div>
        </div>
      )}

      <div className="cam-top">
        <button className="glass-pill round" onClick={() => setScreen('library')} aria-label="Library">
          <Icon name="library" />
        </button>
        <button
          className={`glass-pill ${activeCase ? 'active-case' : ''}`}
          onClick={() => setSheet(true)}
          aria-label="Active case"
        >
          <Icon name="case" />
          <span className="ellipsis">{activeCase ? activeCase.number : 'No case'}</span>
        </button>
        <span className="grow" />
        {cam.caps.torch && (
          <button className={`glass-pill round ${cam.torch ? 'active-case' : ''}`} onClick={() => cam.setTorch(!cam.torch)} aria-label="Torch">
            <Icon name="bolt" />
          </button>
        )}
        <button className="glass-pill round" onClick={() => setSheet(true)} aria-label="Camera settings">
          <Icon name="sliders" />
        </button>
      </div>

      <div className="cam-bottom">
        {level !== 'ok' && (
          <div className="row" style={{ justifyContent: 'center', marginBottom: 8 }}>
            <span className="pill bad" style={{ background: 'rgba(200,60,50,.85)', color: '#fff', borderColor: 'transparent' }}>
              <Icon name="warn" /> {level === 'block' ? 'Storage full — capture blocked' : 'Storage running low'}
            </span>
          </div>
        )}

        {zoomRangeVals && (
          <div className="zoom-bar">
            {ZOOMS.filter((z) => z <= Math.max(4, Math.ceil(zoomRangeVals[1]))).map((z) => (
              <button
                key={z}
                className={`zoom ${Math.abs(cam.zoom - z) < 0.28 ? 'on' : ''}`}
                onClick={() => cam.setZoom(Math.min(z, zoomRangeVals[1]))}
                aria-label={`Zoom ${z === 1 ? '1x' : z}`}
              >
                {z === 1 ? '1x' : z}
              </button>
            ))}
          </div>
        )}

        <div className="modes">
          {(['video', 'photo'] as Mode[]).map((m) => (
            <button key={m} className={mode === m ? 'on' : ''} onClick={() => !recording && setMode(m)}>
              {m === 'photo' ? 'PHOTO' : 'VIDEO'}
            </button>
          ))}
        </div>

        <div className="shutter-row">
          {lastUrl && lastThumb ? (
            <button className="thumb-btn" onClick={() => setScreen('library')} aria-label="Last capture">
              {lastThumb.kind === 'video' ? <span style={{ fontSize: 18 }}>▶</span> : <img src={lastUrl} alt="" />}
            </button>
          ) : (
            <button className="thumb-btn" onClick={() => setScreen('library')} aria-label="Library">
              <Icon name="library" />
            </button>
          )}

          <button className={`shutter ${recording ? 'rec' : ''}`} onClick={onShutter} disabled={busy || !!cam.error} aria-label={recording ? 'Stop recording' : mode === 'photo' ? 'Take photo' : 'Start recording'}>
            <span className="dot" />
          </button>

          <button className="flip-btn" onClick={system ? cam.flipOnly : cam.flip} aria-label="Switch camera">
            <Icon name="flip" />
          </button>
        </div>

        <div className="row" style={{ justifyContent: 'center', gap: 14, fontSize: 11, color: 'rgba(255,255,255,.55)' }}>
          <button onClick={() => void import('../lib/store').then(({ updateSettings }) => updateSettings({ grid: !settings.grid }))} style={{ color: settings.grid ? '#f2c14e' : undefined }} aria-label="Grid">
            <Icon name="grid" />
          </button>
          <button onClick={() => void import('../lib/store').then(({ updateSettings }) => updateSettings({ selfTimer: settings.selfTimer ? 0 : 3 }))} style={{ color: settings.selfTimer ? '#f2c14e' : undefined }} aria-label="Self timer">
            <Icon name="timer" /> {settings.selfTimer ? `${settings.selfTimer}s` : ''}
          </button>
          <button onClick={() => void import('../lib/store').then(({ updateSettings }) => updateSettings({ aspect: settings.aspect === '4:3' ? '16:9' : settings.aspect === '16:9' ? '1:1' : '4:3' }))} aria-label="Aspect ratio">
            <Icon name="crop" /> {settings.aspect}
          </button>
          <button onClick={() => void import('../lib/store').then(({ updateSettings }) => updateSettings({ burst: !settings.burst }))} style={{ color: settings.burst ? '#f2c14e' : undefined }} aria-label="Burst">
            <Icon name="bolt" /> {settings.burst ? 'B' : ''}
          </button>
          <SystemCaptureButton small />
        </div>
        {burstLeft > 0 && <p className="tiny" style={{ textAlign: 'center', marginTop: 8, color: '#fff' }}>{burstLeft} left</p>}
      </div>

      {save.status !== 'idle' && save.status !== 'saved' && (
        <div className={`save-banner ${save.status === 'failed' ? 'bad' : 'ok'}`}>
          {(save.status === 'writing' || save.status === 'verifying') && <span className="spin" />}
          {save.status === 'writing' ? 'Writing to storage…' : save.status === 'verifying' ? 'Verifying checksum…' : `Save failed: ${save.message}`}
          {save.status === 'failed' && save.retry && (
            <button className="btn ghost" style={{ minHeight: 30, padding: '0 10px', color: '#fff', borderColor: 'rgba(255,255,255,.4)' }} onClick={() => save.retry?.()}>
              Retry
            </button>
          )}
          {save.status === 'failed' && (
            <button className="icon-btn" style={{ width: 26, height: 26, background: 'transparent', borderColor: 'transparent' }} onClick={resetSave} aria-label="Dismiss">
              <Icon name="close" />
            </button>
          )}
        </div>
      )}

      {sheet && <CameraSheet onClose={() => setSheet(false)} cam={cam} mode={mode} info={camSheetInfo} setInfo={setCamSheetInfo} />}
    </div>
  )
}

function fmtDur(ms: number) {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function SystemCaptureButton({ label, small }: { label?: string; small?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        hidden
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          for (const f of files) {
            await saveCapture({ blob: f, kind: f.type.startsWith('video') ? 'video' : 'photo', source: 'system', originalName: f.name })
          }
        }}
      />
      {small ? (
        <button onClick={() => ref.current?.click()} aria-label="System camera">
          <Icon name="camera" />
        </button>
      ) : (
        <button className="btn" style={{ background: 'rgba(255,255,255,.14)', borderColor: 'rgba(255,255,255,.28)', color: '#fff', marginTop: 12 }} onClick={() => ref.current?.click()}>
          <Icon name="camera" /> {label ?? 'System camera'}
        </button>
      )}
    </>
  )
}

function CameraSheet({ onClose, cam, mode, info, setInfo }: { onClose: () => void; cam: ReturnType<typeof useCamera>; mode: Mode; info: boolean; setInfo: (v: boolean) => void }) {
  const settings = useStore((s) => s.settings)
  const cases = useStore((s) => s.cases)
  const activeCaseId = useStore((s) => s.activeCaseId)
  const { updateSettings, setActiveCase } = getStateHelpers()

  return (
    <div className="sheet">
      <div className="row" style={{ marginBottom: 6 }}>
        <strong style={{ fontSize: 15 }}>Capture settings</strong>
        <span className="grow" />
        <button className="icon-btn" style={{ background: 'rgba(255,255,255,.14)', width: 34, height: 34 }} onClick={onClose} aria-label="Close settings">
          <Icon name="close" />
        </button>
      </div>

      <h4>Active case</h4>
      <div className="chips">
        <button className={`chip ${!activeCaseId ? 'on' : ''}`} onClick={() => setActiveCase(null)}>
          None
        </button>
        {cases.filter((c) => !c.archived).map((c) => (
          <button key={c.id} className={`chip ${activeCaseId === c.id ? 'on' : ''}`} onClick={() => setActiveCase(c.id)}>
            {c.number}
          </button>
        ))}
      </div>

      <h4>Capture method</h4>
      <div className="chips">
        {(['integrated', 'system'] as const).map((m) => (
          <button key={m} className={`chip ${settings.captureMethod === m ? 'on' : ''}`} onClick={() => void updateSettings({ captureMethod: m })}>
            {m === 'integrated' ? 'DutyLens camera' : 'iPhone camera'}
          </button>
        ))}
      </div>
      <p className="tiny" style={{ opacity: 0.55, marginTop: 6 }}>
        iPhone camera opens the phone's own capture screen and keeps the full-size still: no browser camera stream and no permission prompt. DutyLens camera shows a live preview inside the app, but each photo is a video frame, and it needs camera permission.
      </p>

      {mode !== 'photo' && (
        <>
          <h4>Video</h4>
          <div className="chips">
            {(['720', '1080', '2160'] as const).map((r) => (
              <button key={r} className={`chip ${settings.videoResolution === r ? 'on' : ''}`} onClick={() => void updateSettings({ videoResolution: r })}>
                {r === '2160' ? '4K' : `${r}p`}
              </button>
            ))}
            {([30, 60] as const).map((f) => (
              <button key={f} className={`chip ${settings.videoFps === f ? 'on' : ''}`} onClick={() => void updateSettings({ videoFps: f })}>
                {f} fps
              </button>
            ))}
          </div>
          <p className="tiny" style={{ opacity: 0.55, marginTop: 6 }}>
            Frames caught by the browser are re-encoded; slow motion keeps 120 fps where the device reports it.
          </p>
        </>
      )}

      <h4>Toggles</h4>
      <div className="chips">
        <button className={`chip ${settings.grid ? 'on' : ''}`} onClick={() => void updateSettings({ grid: !settings.grid })}>Grid</button>
        <button className={`chip ${settings.level ? 'on' : ''}`} onClick={() => void updateSettings({ level: !settings.level })}>Level</button>
        <button className={`chip ${settings.mirrorFront ? 'on' : ''}`} onClick={() => void updateSettings({ mirrorFront: !settings.mirrorFront })}>Mirror front</button>
        <button className={`chip ${settings.selfTimer ? 'on' : ''}`} onClick={() => void updateSettings({ selfTimer: settings.selfTimer ? 0 : 3 })}>Timer {settings.selfTimer ? `${settings.selfTimer}s` : 'off'}</button>
      </div>

      {cam.caps.zoom && (
        <p className="tiny" style={{ opacity: 0.6, marginTop: 10 }}>
          Optical zoom reported by this camera: {cam.caps.zoom.min}–{cam.caps.zoom.max}×. Values beyond that are digital.
        </p>
      )}

      <h4>
        <button onClick={() => setInfo(!info)} style={{ color: '#f2c14e', textTransform: 'none', letterSpacing: 0 }}>
          Diagnostics {info ? '▾' : '▸'}
        </button>
      </h4>
      {info && (
        <div className="tiny" style={{ opacity: 0.7, fontFamily: 'var(--mono)', lineHeight: 1.7 }}>
          <div>cameras found: {cam.devices.length}</div>
          <div>track: {cam.track ? 'live' : 'none'}</div>
          <div>size: {cam.caps.width ?? '—'}×{cam.caps.height ?? '—'}</div>
          <div>fps: {cam.caps.frameRate ?? '—'}</div>
          <div>zoom: {cam.caps.zoom ? 'yes' : 'not reported'}</div>
          <div>torch: {cam.caps.torch ? 'yes' : 'no'}</div>
          <div>focus: {cam.caps.focusMode ? 'yes' : 'not reported'}</div>
          <div>HEIC / RAW / Live Photo: not available to browsers — captured as JPEG instead.</div>
        </div>
      )}
    </div>
  )
}

function getStateHelpers() {
  const mod = { updateSettings: async (p: Partial<Settings>) => (await import('../lib/store')).updateSettings(p), setActiveCase: (id: string | null) => void import('../lib/store').then((m) => m.setActiveCase(id)) }
  return mod
}
