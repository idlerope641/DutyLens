# Storage layout

## Two stores, one authority

| What | Where | Authority |
| --- | --- | --- |
| Original media | OPFS `dutylens/media/<shard>/<id>.<ext>` | **authoritative** |
| Thumbnails | OPFS `dutylens/thumbs/<id>.jpg` | throwaway |
| Item records | IndexedDB `media` | pointer + metadata |
| Cases | IndexedDB `cases` | metadata |
| Settings, wrapped keys | IndexedDB `settings` | metadata |
| Audit log | IndexedDB `audit` | record only |
| Pending journal | IndexedDB `pending` | recovery |
| Fallback media | IndexedDB `blobs` | authoritative when OPFS is absent |
| Quarantine notes | IndexedDB `quarantine` | review list |

Nothing authoritative lives in a service-worker cache, session storage or
localStorage.

## Why files first
A record without a file is a dangling pointer; a file without a record is a
recoverable original. Writing the file first and committing the record second
means a crash costs at most one unlisted file — and reconciliation adopts those
instead of deleting them.

## Order of operations
`pending → write → close → read back → verify → commit → delete pending`

The pending row is written before any bytes move, so a kill at any point leaves a
marker saying what was being attempted.

## Schemas
`media`: `id, kind, mime, ext, bytes, width, height, createdAt, importedAt,
caseId, favorite, deletedAt, source, sha256, verifiedAt, encrypted,
originalName?, exif, durationSec?, hasAudio?, edit?, exportedAt?, missing?,
checksumBad?, quarantined?`

`cases`: `id, number (unique), title?, incidentType?, officer?, agency?, notes?,
location?, incidentDate?, createdAt, updatedAt, archived`

`pending`: `id, desc, startedAt, ext?, mime?, bytes?`

`audit`: `seq (auto), at, kind, mediaId?, caseId?, detail?` — trimmed to 500 rows.

## Migration
Database version 1. Stores are only ever added in `onupgradeneeded`. No migration
step deletes media; a rebuild of derived data (thumbnails) is always safe because
it never touches originals.

## Key material
`settings` holds `keywrap` (master key wrapped by PBKDF2 of the passphrase),
`keysalt`, `keysession` (the same key wrapped with an empty passphrase, for the
session), `k.<id>` per-file content keys, and `encryption` on/off. The passphrase
remains the only way back in after a device key copy is lost.
