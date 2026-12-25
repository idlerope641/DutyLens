import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore, createCase, updateCase, deleteCase, assignCase, mediaUrl, toast, setActiveCase, setSel, setScreen } from '../lib/store'
import Icon from '../components/Icon'
import type { CaseRecord, MediaRecord } from '../lib/types'

const INCIDENT_TYPES = ['Theft', 'Burglary', 'Traffic collision', 'Assault', 'Domestic', 'Warrant service', 'Found property', 'Other']

export default function Cases() {
  const cases = useStore((s) => s.cases)
  const media = useStore((s) => s.media)
  const [query, setQuery] = useState('')
  const [swiped, setSwiped] = useState<{ id: string; dx: number } | null>(null)
  const drag = useRef<{ id: string; x: number; dx: number } | null>(null)
  const [sort, setSort] = useState<'new' | 'number'>('new')
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<CaseRecord | null>(null)
  const [creating, setCreating] = useState(false)
  const [detail, setDetail] = useState<string | null>(null)

  const counted = useMemo(() => {
    const map = new Map<string, number>()
    for (const m of media) if (m.caseId) map.set(m.caseId, (map.get(m.caseId) ?? 0) + 1)
    return map
  }, [media])

  // Items captured since the last export: the thing to clear before handover.
  const pending = useMemo(() => {
    const map = new Map<string, number>()
    for (const m of media) if (m.caseId && !m.exportedAt) map.set(m.caseId, (map.get(m.caseId) ?? 0) + 1)
    return map
  }, [media])

  let list = cases.filter((c) => (showArchived ? true : !c.archived))
  if (query.trim()) {
    const q = query.trim().toLowerCase()
    list = list.filter((c) => {
      const text = [c.number, c.title, c.officer, c.location].some((v) => v?.toLowerCase().includes(q))
      if (text) return true
      // "25 dec", "dec 25", "2026-12-25", "25/12" all match the opened or updated day
      const days = [c.createdAt, c.updatedAt].map((ms) => new Date(ms))
      return days.some((d) => {
        const iso = d.toISOString().slice(0, 10)
        const stamp = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toLowerCase()
        return iso.includes(q) || stamp.includes(q) || `${d.getDate()}`.padStart(2, '0') === q
      })
    })
  }
  list = [...list].sort((a, b) => (sort === 'new' ? b.updatedAt - a.updatedAt : a.number.localeCompare(b.number)))

  const unassigned = media.filter((m) => !m.caseId).length

  return (
    <div className="screen">
      <header className="masthead">
        <div>
          <h1 className="name" style={{ fontSize: 27 }}>Cases</h1>
          <p className="small muted">{cases.filter((c) => !c.archived).length} active · {unassigned} unassigned item{unassigned === 1 ? '' : 's'}</p>
        </div>
        <button className="icon-btn" onClick={() => setCreating(true)} aria-label="New case">
          <Icon name="plus" />
        </button>
      </header>

      <div className="search-field">
        <Icon name="search" />
        <input
          className="grow"
          placeholder="Search cases, or a date"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search cases"
        />
        {query && (
          <button onClick={() => setQuery('')} aria-label="Clear search">
            <Icon name="close" />
          </button>
        )}
      </div>

      <div className="chips" style={{ marginBottom: 12 }}>
        <button className="chip" onClick={() => setSort(sort === 'new' ? 'number' : 'new')}>
          {sort === 'new' ? 'Recently updated' : 'Case number'}
        </button>
        <button className={`chip ${showArchived ? 'on' : ''}`} onClick={() => setShowArchived(!showArchived)}>
          {showArchived ? 'Showing archived' : 'Show archived'}
        </button>
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <Icon name="case" />
          <h3>No cases yet</h3>
          <p>A case number is the only thing you need. Media taken without one lands in Unassigned and can be filed later.</p>
          <button className="btn primary" style={{ marginTop: 16 }} onClick={() => setCreating(true)}>
            <Icon name="plus" /> New case
          </button>
        </div>
      ) : (
        <div className="stack">
          {list.map((c) => (
            <div className={`swipe-row${swiped?.id === c.id ? ' open' : ''}`} key={c.id}>
              <button
                className="swipe-del"
                onClick={async () => {
                  await deleteCase(c.id, false)
                  setSwiped(null)
                  toast('Case deleted · its items stay in the library')
                }}
                aria-label={`Delete case ${c.number}`}
              >
                <Icon name="trash" />
                Delete
              </button>
              <button
                className="list-btn swipe-face"
                style={{ transform: `translateX(${swiped?.id === c.id ? swiped.dx : 0}px)` }}
                onPointerDown={(e) => {
                  drag.current = { id: c.id, x: e.clientX, dx: swiped?.id === c.id ? swiped.dx : 0 }
                }}
                onPointerMove={(e) => {
                  const d = drag.current
                  if (!d || d.id !== c.id) return
                  const dx = Math.min(0, Math.max(-110, d.dx + e.clientX - d.x))
                  if (Math.abs(dx) > 4) setSwiped({ id: c.id, dx })
                }}
                onPointerUp={() => {
                  const d = drag.current
                  drag.current = null
                  if (!d) return
                  const open = (swiped?.id === c.id ? swiped.dx : 0) < -56
                  setSwiped(open ? { id: c.id, dx: -110 } : null)
                }}
                onPointerCancel={() => {
                  drag.current = null
                }}
                onClick={() => {
                  if (swiped?.id === c.id) {
                    setSwiped(null)
                    return
                  }
                  setDetail(c.id)
                }}
              >
              <Icon name="case" />
              <span className="grow">
                <strong className="mono">{c.number}</strong>
                {c.archived && <span className="pill" style={{ marginLeft: 8 }}>Archived</span>}
                {(pending.get(c.id) ?? 0) > 0 && (
                  <span className="pill pending" style={{ marginLeft: 8 }}>{pending.get(c.id)} pending</span>
                )}
                <span className="small dim ellipsis" style={{ display: 'block' }}>
                  {c.title || c.incidentType || 'No incident title'}
                </span>
                <span className="tiny dim">
                  {counted.get(c.id) ?? 0} item{(counted.get(c.id) ?? 0) === 1 ? '' : 's'} · opened{' '}
                  {new Date(c.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </span>
              </span>
              <Icon name="chevron" />
              </button>
            </div>
          ))}
        </div>
      )}

      {creating && <CaseForm onClose={() => setCreating(false)} />}
      {editing && <CaseForm existing={editing} onClose={() => setEditing(null)} />}
      {detail && <CaseDetail id={detail} onClose={() => setDetail(null)} onEdit={(c) => { setDetail(null); setEditing(c) }} />}
    </div>
  )
}

export function CaseForm({ existing, onClose, onCreated, compact, onAssign }: { existing?: CaseRecord; onClose: () => void; onCreated?: (c: CaseRecord) => void; compact?: boolean; onAssign?: (id: string) => void }) {
  const settings = useStore((s) => s.settings)
  const allCases = useStore((s) => s.cases)
  const [number, setNumber] = useState(
    existing?.number ??
      (settings.casePrefix ? `${settings.casePrefix}${String(settings.caseNext).padStart(4, '0')}` : ''),
  )
  const [title, setTitle] = useState(existing?.title ?? '')
  const [type, setType] = useState(existing?.incidentType ?? settings.defaultIncidentType)
  const [officer, setOfficer] = useState(existing?.officer ?? settings.officer)
  const [agency, setAgency] = useState(existing?.agency ?? settings.agency)
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [location, setLocation] = useState(existing?.location ?? '')
  const [date, setDate] = useState(existing?.incidentDate ?? '')
  // Compact (used when filing selected photos): the number is the only thing
  // asked for; the rest is one tap away.
  const [more, setMore] = useState(!compact)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!number.trim()) return toast('A case number is required', 'warn')
    if (existing) {
      await updateCase(existing.id, { number: number.trim(), title, incidentType: type, officer, agency, notes, location, incidentDate: date })
      toast('Case updated')
    } else {
      const c = await createCase(number, { title, incidentType: type, officer, agency, notes, location, incidentDate: date })
      if (c) {
        toast(`Case ${c.number} created`)
        onCreated?.(c)
      }
    }
    onClose()
  }

  return (
    <div className="modal-wrap" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-head">
          <h3>{existing ? 'Edit case' : 'New case'}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="stack">
          {compact && allCases.filter((c) => !c.archived).length > 0 && (
            <>
              <p className="tiny dim">Move to an existing case</p>
              <div className="chips">
                {allCases.filter((c) => !c.archived).slice(0, 8).map((c) => (
                  <button key={c.id} type="button" className="chip" onClick={() => onAssign?.(c.id)}>
                    {c.number}
                  </button>
                ))}
              </div>
              <p className="tiny dim">…or make a new one</p>
            </>
          )}
          <label className="field">
            <span>Case number · required</span>
            <input
              className="input mono"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              placeholder="24-001234"
              /* compact: no keyboard until the field is tapped, so the sheet shows first */
              autoFocus={!compact}
            />
          </label>
          {!more && (
            <button type="button" className="more-row" onClick={() => setMore(true)}>
              Add title, type, officer, location… <Icon name="chevron" />
            </button>
          )}
          {more && (
          <>
          <label className="field">
            <span>Incident title</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional" />
          </label>
          <label className="field">
            <span>Incident type</span>
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Not set</option>
              {INCIDENT_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <div className="row" style={{ gap: 8 }}>
            <label className="field grow">
              <span>Officer</span>
              <input className="input" value={officer} onChange={(e) => setOfficer(e.target.value)} />
            </label>
            <label className="field grow">
              <span>Agency</span>
              <input className="input" value={agency} onChange={(e) => setAgency(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>Location</span>
            <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} />
          </label>
          <label className="field">
            <span>Incident date</span>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>Notes</span>
            <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional free text" />
          </label>
          </>
          )}
          <button className="btn primary wide" type="submit">
            {existing ? 'Save changes' : 'Create case'}
          </button>
        </div>
      </form>
    </div>
  )
}

function CaseDetail({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (c: CaseRecord) => void }) {
  const cases = useStore((s) => s.cases)
  const media = useStore((s) => s.media)
  const c = cases.find((x) => x.id === id)
  const owned = media.filter((m) => m.caseId === id)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [alsoMedia, setAlsoMedia] = useState(false)
  const [merging, setMerging] = useState(false)

  if (!c) return null

  return (
    <div className="modal-wrap" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 className="mono">{c.number}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <p className="small muted" style={{ marginBottom: 12 }}>
          {c.title || 'No incident title'}
        </p>
        <div className="stack" style={{ marginBottom: 14 }}>
          {c.incidentType && <Row k="Incident type" v={c.incidentType} />}
          {c.officer && <Row k="Officer" v={c.officer} />}
          {c.agency && <Row k="Agency" v={c.agency} />}
          {c.location && <Row k="Location" v={c.location} />}
          {c.incidentDate && <Row k="Incident date" v={c.incidentDate} />}
          <Row k="Created" v={new Date(c.createdAt).toLocaleString()} />
          <Row k="Items" v={String(owned.length)} />
          {c.notes && <Row k="Notes" v={c.notes} />}
        </div>

        {owned.length > 0 && (
          <div className="grid" style={{ marginBottom: 14 }}>
            {owned.slice(0, 9).map((m) => (
              <CaseThumb key={m.id} rec={m} />
            ))}
          </div>
        )}

        <div className="stack">
          <button className="btn wide" onClick={async () => {
            const { exportCase } = await import('../lib/export')
            await exportCase(c.id)
          }} disabled={!owned.length}>
            <Icon name="export" /> Export this case ({owned.length})
          </button>
          {merging && (
            <div className="chips">
              {cases.filter((x) => x.id !== c.id && !x.archived).map((x) => (
                <button
                  key={x.id}
                  className="chip"
                  onClick={async () => {
                    await assignCase(owned.map((m) => m.id), x.id)
                    await deleteCase(c.id, false)
                    toast(`Merged into ${x.number}`)
                    onClose()
                  }}
                >
                  → {x.number}
                </button>
              ))}
              {cases.filter((x) => x.id !== c.id && !x.archived).length === 0 && (
                <p className="tiny dim">No other open case to merge into.</p>
              )}
            </div>
          )}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn grow" onClick={() => onEdit(c)}>
              <Icon name="edit" /> Edit
            </button>
            <button className="btn grow" onClick={async () => {
              await updateCase(c.id, { archived: !c.archived })
              toast(c.archived ? 'Case restored' : 'Case archived')
            }}>
              <Icon name="archive" /> {c.archived ? 'Unarchive' : 'Archive'}
            </button>
            <button className="btn grow" onClick={async () => {
              setActiveCase(c.id)
              toast(`Active case: ${c.number}`)
            }}>
              <Icon name="camera" /> Set active
            </button>
            <button className="btn grow" onClick={() => setMerging(true)} disabled={!owned.length}>
              <Icon name="case" /> Merge
            </button>
          </div>
          {owned.length > 0 && (
            <button className="btn wide ghost" onClick={async () => {
              setSel([])
              setScreen('library')
            }}>
              <Icon name="library" /> Open in library
            </button>
          )}
          {!confirmDelete ? (
            <button className="btn wide danger ghost" onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" /> Delete case
            </button>
          ) : (
            <div className="card tight stack">
              <p className="small">
                The case folder goes. {owned.length > 0 ? `${owned.length} item${owned.length === 1 ? '' : 's'} can stay in Unassigned or go to Recently Deleted.` : 'No media is attached.'}
              </p>
              {owned.length > 0 && (
                <button className="row small" onClick={() => setAlsoMedia(!alsoMedia)} style={{ textAlign: 'left' }}>
                  <span className={`switch ${alsoMedia ? 'on' : ''}`}><i /></span> Also send media to Recently Deleted
                </button>
              )}
              <div className="row" style={{ gap: 8 }}>
                <button className="btn grow ghost" onClick={() => setConfirmDelete(false)}>Keep</button>
                <button className="btn grow danger" onClick={async () => {
                  await deleteCase(c.id, alsoMedia)
                  onClose()
                }}>Delete case</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CaseThumb({ rec }: { rec: MediaRecord }) {
  const [url, setUrl] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    void mediaUrl(rec).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [rec.id])
  void ref
  return (
    <div className="tile">
      {url ? <img src={url} alt="" /> : <span className="dim tiny" style={{ display: 'grid', placeItems: 'center', height: '100%' }}>…</span>}
      {rec.kind === 'video' && <span className="badge">▶</span>}
    </div>
  )
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="row small">
      <span className="dim" style={{ minWidth: 96 }}>{k}</span>
      <span className="grow" style={{ textAlign: 'right' }}>{v}</span>
    </div>
  )
}

export { assignCase }