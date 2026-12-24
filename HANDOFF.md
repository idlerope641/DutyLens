# Handoff

State: **builds clean, type-checks clean, all files served**. Nothing was run in a
real browser or on a phone in this session — see "Unverified".

## What is done
- Full app: shell, lock gate, three screens (Library, Camera, Cases), Settings
  with real sub-screens (security, storage health, backup, diagnostics, about),
  editor overlay.
- Verified-save pipeline with journal, read-back, quarantine, launch recovery and
  two-way reconciliation.
- OPFS storage with a verified IndexedDB blob fallback; AES-GCM chunked
  encryption with PBKDF2 key wrap; WebAuthn gate; low-storage guard; audit log.
- Zip export with JSON/CSV manifests and checksums, merge restore, backup.
- PWA: manifest, service worker with SKIP_WAITING and an update prompt, real PNG
  icons at 180/192/512 plus a maskable variant.
- Docs: README, ARCHITECTURE, STORAGE, RECOVERY, TESTING, DEPLOYMENT,
  LIMITATIONS, CHANGELOG, this file. `vercel.json` for headers.

## Commands that pass
```
npx tsc --noEmit     # clean
npm run build        # clean, ~11s, 253 kB main chunk
node scripts/smoke.mjs   # serves dist/ once, every built file 200, then exits
node scripts/make-icons.mjs  # regenerates the PNG icons
```

## Unverified (needs a device)
Camera permission and stream, actual capture, iOS install, share sheet delivery,
Face ID path, locking mid-save recovery, real quota behaviour. No dev server was
started; the smoke test is the only run proof so far.

## Traps
- `build_file_edit` silently dropped a trailing newline in `old_text` and glued
  lines together four times. Always re-read after an edit near a line end.
- `assignCase` is exported by both `Cases.tsx` and the store. `Library.tsx` must
  keep taking it from the store.
- Dynamic `await import('../lib/store')` inside handlers is fine but Vite warns
  about dual static/dynamic import; it only affects chunking.
- Do not point the passkey `rp.id` at anything but the current hostname.
- Icons are generated, not drawn by hand: rerun the script, do not hand-edit PNGs.

## Next
1. Run the TESTING.md script on an iPhone against a Vercel preview.
2. Check the camera on a real device: if `zoom`/`torch` are unreported, the
   controls correctly hide — confirm nothing else depends on them.
3. Watch the save path under a forced failure (DevTools offline mid-write).
