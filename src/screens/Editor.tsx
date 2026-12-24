import { useEffect, useRef, useState } from 'react'
import { useStore, readPlain, saveEdit, toast } from '../lib/store'
import Icon from '../components/Icon'
import type { Annotation, EditRecipe } from '../lib/types'

const BLANK: EditRecipe = { rotate: 0, straighten: 0, crop: null, brightness: 100, contrast: 100, exposure: 100, highlights: 100, shadows: 100, saturation: 100, sharpness: 0, annotate: [], updatedAt: 0 }

type Tool = 'none' | 'arrow' | 'box' | 'text' | 'redact'

export default function Editor({ id, onClose }: { id: string; onClose: () => void }) {
  const media = useStore((s) => s.media)
  const rec = media.find((m) => m.id === id)
  const [recipe, setRecipe] = useState<EditRecipe>(rec?.edit ?? BLANK)
  const [src, setSrc] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>('none')
  const [color, setColor] = useState('#ff3b30')
  const [drag, setDrag] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  const [cropMode, setCropMode] = useState(false)
  const [crop, setCrop] = useState({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 })
  const [note, setNote] = useState('')
  const stageRef = useRef<HTMLDivElement>(null)
  const imgSize = useRef({ w: 0, h: 0 })

  useEffect(() => {
    let live = true
    if (!rec) return
    void readPlain(rec).then((b) => {
      if (!b || !live) return
      setSrc(URL.createObjectURL(b))
    })
    return () => {
      live = false
    }
  }, [id])

  if (!rec) return null
  const dirty = JSON.stringify(recipe) !== JSON.stringify(rec.edit ?? BLANK)

  function point(e: React.PointerEvent) {
    const box = stageRef.current?.getBoundingClientRect()
    if (!box) return { x: 0, y: 0 }
    return { x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)) }
  }

  function down(e: React.PointerEvent) {
    if (cropMode) return
    if (tool === 'none') return
    const p = point(e)
    if (tool === 'text') {
      const text = note.trim()
      if (!text) return toast('Type the label text first', 'warn')
      setRecipe((r) => ({ ...r, annotate: [...r.annotate, { id: String(Math.random()), kind: 'text', color, x1: p.x, y1: p.y, x2: p.x, y2: p.y, text }] }))
      setNote('')
      return
    }
    setDrag({ x1: p.x, y1: p.y, x2: p.x, y2: p.y })
  }

  function move(e: React.PointerEvent) {
    if (!drag) return
    const p = point(e)
    setDrag({ ...drag, x2: p.x, y2: p.y })
  }

  function up() {
    if (!drag) return
    const kind = tool === 'arrow' ? 'arrow' : tool === 'box' ? 'box' : 'redact'
    if (Math.abs(drag.x2 - drag.x1) > 0.01 && Math.abs(drag.y2 - drag.y1) > 0.01) {
      setRecipe((r) => ({ ...r, annotate: [...r.annotate, { id: String(Math.random()), kind, color, ...drag } as Annotation] }))
    }
    setDrag(null)
  }

  async function save() {
    const next = { ...recipe, updatedAt: Date.now() }
    if (cropMode) {
      setRecipe(next)
      next.crop = crop
    }
    await saveEdit(rec!.id, { ...next, crop: cropMode ? crop : next.crop })
    toast('Edit saved as a derivative — the original is untouched')
    onClose()
  }

  function reset() {
    setRecipe(BLANK)
    setCrop({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 })
    setCropMode(false)
  }

  const filter = `brightness(${recipe.brightness * (recipe.exposure / 100)}%) contrast(${recipe.contrast}%) saturate(${recipe.saturation}%)`

  return (
    <div className="viewer">
      <div className="viewer-bar">
        <button className="icon-btn" style={{ background: 'rgba(255,255,255,.14)' }} onClick={onClose} aria-label="Close editor">
          <Icon name="close" />
        </button>
        <strong className="grow small">Edit</strong>
        <button className="btn" style={{ minHeight: 34, background: 'rgba(255,255,255,.16)', borderColor: 'transparent', color: '#fff' }} onClick={reset}>
          Reset
        </button>
        <button className="btn primary" style={{ minHeight: 34 }} onClick={save} disabled={!dirty && !cropMode}>
          Save
        </button>
      </div>

      <div
        className="viewer-body"
        ref={stageRef}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
        style={{ cursor: tool === 'none' ? 'default' : 'crosshair' }}
      >
        <div style={{ position: 'relative', maxWidth: '100%', maxHeight: '100%', transform: `rotate(${recipe.rotate + recipe.straighten}deg)` }}>
          {src && (
            <img
              src={src}
              alt=""
              draggable={false}
              style={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', filter, userSelect: 'none' }}
              onLoad={(e) => {
                imgSize.current = { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }
              }}
            />
          )}
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            {recipe.annotate.map((a) => (
              <Mark key={a.id} a={a} />
            ))}
            {drag && <Mark a={{ id: 'live', kind: tool === 'arrow' ? 'arrow' : tool === 'box' ? 'box' : 'redact', color, ...drag }} />}
          </div>
          {cropMode && (
            <div
              style={{
                position: 'absolute',
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
                border: '1.5px dashed #fff',
                boxShadow: '0 0 0 9999px rgba(0,0,0,.45)',
                pointerEvents: 'none',
              }}
            />
          )}
        </div>
      </div>

      {cropMode && (
        <div style={{ padding: '10px 14px', background: 'rgba(10,14,20,.92)' }}>
          {(['x', 'y', 'w', 'h'] as const).map((k) => (
            <label key={k} className="row tiny" style={{ color: 'rgba(255,255,255,.7)', gap: 8, marginBottom: 4 }}>
              <span style={{ width: 14, textTransform: 'uppercase' }}>{k}</span>
              <input
                className="slider"
                type="range"
                min={0}
                max={k === 'w' || k === 'h' ? 1 : 0.9}
                step={0.005}
                value={crop[k]}
                onChange={(e) => setCrop((c) => ({ ...c, [k]: Number(e.target.value) }))}
              />
            </label>
          ))}
        </div>
      )}

      <div style={{ padding: '10px 14px', background: 'rgba(10,14,20,.92)', borderTop: '1px solid rgba(255,255,255,.1)' }}>
        <div className="chips" style={{ marginBottom: 8 }}>
          <button className={`chip ${cropMode ? 'on' : ''}`} onClick={() => setCropMode(!cropMode)}>
            <Icon name="crop" /> Crop
          </button>
          <button className="chip" onClick={() => setRecipe((r) => ({ ...r, rotate: (r.rotate + 90) % 360 }))}>⟳ Rotate</button>
          <button className={`chip ${tool === 'arrow' ? 'on' : ''}`} onClick={() => setTool(tool === 'arrow' ? 'none' : 'arrow')}>
            <Icon name="arrow" /> Arrow
          </button>
          <button className={`chip ${tool === 'box' ? 'on' : ''}`} onClick={() => setTool(tool === 'box' ? 'none' : 'box')}>
            <Icon name="box" /> Box
          </button>
          <button className={`chip ${tool === 'text' ? 'on' : ''}`} onClick={() => setTool(tool === 'text' ? 'none' : 'text')}>
            <Icon name="text" /> Text
          </button>
          <button className={`chip ${tool === 'redact' ? 'on' : ''}`} onClick={() => setTool(tool === 'redact' ? 'none' : 'redact')}>
            <Icon name="eyes" /> Redact
          </button>
          {['#ff3b30', '#ffd60a', '#0a84ff', '#ffffff', '#000000'].map((c) => (
            <button key={c} className="chip" style={{ background: c, width: 34, borderColor: color === c ? '#fff' : 'transparent' }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />
          ))}
        </div>
        {(tool === 'text') && <input className="input" placeholder="Label text, then tap the photo" value={note} onChange={(e) => setNote(e.target.value)} style={{ background: 'rgba(255,255,255,.1)', marginBottom: 8 }} />}
        <p className="tiny" style={{ color: 'rgba(255,255,255,.45)', marginBottom: 6 }}>
          Redaction is burned into the saved copy, so hidden detail is really gone. Markup colours mark up; original preserved.
        </p>
        {(
          [
            ['Brightness', 'brightness', 40, 160],
            ['Contrast', 'contrast', 40, 200],
            ['Exposure', 'exposure', 40, 200],
            ['Highlights', 'highlights', 40, 160],
            ['Shadows', 'shadows', 40, 200],
            ['Saturation', 'saturation', 0, 200],
            ['Straighten', 'straighten', -15, 15],
            ['Sharpness', 'sharpness', 0, 100],
          ] as [string, keyof EditRecipe, number, number][]
        ).map(([label, key, min, max]) => (
          <label key={key} className="row tiny" style={{ color: 'rgba(255,255,255,.7)', gap: 8 }}>
            <span style={{ width: 74 }}>{label}</span>
            <input className="slider" type="range" min={min} max={max} value={Number(recipe[key])} onChange={(e) => setRecipe((r) => ({ ...r, [key]: Number(e.target.value) }))} />
            <span className="mono" style={{ width: 34, textAlign: 'right' }}>{Math.round(Number(recipe[key]))}</span>
          </label>
        ))}
        {recipe.annotate.length > 0 && (
          <button className="btn ghost" style={{ color: '#fff', borderColor: 'rgba(255,255,255,.25)', marginTop: 8, minHeight: 34 }} onClick={() => setRecipe((r) => ({ ...r, annotate: r.annotate.slice(0, -1) }))}>
            Undo last mark
          </button>
        )}
      </div>
    </div>
  )
}

function Mark({ a }: { a: Annotation }) {
  const style: React.CSSProperties = { position: 'absolute', pointerEvents: 'none' }
  const x = Math.min(a.x1, a.x2) * 100
  const y = Math.min(a.y1, a.y2) * 100
  const w = Math.abs(a.x2 - a.x1) * 100
  const h = Math.abs(a.y2 - a.y1) * 100
  if (a.kind === 'text') {
    return (
      <span style={{ ...style, left: `${a.x1 * 100}%`, top: `${a.y1 * 100}%`, color: a.color, fontWeight: 700, fontSize: 15, textShadow: '0 1px 4px rgba(0,0,0,.8)', whiteSpace: 'nowrap' }}>
        {a.text}
      </span>
    )
  }
  if (a.kind === 'redact') return <span style={{ ...style, left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, background: '#000', opacity: 0.92 }} />
  if (a.kind === 'box') return <span style={{ ...style, left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%`, border: `2px solid ${a.color}` }} />
  return (
    <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }}>
      <defs>
        <marker id={`h-${a.id}`} markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
          <path d="M0,0 L6,3 L0,6" fill={a.color} />
        </marker>
      </defs>
      <line x1={`${a.x1 * 100}%`} y1={`${a.y1 * 100}%`} x2={`${a.x2 * 100}%`} y2={`${a.y2 * 100}%`} stroke={a.color} strokeWidth={3} markerEnd={`url(#h-${a.id})`} />
    </svg>
  )
}
