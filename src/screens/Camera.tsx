import { useCallback, useEffect, useRef, useState } from 'react'
import { useCamera, pickRecorderMime, zoomRange, takePhoto } from '../lib/camera'
import { useStore, saveCapture, toast, resetSave, setScreen, mediaUrl, updateSettings } from '../lib/store'
import { storageWarnLevel } from '../lib/store'
import { isIOS } from '../lib/media'
import Icon from '../components/Icon'
import { openCapture } from '../lib/capture'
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
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const holdTimer = useRef<number>()
  const holdLoop = useRef<number>()
  const pinch = useRef<{ dist: number; zoom: number } | null>(null)
  const pinchHide = useRef<number>()
  const pinchedAt = useRef(0)
  const [zoomReadout, setZoomReadout] = useState<number | null>(null)
  const [digital, setDigital] = useState(1)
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
  // Sheet until the camera is actually granted, then the in-app one. That keeps
  // the prompt off the launch path: it is asked once, quietly, after a shot.
  const [previewAllowed, setPreviewAllowed] = useState(false)
  useEffect(() => {
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((p) => {
        setPreviewAllowed(p.state === 'granted')
        p.onchange = () => setPreviewAllowed(p.state === 'granted')
      })
      .catch(() => undefined)
  }, [])

  // Stock camera only: the page never opens a stream, so iOS has nothing to
  // ask permission for and no dialog ever appears.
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
    // Ask the browser first: only start silently when it will not prompt.
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((p) => {
        if (p.state === 'denied') return setPreviewAsked(false)
        setPreviewAsked(true)
        void cam.start()
      })
      .catch(() => {
        setPreviewAsked(true)
        void cam.start()
      })
    return () => cam.stop()
    // mode is in here so switching to photos re-negotiates at photo size
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.captureMethod, mode, previewAllowed])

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
    // Coming back with focus but no file means the camera was cancelled: leave
    // the empty screen rather than stranding the person on a black frame.
    let back = 0
    const onFocus = () => {
      if (!system) return
      window.clearTimeout(back)
      back = window.setTimeout(() => {
        if (!document.querySelector('.sheet')) setScreen('library')
      }, 900)
    }
    const onCaptured = () => window.clearTimeout(back)
    window.addEventListener('focus', onFocus)
    window.addEventListener('dl-captured', onCaptured)
    return () => {
      window.clearTimeout(back)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('dl-captured', onCaptured)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [system])

  useEffect(() => {
    if (system || !cam.stream || !settings.autoEvery || recording) return
    const t = window.setInterval(() => void shoot(), settings.autoEvery * 1000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [system, cam.stream, settings.autoEvery, recording])

  useEffect(() => {
    // The shot is already stored by the time this fires; asking now is not in
    // the way. A refusal just leaves the sheet in charge.
    if (system || previewAllowed) return
    const warm = async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: true })
        s.getTracks().forEach((t) => t.stop())
        setPreviewAllowed(true)
      } catch {
        /* they can decline; the sheet still works */
      }
    }
    window.addEventListener('dl-captured', warm)
    return () => window.removeEventListener('dl-captured', warm)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewAllowed, system])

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

  useEffect(() => () => window.clearTimeout(pinchHide.current), [])

  useEffect(() => {
    if (!cam.stream) {
      setDigital(1)
      setZoomReadout(null)
    }
  }, [cam.stream])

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

  const openPhoneCamera = useCallback(() => {
    openCapture(mode === 'video' || mode === 'slo' || mode === 'time' ? 'video' : 'photo')
  }, [mode])

  const zoomRangeVals = zoomRange(cam.track)
  const stopped = !!cam.error
  const opticalMax = zoomRangeVals?.[1] ?? null
  const maxZoom = opticalMax ?? 4
  // Ultra-wide lenses report a minimum below 1; a crop can never go under it.
  const minZoom = opticalMax ? cam.caps.zoom?.min ?? 1 : 1
  // Without a reported zoom range the magnification is a crop, so it is applied
  // here and cut in at capture time. With one, the camera does it properly.
  const zoomNow = opticalMax ? cam.zoom : digital
  // With real optical zoom the frames are already magnified by the camera; only
  // the crop zoom has to be drawn here.
  const previewScale = opticalMax ? 1 : digital
  const mirrorHere = cam.facing === 'user' && settings.mirrorFront

  const shoot = useCallback(async () => {
    if (system) {
      // The picker is opened from the tap itself and its change event saves the
      // file, so getUserMedia is never touched in this mode.
      if (busy) return
      if (settings.selfTimer) {
        setBusy(true)
        for (let i = settings.selfTimer; i > 0; i--) {
          setCountdown(i)
          await new Promise((r) => setTimeout(r, 1000))
        }
        setCountdown(0)
        setBusy(false)
      }
      openPhoneCamera()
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
            previewScale,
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
  }, [mode, settings, level, system, busy, cam.facing, cam.track, cam.videoRef, cam, previewScale])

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


  function applyZoom(z: number) {
    const clamped = Math.min(maxZoom, Math.max(minZoom, z))
    if (opticalMax) cam.setZoom(clamped)
    else setDigital(clamped)
    setZoomReadout(clamped)
    window.clearTimeout(pinchHide.current)
    if (!pinch.current) pinchHide.current = window.setTimeout(() => setZoomReadout(null), 900)
  }

  function fingerGap(a: React.Touch, b: React.Touch) {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }

  /** Two fingers on the viewfinder zoom, the way the Camera app does. */
  function onPinchStart(e: React.TouchEvent) {
    if (system || !cam.stream || e.touches.length < 2) return
    pinch.current = { dist: Math.max(1, fingerGap(e.touches[0], e.touches[1])), zoom: zoomNow }
    pinchedAt.current = Date.now()
    window.clearTimeout(holdTimer.current)
    window.clearInterval(holdLoop.current)
    window.clearTimeout(pinchHide.current)
    setZoomReadout(zoomNow)
  }

  function onPinchMove(e: React.TouchEvent) {
    const from = pinch.current
    if (!from || e.touches.length < 2) return
    e.preventDefault()
    const next = Math.min(maxZoom, Math.max(minZoom, (from.zoom * fingerGap(e.touches[0], e.touches[1])) / from.dist))
    pinchedAt.current = Date.now()
    if (Math.abs(next - zoomNow) < 0.02) return
    if (opticalMax) cam.setZoom(next)
    else setDigital(next)
    setZoomReadout(next)
  }

  function onPinchEnd() {
    if (!pinch.current) return
    pinch.current = null
    pinchedAt.current = Date.now()
    window.clearTimeout(pinchHide.current)
    pinchHide.current = window.setTimeout(() => setZoomReadout(null), 900)
  }

  return (
    <div
      className="cam"
      onTouchStart={(e) => {
        swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      }}
      onTouchEnd={(e) => {
        const from = swipe.current
        swipe.current = null
        // A pinch ends with a finger in a different place than it started.
        if (!from || sheet || Date.now() - pinchedAt.current < 400) return
        const dx = e.changedTouches[0].clientX - from.x
        const dy = Math.abs(e.changedTouches[0].clientY - from.y)
        if (dx > 70 && dy < 60) setScreen('library')
      }}
    >
      <div
        className={`viewfinder ${cam.facing === 'user' && settings.mirrorFront ? 'mirror' : ''}`}
        onTouchStart={onPinchStart}
        onTouchMove={onPinchMove}
        onTouchEnd={onPinchEnd}
        onClick={() => {
          if (Date.now() - pinchedAt.current < 500) return
          if (!system && cam.stream && !recording) void shoot()
        }}
        onPointerDown={(e) => {
          if (system || !cam.stream || recording) return
          if (!e.isPrimary) {
            window.clearTimeout(holdTimer.current)
            window.clearInterval(holdLoop.current)
            return
          }
          holdTimer.current = window.setTimeout(() => {
            holdLoop.current = window.setInterval(() => void shoot(), 260)
          }, 420)
        }}
        onPointerUp={() => {
          window.clearTimeout(holdTimer.current)
          window.clearInterval(holdLoop.current)
        }}
        onPointerLeave={() => {
          window.clearTimeout(holdTimer.current)
          window.clearInterval(holdLoop.current)
        }}
      >
        <video
          ref={cam.videoRef}
          playsInline
          muted
          autoPlay
          hidden={system}
          style={mirrorHere ? { transform: `scaleX(-1) scale(${previewScale})` } : { transform: `scale(${previewScale})` }}
        />
        {zoomReadout != null && <span className="zoom-readout">{zoomReadout.toFixed(1)}x</span>}

        {system && (
          <button className="sheet-stage" onClick={() => openPhoneCamera()} aria-label="Open the iPhone camera">
            {lastUrl ? (
              <img className="sheet-backdrop" src={lastUrl} alt="" />
            ) : (
              <span className="sheet-invite">
                <Icon name="camera" />
                Tap to open the iPhone camera
              </span>
            )}
          </button>
        )}
        {system && (
          <button
            className="sheet-switch"
            onClick={(e) => {
              e.stopPropagation()
              void updateSettings({ captureMethod: 'integrated' })
            }}
          >
            <Icon name="plusminus" /> Use the in-app camera and its zoom
          </button>
        )}
        {!system && <div className="grid-overlay">
          <i style={{ left: '33.33%', top: 0, bottom: 0, width: 1 }} />
          <i style={{ left: '66.66%', top: 0, bottom: 0, width: 1 }} />
          <i style={{ top: '33.33%', left: 0, right: 0, height: 1 }} />
          <i style={{ top: '66.66%', left: 0, right: 0, height: 1 }} />
        </div>}
        {!system && settings.level && <div className="level-line"><b /></div>}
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
      </div>

      {!system && !cam.stream && !cam.error && !previewAsked && (
        <div className="cam-error">
          <div>
            <h3>{previewAsked ? 'Starting the preview…' : 'Preview is off'}</h3>
            <p>
              {previewAsked
                ? 'Waiting for the camera. Allow it when iOS asks and the picture appears.'
                : 'The in-app preview needs camera permission. Nothing is asked until you tap, and the iPhone camera mode above never asks at all.'}
            </p>
            {!previewAsked && <p className="dim tiny">Blocked earlier? Settings › Safari › Camera, or tap below.</p>}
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
        <button className="glass-pill round" onClick={system ? cam.flipOnly : cam.flip} aria-label="Switch camera">
          <Icon name="flip" />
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

        {!system && (
          <div className="zoom-bar">
            {ZOOMS.filter((z) => z >= minZoom && z <= Math.max(4, Math.ceil(maxZoom))).map((z) => (
              <button
                key={z}
                className={`zoom ${Math.abs(zoomNow - z) < 0.28 ? 'on' : ''}`}
                onClick={() => applyZoom(z)}
                aria-label={`Zoom ${z === 1 ? '1x' : z}`}
              >
                {z === 1 ? '1x' : z}
              </button>
            ))}
          </div>
        )}

        {system && lastUrl && (
          <p className="cam-hint">Tap to shoot again</p>
        )}
        <button
          className={`shutter ${recording ? 'rec' : ''}`}
          onClick={onShutter}
          disabled={busy || !!cam.error}
          aria-label={recording ? 'Stop recording' : mode === 'photo' ? 'Take photo' : 'Start recording'}
        >
          <span className="dot" />
        </button>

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

          <div className="seg" role="tablist" aria-label="Mode">
            {(['video', 'photo'] as Mode[]).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                className={mode === m ? 'on' : ''}
                onClick={() => !recording && setMode(m)}
              >
                {m === 'photo' ? 'PHOTO' : 'VIDEO'}
              </button>
            ))}
          </div>

          <button className="flip-btn" onClick={() => setSheet(true)} aria-label="Capture settings">
            <Icon name="dots" />
          </button>
        </div>


        {!system && <div className="row" style={{ justifyContent: 'center', gap: 14, fontSize: 11, color: 'rgba(255,255,255,.55)' }}>
          <button onClick={() => void import('../lib/store').then(({ updateSettings }) => updateSettings({ grid: !settings.grid }))} style={{ color: settings.grid ? '#f2c14e' : undefined }} aria-label="Grid">
            <Icon name="grid" />
          </button>
          <button onClick={() => void import('../lib/store').then(({ updateSettings }) => updateSettings({ burst: !settings.burst }))} style={{ color: settings.burst ? '#f2c14e' : undefined }} aria-label="Burst">
            <Icon name="bolt" /> {settings.burst ? 'B' : ''}
          </button>
          <SystemCaptureButton small />
        </div>}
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

      <div className="ctl-grid">
        {([
          ['aspect', 'Aspect', 'crop'],
          ['timer', 'Timer', 'timer'],
          ['look', 'Style', 'sparkle'],
          ['format', 'Format', 'grid'],
        ] as const).map(([id, label, icon]) => {
          const value =
            id === 'aspect' ? (settings.aspect === 'original' ? 'Full' : settings.aspect)
            : id === 'timer' ? (settings.selfTimer ? `${settings.selfTimer}s` : 'Off')
            : id === 'look' ? (settings.look === 'none' ? 'None' : settings.look)
            : id === 'format' ? settings.format.toUpperCase()
            : ''
          return (
            <button
              key={id}
              className={`ctl ${value && value !== 'Off' && value !== 'Full' && value !== 'None' ? 'on' : ''}`}
              onClick={() => {
                if (id === 'aspect') {
                  const order = ['original', '4:3', '16:9', '1:1'] as const
                  const at = order.indexOf(settings.aspect)
                  void updateSettings({ aspect: order[(at + 1) % order.length] })
                } else if (id === 'timer') {
                  const order = [0, 3, 10] as const
                  void updateSettings({ selfTimer: order[(order.indexOf(settings.selfTimer) + 1) % order.length] })
                } else if (id === 'look') {
                  const order = ['none', 'vivid', 'mono', 'warm'] as const
                  void updateSettings({ look: order[(order.indexOf(settings.look) + 1) % order.length] })
                } else {
                  const order = ['jpeg', 'png', 'webp'] as const
                  void updateSettings({ format: order[(order.indexOf(settings.format) + 1) % order.length] })
                }
              }}
            >
              <span className="ctl-dot"><Icon name={icon} /></span>
              <span className="ctl-label">{label}</span>
              {value && <span className="ctl-value">{value}</span>}
            </button>
          )
        })}
      </div>
      <p className="tiny" style={{ opacity: 0.5, margin: '4px 0 14px' }}>
        Applied when the shot is saved. Flash, Live, Exposure, Depth and Night are the phone's own, set in its viewfinder.
      </p>

      <h4>Camera</h4>
      <div className="chips">
        {(['integrated', 'system'] as const).map((m) => (
          <button
            key={m}
            className={`chip ${settings.captureMethod === m ? 'on' : ''}`}
            onClick={() => void updateSettings({ captureMethod: m })}
          >
            {m === 'integrated' ? 'In the app' : 'Phone camera'}
          </button>
        ))}
      </div>
      <p className="tiny" style={{ opacity: 0.55, margin: '6px 0 12px' }}>
        The app keeps shots out of Photos. The phone camera is the system one: stock
        quality, but no zoom control of ours; the in-app viewfinder is the one you can
        pinch.
      </p>

      <h4>Auto</h4>
      <div className="chips">
        {([0, 5, 10] as const).map((n) => (
          <button
            key={n}
            className={`chip ${settings.autoEvery === n ? 'on' : ''}`}
            onClick={() => void updateSettings({ autoEvery: n })}
          >
            {n === 0 ? 'Off' : `Every ${n}s`}
          </button>
        ))}
      </div>
      <p className="tiny" style={{ opacity: 0.55, margin: '6px 0 12px' }}>
        Fires by itself while the preview is up. Tap the frame for one shot, hold it for a burst.
      </p>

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
