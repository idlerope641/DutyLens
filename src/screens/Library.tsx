import { useEffect, useRef, useState } from 'react'
import { useStore, setScreen, getState, mediaUrl, trash, assignCase, setSel, createCase, toggleFavorite, type State } from '../lib/store'
import { fmtDay, fmtTime, fmtLongDate, humanBytes } from '../lib/media'
import { openCapture } from '../lib/capture'
import { CaseForm } from './Cases'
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
  const health = useStore((s: State) => s.health)
  const activeCaseId = useStore((s: State) => s.activeCaseId)
  const activeCase = activeCaseId ? cases.find((c) => c.id === activeCaseId) : null

  const [query, setQuery] = useState('')
  const [sort] = useState<'new' | 'old'>('new')
  const [filter, setFilter] = useState<'all' | 'favorites' | 'unassigned' | 'trash' | 'case'>('all')
  const [caseFilter] = useState<string | null>(null)
  const [viewer, setViewer] = useState<string | null>(null)
  const [creatingCase, setCreatingCase] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [newCase, setNewCase] = useState('')
  const [trashItems, setTrashItems] = useState<MediaRecord[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    import('../lib/idb').then(async ({ idb }) => {
      const all = await idb.all<MediaRecord>('media')
      setTrashItems(all.filter((m) => m.deletedAt))
    })
  }, [media, filter])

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

  // The date under the title follows the scroll: whichever day group is at the
  // top is the one shown, so it reads like a running header.
  const [activeMs, setActiveMs] = useState(0)
  useEffect(() => {
    const find = () => {
      const heads = Array.from(document.querySelectorAll<HTMLElement>('[data-day]'))
      if (!heads.length) return setActiveMs(0)
      let current = Number(heads[0].dataset.day ?? 0)
      for (const h of heads) {
        if (h.getBoundingClientRect().top <= 130) current = Number(h.dataset.day ?? current)
      }
      setActiveMs(current)
    }
    find()
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        find()
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [list.length])

  return (
    <div className="screen">
      <header className={`lib-head${selecting ? ' selecting' : ''}`}>
        {(selecting || list.length > 0) && (
          <button
            className="lib-select"
            onClick={() => {
              if (selecting) {
                setSel([])
                setSelecting(false)
              } else {
                setSelecting(true)
              }
            }}
            aria-label={selecting ? 'Exit selection' : 'Select photos'}
          >
            {selecting ? <Icon name="close" /> : 'Select'}
          </button>
        )}
        <h1 className="lib-title">Duty Photos</h1>
        <p className="lib-date">{fmtLongDate(activeMs || Date.now())}</p>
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

      <div className="lib-search">
        <Icon name="search" />
        <input className="grow" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search library" />
        {query && (
          <button className="icon-btn" style={{ width: 26, height: 26 }} aria-label="Clear search" onClick={() => setQuery('')}>
            <Icon name="close" />
          </button>
        )}
      </div>

      <div className="chips" style={{ marginBottom: 12 }}>
        {([
          ['all', 'All'],
          ['favorites', 'Favourites'],
          ['unassigned', 'Unassigned'],
          ['trash', 'Recently deleted'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            className={`chip ${filter === key ? 'on' : ''}`}
            onClick={() => {
              setFilter(key)
              setSel([])
              setSelecting(false)
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {selecting && (
        <div className="sel-bar">
          <strong className="small">{sel.length} selected</strong>
          <button
            className="btn ghost tiny"
            onClick={() => {
              setSelecting(true)
              setSel(list.map((m) => m.id))
            }}
            disabled={sel.length === list.length}
          >
            All
          </button>
          <span className="grow" />
          <button className="btn ghost tiny" onClick={async () => {
            const { shareItems } = await import('../lib/export')
            await shareItems(getState().media.filter((m) => sel.includes(m.id)))
          }}>
            <Icon name="share" /> Share
          </button>
          <button className="btn ghost tiny" onClick={() => setCreatingCase(true)}>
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
        </div>
      )}

      {filter === 'trash' && (
        <p className="tiny dim" style={{ marginBottom: 10 }}>
          Deleted items stay here until you delete them permanently. Case folders never delete media.
        </p>
      )}

      {groups.length === 0 ? (
        <div className="empty-grid">
          {Array.from({ length: 3 }, (_, i) => (
            <button
              key={i}
              className="tile empty-tile"
              onClick={() => {
                setScreen('camera')
                // the tap itself is the gesture the picker needs
                openCapture('photo')
              }}
              aria-label="Open camera"
            >
              {i === 0 && <Icon name="camera" />}
            </button>
          ))}
          <p className="empty-note">
            {filter === 'trash'
              ? 'Deleted photos and videos will show here.'
              : filter === 'favorites'
                ? 'Favourite an item to keep it here.'
                : 'Nothing here yet. Tap the first square to open the camera.'}
          </p>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.day}>
            <h2 className="date-head" data-day={String(g.items[0]?.createdAt ?? Date.now())}>
              <span>{g.day}</span>
              <span className="dim">{g.items.length}</span>
            </h2>
            <div className="grid">
              {g.items.map((m) => (
                <button
                  key={m.id}
                  className={`tile ${sel.includes(m.id) ? 'on' : ''}`}
                  onClick={() => (selecting ? toggle(m.id) : setViewer(m.id))}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    if (selecting) toggle(m.id)
                    else setMenuFor(m.id)
                  }}
                  aria-label={`Open item from ${fmtTime(m.createdAt)}`}
                >
                  <Thumb rec={m} />
                  {m.kind === 'video' && <span className="badge">▶ {Math.round(m.durationSec ?? 0)}s</span>}
                  {m.edit && <span className="badge" style={{ left: 'auto', right: 5 }}>EDITED</span>}
                  {m.encrypted && <span className="badge" style={{ top: 'auto', bottom: 30, left: 5 }}>🔒</span>}
                  {m.checksumBad && <span className="badge" style={{ background: '#8c201e', top: 'auto', bottom: 5, left: 5 }}>CHECKSUM</span>}
                  {selecting && (
                    <span className={`sel ${sel.includes(m.id) ? 'on' : ''}`}>
                      {sel.includes(m.id) && <Icon name="check" />}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))
      )}


      {menuFor && (
        <div className="sheet" role="dialog" aria-label="Photo actions">
          <div className="row" style={{ marginBottom: 10 }}>
            <strong style={{ fontSize: 15 }}>Photo</strong>
            <span className="grow" />
            <button className="icon-btn" style={{ background: 'rgba(255,255,255,.14)', width: 34, height: 34 }} onClick={() => setMenuFor(null)} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>

          <h4>Add to a case</h4>
          <div className="chips">
            <button
              className="chip"
              onClick={async () => {
                await assignCase([menuFor], null)
                setMenuFor(null)
              }}
            >
              Unassigned
            </button>
            {cases.filter((c) => !c.archived).map((c) => (
              <button
                key={c.id}
                className="chip"
                onClick={async () => {
                  await assignCase([menuFor], c.id)
                  setMenuFor(null)
                }}
              >
                {c.number}
              </button>
            ))}
          </div>

          <div className="row" style={{ marginTop: 10, gap: 6 }}>
            <input
              className="grow"
              placeholder="New case number"
              value={newCase}
              onChange={(e) => setNewCase(e.target.value)}
              style={{ padding: '9px 11px', borderRadius: 10, background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.14)' }}
            />
            <button
              className="btn tiny"
              disabled={!newCase.trim()}
              onClick={async () => {
                const made = await createCase(newCase.trim())
                if (made) await assignCase([menuFor], made.id)
                setNewCase('')
                setMenuFor(null)
              }}
            >
              Create
            </button>
          </div>

          <div className="row" style={{ marginTop: 14, gap: 8 }}>
            <button
              className="btn ghost tiny"
              onClick={async () => {
                await toggleFavorite(menuFor)
                setMenuFor(null)
              }}
            >
              Favourite
            </button>
            <button
              className="btn ghost tiny"
              onClick={async () => {
                await trash([menuFor])
                setMenuFor(null)
              }}
            >
              Delete
            </button>
          </div>
        </div>
      )}
      {viewer && <Viewer id={viewer} onClose={() => setViewer(null)} />}
      {creatingCase && (
        <CaseForm
          compact
          onClose={() => setCreatingCase(false)}
          onAssign={async (id) => {
            await assignCase(sel, id)
            setCreatingCase(false)
            setSel([])
            setSelecting(false)
          }}
          onCreated={async (c) => {
            await assignCase(sel, c.id)
            setCreatingCase(false)
            setSel([])
            setSelecting(false)
          }}
        />
      )}
      {!selecting && filter !== 'trash' && (
        <div className="status-panel">
          <div className="row">
            <span className="small dim grow">
              {activeCase ? `Active case ${activeCase.number}` : 'No active case'}
              {' · '}
              {media.filter((m) => !m.exportedAt).length} not exported
            </span>
            {activeCase && (
              <button className="btn ghost tiny" onClick={() => setScreen('cases')}>Open</button>
            )}
          </div>
          <p className="tiny dim">
            {health.quota ? `${humanBytes(health.usage)} used of about ${humanBytes(health.quota)}` : `${humanBytes(media.reduce((n, m) => n + m.bytes, 0))} in this library`}
          </p>
        </div>
      )}

      {screen === 'library' && trashItems.length > 0 && filter === 'trash' && (
        <div style={{ marginTop: 18 }}>
          <button className="btn wide danger" onClick={async () => {
            const ids = sel.length ? sel : trashItems.map((t) => t.id)
            // Drop them from the list at once: the file work behind it takes a
            // moment per item and the screen must not look stuck.
            setTrashItems((prev) => prev.filter((t) => !ids.includes(t.id)))
            setSel([])
            const { purge } = await import('../lib/store')
            await purge(ids)
          }}>
            <Icon name="trash" /> Delete {sel.length ? `${sel.length} ` : 'all '}permanently
          </button>
        </div>
      )}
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
          <div className="small mono" style={{ opacity: 0.85 }}>
            {new Date(rec.createdAt).toLocaleString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </div>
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
            <MetaRow
              k="Captured"
              v={new Date(rec.createdAt).toLocaleString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            />
            <MetaRow k="Source" v={rec.source === 'integrated' ? 'DutyLens preview (video frame)' : rec.source === 'sensor' ? 'DutyLens camera (sensor still)' : rec.source === 'system' ? 'iPhone camera' : 'Imported'} />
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
