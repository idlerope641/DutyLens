import { useEffect, useRef, useState } from 'react'
import { useStore, setScreen, getState, mediaUrl, trash, assignCase, setSel, type State } from '../lib/store'
import { fmtDay, fmtTime, fmtDateTime, humanBytes } from '../lib/media'
import Icon from '../components/Icon'
import type { MediaRecord } from '../lib/types'

export function Thumb({ rec, size }: { rec: MediaRecord; size?: number }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void mediaUrl(rec).then((u) => {
      if (live) setUrl(u)
    })
    return () => {
      live = false
    }
  }, [rec.id, rec.edit?.updatedAt])
  if (!url) return <span className="dim tiny" style={{ display: 'grid', placeItems: 'center', width: '100%', height: '100%' }}>{rec.kind === 'video' ? '▶' : '…'}</span>
  if (rec.kind === 'video') {
    return (
      <span style={{ position: 'relative', width: '100%', height: '100%', display: 'block' }}>
        <video src={url} muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </span>
    )
  }
  return <img src={url} alt="" width={size} loading="lazy" decoding="async" />
}

export default function Library() {
  const media = useStore((s: State) => s.media)
  const cases = useStore((s: State) => s.cases)
  const sel = useStore((s: State) => s.sel)
  const screen = useStore((s: State) => s.screen)

  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'new' | 'old'>('new')
  const [filter, setFilter] = useState<'all' | 'favorites' | 'unassigned' | 'trash' | 'case'>('all')
  const [caseFilter, setCaseFilter] = useState<string | null>(null)
  const [viewer, setViewer] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [trashItems, setTrashItems] = useState<MediaRecord[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    import('../lib/idb').then(async ({ idb }) => {
      const all = await idb.all<MediaRecord>('media')
      setTrashItems(all.filter((m) => m.deletedAt))
    })
  }, [media.length, filter])

  const caseOf = (id: string | null) => (id ? cases.find((c) => c.id === id) : null)

  let list = filter === 'trash' ? trashItems : media
  if (filter === 'favorites') list = list.filter((m) => m.favorite)
  if (filter === 'unassigned') list = list.filter((m) => !m.caseId)
  if (filter === 'case' && caseFilter) list = list.filter((m) => m.caseId === caseFilter)
  if (query.trim()) {
    const q = query.trim().toLowerCase()
    list = list.filter((m) => {
      const c = caseOf(m.caseId)
      return m.mime.includes(q) || (c?.number.toLowerCase().includes(q) ?? false) || (c?.title?.toLowerCase().includes(q) ?? false) || String(new Date(m.createdAt).toLocaleDateString()).includes(q)
    })
  }
  list = [...list].sort((a, b) => (sort === 'new' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt))

  const groups: { day: string; items: MediaRecord[] }[] = []
  for (const m of list) {
    const day = fmtDay(m.createdAt)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(m)
    else groups.push({ day, items: [m] })
  }

  const toggle = (id: string) => {
    setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])
  }

  return (
    <div className="screen">
      <header className="masthead">
        <div>
          <h1 className="name" style={{ fontSize: 27 }}>Library</h1>
          <p className="small muted">
            {media.length} item{media.length === 1 ? '' : 's'} · offline · never in your Camera Roll
          </p>
        </div>
        <div className="row">
          <button className="icon-btn" aria-label="Import from Files or Photos" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" />
          </button>
          <button className="icon-btn" aria-label="Camera" onClick={() => setScreen('camera')}>
            <Icon name="camera" />
          </button>
        </div>
      </header>

      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (!files.length) return
          const { addImportedFiles } = await import('../lib/store')
          await addImportedFiles(files, filter === 'case' ? caseFilter : null)
        }}
      />

      <div className="card tight" style={{ marginBottom: 12 }}>
        <div className="row">
          <Icon name="search" />
          <input className="grow" placeholder="Search case, date or type" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search library" />
          {query && (
            <button className="icon-btn" style={{ width: 30, height: 30 }} aria-label="Clear search" onClick={() => setQuery('')}>
              <Icon name="close" />
            </button>
          )}
        </div>
      </div>

      <div className="chips" style={{ marginBottom: 12 }}>
        {(['all', 'favorites', 'unassigned', 'trash'] as const).map((f) => (
          <button key={f} className={`chip ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
            {f === 'all' ? 'All' : f === 'favorites' ? 'Favorites' : f === 'unassigned' ? 'Unassigned' : 'Recently Deleted'}
          </button>
        ))}
        {cases.filter((c) => !c.archived).slice(0, 3).map((c) => (
          <button
            key={c.id}
            className={`chip ${filter === 'case' && caseFilter === c.id ? 'on' : ''}`}
            onClick={() => {
              setFilter('case')
              setCaseFilter(c.id)
            }}
          >
            {c.number}
          </button>
        ))}
        <button className="chip" onClick={() => setSort(sort === 'new' ? 'old' : 'new')}>
          {sort === 'new' ? 'Newest' : 'Oldest'}
        </button>
      </div>

      {sel.length > 0 && (
        <div className="card tight row" style={{ marginBottom: 12, position: 'sticky', top: 6, zIndex: 5 }}>
          <strong className="small">{sel.length} selected</strong>
          <span className="grow" />
          <button className="btn ghost tiny" onClick={async () => {
            const { shareItems } = await import('../lib/export')
            await shareItems(getState().media.filter((m) => sel.includes(m.id)))
          }}>
            <Icon name="share" /> Share
          </button>
          <button className="btn ghost tiny" onClick={() => setPicking(true)}>
            <Icon name="folder" /> Case
          </button>
          {filter === 'trash' ? (
            <button className="btn ghost tiny" onClick={async () => {
              const { restore } = await import('../lib/store')
              await restore(sel)
            }}>
              <Icon name="restore" /> Restore
            </button>
          ) : (
            <button className="btn ghost tiny danger" onClick={() => void trash(sel)}>
              <Icon name="trash" />
            </button>
          )}
          <button className="btn ghost tiny" onClick={() => setSel([])}>
            <Icon name="close" />
          </button>
        </div>
      )}

      {filter === 'trash' && (
        <p className="tiny dim" style={{ marginBottom: 10 }}>
          Deleted items stay here until you delete them permanently. Case folders never delete media.
        </p>
      )}

      {groups.length === 0 ? (
        <div className="empty">
          <Icon name="photo" />
          <h3>{filter === 'trash' ? 'Nothing deleted' : 'No media yet'}</h3>
          <p>{filter === 'trash' ? 'Deleted photos and videos will show here.' : 'Open the camera to capture your first item, or import from Files or Photos.'}</p>
          <button className="btn primary" style={{ marginTop: 16 }} onClick={() => setScreen('camera')}>
            <Icon name="camera" /> Open camera
          </button>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.day}>
            <h2 className="date-head">
              <span>{g.day}</span>
              <span className="dim">{g.items.length}</span>
            </h2>
            <div className="grid">
              {g.items.map((m) => (
                <button
                  key={m.id}
                  className={`tile ${sel.includes(m.id) ? 'on' : ''}`}
                  onClick={() => (sel.length ? toggle(m.id) : setViewer(m.id))}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    toggle(m.id)
                  }}
                  aria-label={`Open item from ${fmtTime(m.createdAt)}`}
                >
                  <Thumb rec={m} />
                  {m.kind === 'video' && <span className="badge">▶ {Math.round(m.durationSec ?? 0)}s</span>}
                  {m.edit && <span className="badge" style={{ left: 'auto', right: 5 }}>EDITED</span>}
                  {m.encrypted && <span className="badge" style={{ top: 'auto', bottom: 30, left: 5 }}>🔒</span>}
                  {m.checksumBad && <span className="badge" style={{ background: '#8c201e', top: 'auto', bottom: 5, left: 5 }}>CHECKSUM</span>}
                  <span className="sel">{sel.includes(m.id) && <Icon name="check" />}</span>
                </button>
              ))}
            </div>
          </section>
        ))
      )}

      {viewer && <Viewer id={viewer} onClose={() => setViewer(null)} />}
      {picking && (
        <CasePicker
          onClose={() => setPicking(false)}
          onPick={async (caseId) => {
            await assignCase(sel, caseId)
            setPicking(false)
          }}
        />
      )}
      {screen === 'library' && trashItems.length > 0 && filter === 'trash' && (
        <div style={{ marginTop: 18 }}>
          <button className="btn wide danger" onClick={async () => {
            const { purge } = await import('../lib/store')
            await purge(sel.length ? sel : trashItems.map((t) => t.id))
          }}>
            <Icon name="trash" /> Delete {sel.length ? `${sel.length} ` : 'all '}permanently
          </button>
        </div>
      )}
    </div>
  )
}

function CasePicker({ onClose, onPick }: { onClose: () => void; onPick: (id: string | null) => void }) {
  const cases = useStore((s: State) => s.cases)
  return (
    <div className="modal-wrap" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Assign to a case</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="stack">
          <button className="list-btn" onClick={() => onPick(null)}>
            <Icon name="folder" /> <span>Unassigned</span>
          </button>
          {cases.filter((c) => !c.archived).map((c) => (
            <button key={c.id} className="list-btn" onClick={() => onPick(c.id)}>
              <Icon name="case" />
              <span className="grow">
                <strong>{c.number}</strong>
                {c.title && <span className="small dim" style={{ display: 'block' }}>{c.title}</span>}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Viewer({ id, onClose }: { id: string; onClose: () => void }) {
  const media = useStore((s: State) => s.media)
  const cases = useStore((s: State) => s.cases)
  const [url, setUrl] = useState<string | null>(null)
  const [meta, setMeta] = useState(false)
  const [zoom, setZoom] = useState(1)
  const rec = media.find((m) => m.id === id)
  const index = media.findIndex((m) => m.id === id)

  useEffect(() => {
    let live = true
    if (!rec) return
    void mediaUrl(rec).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [id, rec?.edit?.updatedAt])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight' && index > 0) navigate(media[index - 1].id)
      if (e.key === 'ArrowLeft' && index < media.length - 1) navigate(media[index + 1].id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function navigate(next: string) {
    setUrl(null)
    setZoom(1)
    onClose()
    setTimeout(() => window.dispatchEvent(new CustomEvent('dl-open', { detail: next })), 0)
  }

  if (!rec) return null
  const c = rec.caseId ? cases.find((x) => x.id === rec.caseId) : null

  return (
    <div className="viewer">
      <div className="viewer-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Close viewer" style={{ background: 'rgba(255,255,255,.14)' }}>
          <Icon name="back" />
        </button>
        <div className="grow">
          <div className="small mono" style={{ opacity: 0.85 }}>{fmtDateTime(rec.createdAt)}</div>
          <div className="tiny" style={{ opacity: 0.6 }}>
            {c ? `Case ${c.number}` : 'Unassigned'} · {index + 1} of {media.length}
          </div>
        </div>
        {rec.encrypted && <span className="pill">🔒 encrypted</span>}
      </div>
      <div
        className="viewer-body"
        onDoubleClick={() => setZoom(zoom > 1 ? 1 : 2.4)}
      >
        {url ? (
          rec.kind === 'video' ? (
            <video src={url} controls playsInline autoPlay style={{ transform: `scale(${zoom})` }} />
          ) : (
            <img src={url} alt="" style={{ transform: `scale(${zoom})` }} />
          )
        ) : (
          <span className="dim">{rec.missing ? 'File missing from storage' : 'Loading…'}</span>
        )}
        {meta && (
          <div className="meta-panel" onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ marginBottom: 8 }}>
              <strong>Metadata</strong>
              <span className="grow" />
              <button className="icon-btn" onClick={() => setMeta(false)} style={{ background: 'rgba(255,255,255,.14)' }} aria-label="Hide metadata">
                <Icon name="close" />
              </button>
            </div>
            <MetaRow k="Captured" v={fmtDateTime(rec.createdAt)} />
            <MetaRow k="Source" v={rec.source === 'integrated' ? 'DutyLens camera' : rec.source === 'system' ? 'System camera' : 'Imported'} />
            <MetaRow k="Case" v={c ? `${c.number}${c.title ? ' · ' + c.title : ''}` : 'Unassigned'} />
            <MetaRow k="Type" v={`${rec.mime}${rec.ext ? ' .' + rec.ext : ''}`} />
            <MetaRow k="Pixels" v={rec.width ? `${rec.width} × ${rec.height}` : 'not read'} />
            <MetaRow k="Size" v={humanBytes(rec.bytes)} />
            <MetaRow k="SHA-256" v={<span className="mono tiny" style={{ wordBreak: 'break-all' }}>{rec.sha256}</span>} />
            <MetaRow k="Verified" v={new Date(rec.verifiedAt).toLocaleString()} />
            <MetaRow k="Storage" v={rec.encrypted ? 'Encrypted (AES-GCM)' : 'Plain in private storage'} />
            {rec.exif.fromExif ? (
              <>
                {rec.exif.make && <MetaRow k="Camera make" v={rec.exif.make} />}
                {rec.exif.model && <MetaRow k="Camera model" v={rec.exif.model} />}
                {rec.exif.lens && <MetaRow k="Lens" v={rec.exif.lens} />}
                {rec.exif.fNumber ? <MetaRow k="Aperture" v={`f/${rec.exif.fNumber}`} /> : null}
                {rec.exif.exposureTime ? <MetaRow k="Exposure" v={`1/${Math.round(1 / rec.exif.exposureTime)} s`} /> : null}
                {rec.exif.iso ? <MetaRow k="ISO" v={String(rec.exif.iso)} /> : null}
              </>
            ) : (
              <MetaRow k="EXIF" v="not present (browser canvas capture)" />
            )}
            <MetaRow k="Edited" v={rec.edit ? 'Yes — original preserved' : 'No'} />
          </div>
        )}
      </div>
      <div className="viewer-foot">
        <button onClick={async () => {
          const { toggleFavorite } = await import('../lib/store')
          await toggleFavorite(rec.id)
        }}>
          <Icon name="star" /> {rec.favorite ? 'Unfavorite' : 'Favorite'}
        </button>
        <button onClick={async () => {
          const { shareItems } = await import('../lib/export')
          await shareItems([rec])
        }}>
          <Icon name="share" /> Share
        </button>
        <button onClick={() => setMeta((v) => !v)}>
          <Icon name="info" /> Details
        </button>
        <button onClick={async () => {
          window.dispatchEvent(new CustomEvent('dl-edit', { detail: rec.id }))
          onClose()
        }}>
          <Icon name="sliders" /> Edit
        </button>
        <button onClick={async () => {
          await trash([rec.id])
          onClose()
        }}>
          <Icon name="trash" /> Delete
        </button>
      </div>
    </div>
  )
}

function MetaRow({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="meta-row">
      <span>{k}</span>
      <span style={{ textAlign: 'right' }}>{v}</span>
    </div>
  )
}
