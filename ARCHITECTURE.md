# DutyLens — architecture

## Shape
Single-page React app, three screens plus settings, no router. Navigation is a
`screen` value in the store; viewers, editors and sheets are overlays. All work
happens in the tab; a service worker caches the shell only.

```
src/
  App.tsx             shell, lock gate, overlays, update prompt
  screens/            Library, Camera, Cases, Settings, Editor
  components/Icon     inline SVG set, no icon font
  lib/
    store.ts          single store, actions, verified save, recovery
    opfs.ts           origin-private media files
    idb.ts            metadata, cases, audit, pending, blobs fallback
    crypto.ts         SHA-256, AES-GCM chunks, PBKDF2 key wrap
    media.ts          sniffing, EXIF read, thumbnails, formatting
    camera.ts         stream lifecycle, capabilities, recorder, frame grab
    export.ts         streaming zip, manifests, backup, restore
    unzip.ts          restore reader
    update.ts         update handshake
    webauthn.ts       passkey gate
```

## Storage split
- **OPFS** (`dutylens/media/<2-char shard>/<id>.<ext>`): the originals, also the
  thumbnails. Authoritative.
- **IndexedDB**: one record per item, cases, settings, audit, pending journal,
  and the blob fallback store.
- **localStorage**: one passkey credential id only. Never media.

Media is never held only in a service-worker cache, session storage or
localStorage.

## Save transaction
1. id (random 128-bit), SHA-256 of the plaintext
2. pending row written with kind, mime, size, start time
3. encrypt to chunks if encryption is on, hash the ciphertext
4. write, close the writable
5. read back, compare size, compare checksum
6. commit the media row, delete the pending row, confirm in the UI
7. thumbnail afterwards (a thumbnail failure never fails the save)

If any step throws, the pending row stays, a retry closure is offered, and the
next launch recovers or quarantines it. Confirmation is only shown after step 6.

## Recovery on launch
Pending rows are examined: already committed → drop; file present and readable →
adopt with a fresh checksum; nothing there → quarantine and report as unresolved.
Then reconciliation compares files against records both ways: records without
files are flagged missing, files without records are adopted (never deleted) and
flagged for review. Newest items are re-verified in the background on every
launch; the whole library is verified on demand.

## Encryption
Per-file AES-GCM content key, wrapped by a master key, master key wrapped by
PBKDF2-SHA256 (310k) from the passphrase. Files are sealed in 2 MB chunks with
per-chunk IVs and a JSON header, so size is not a memory limit. The checksum
stored is always of the plaintext, so it stays true for export and restore.

## Backup and export
Zip is written by hand (CRC-32, stored then deflated for text) so entries stream
out one at a time. Exports carry JSON and CSV manifests with checksums. Restore
reads the index, merges cases by number, skips identical checksums, and writes
restored items as new ids where one already exists — existing originals are
never overwritten.

## Updates
`skipWaiting` is only messaged from the update prompt, and the prompt is withheld
while a save or export is in flight so an update never lands mid-write. Database
versions are additive; migration is `onupgradeneeded` and the database is never
reset as a repair step.
