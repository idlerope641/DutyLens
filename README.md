# DutyLens

Capture. Organize. Protect.

A work camera and evidence library that keeps professional media off the personal
Camera Roll. Installable PWA, offline, no account, no backend, no subscription,
no analytics. Originals stay on the device unless you export them.

## What it does

- **Camera** — the iPhone's own capture sheet by default (full-size file, no
  browser stream, no permission prompt), plus an optional in-app preview through
  `getUserMedia` that uses `ImageCapture.takePhoto()` when the browser supports it
  and falls back to a cropped video frame. Both write into the same library,
  never into Photos.
- **Verified saving** — every capture is hashed (SHA-256), journalled as pending,
  written to origin-private storage, re-read and compared, and only then
  committed and confirmed. A failed verify never reports success.
- **Library** — three-across square grid under a dated title, viewer, favourites,
  search, multi-select, batch share/export, Recently Deleted, metadata.
- **Dark only** — one near-black palette, no light theme to drift from.
- **Cases** — case number is the only required field; optional incident detail;
  media is filed by assignment, never copied. Deleting a case returns media to
  Unassigned.
- **Editing** — non-destructive crop, rotation, light and colour, markup, text and
  burned-in redaction. Originals are never overwritten.
- **Storage health** — usage, quota, persistent-storage state, integrity results,
  recovery log, full verification.
- **Backup and export** — zip with manifests and checksums, share sheet, Files.
  Restore merges and never overwrites.
- **Lock and encryption** — AES-GCM per-file content keys, PBKDF2-wrapped master
  key, auto-lock, optional WebAuthn gate.

## Honest limits

See `LIMITATIONS.md`. Short version: browsers cannot do HEIC, ProRAW or Live
Photos, true optical lens switching is rarely reported, the system camera sheet
is not the Camera app, persistent storage is a request not a guarantee, and this
is not a certified chain of custody.

## Stack

React, TypeScript, Vite, hand-written CSS, service worker, web manifest, OPFS,
IndexedDB, Web Crypto, Web Share, WebAuthn where supported. No UI framework, no
state library, no database engine.

## Run it

```bash
npm install
npm run dev      # local, camera needs https or localhost
npm run build    # type-check and build to dist/index.html (+ a /DutyLens/ copy)
npm start        # serve the build on :4173 (steps up if busy)
npm run shot     # save a picture of it to shots/now.png, then exit
```

The build is a static site in `dist/`; any static web server can host it, which
is what Vercel and Pages do.

## Deploy

Vercel is production (`/DutyLens/`), GitHub Pages (`docs/`) is the backup. Both
serve the same path so the origin is the only thing that changes. See
`DEPLOYMENT.md`. Keep one permanent production origin: OPFS and IndexedDB are
scoped to it, so a new address is an empty library.

After changing app code run `node scripts/build-pages.mjs` before committing — it
mirrors the built site into `docs/`, which is what Pages publishes.

## Install on iPhone

Open the production URL in Safari, Share, Add to Home Screen, then launch from
the Home Screen so it runs standalone. Grant camera access on first use.