# Changelog

## 1.0.6

### Camera
- The camera source is a real choice in Settings, Capture: in-app viewfinder or
  the iPhone camera. It used to be a static row that said "iPhone camera" while
  the stored setting could be either, so a copy set to the sheet showed no zoom
  and no way out.
- The sheet screen carries a "Use the in-app camera and its zoom" button, so the
  viewfinder is one tap away from the screen that cannot zoom.

## 1.0.5

### Camera
- Pinch to zoom on the viewfinder, with a live readout. Where the camera reports
  a zoom range it is used; on a camera that reports none the pinch is a crop, so
  the preview and the still magnify together and resolution is traded for reach.
- A pinch no longer fires the shutter, starts a burst, or swipes to the library.
- The zoom row is offered on every camera now, not only where the range is
  reported.

## 1.0.4

### Sharing
- A share now hands the sheet the photos and nothing else, so Mail opens exactly
  as it does from Photos: the attachments listed, subject and body empty. The
  written subject and body from 1.0.1–1.0.3 are gone.

## 1.0.3

### Sharing
- Sharing a selection now hands the files over one by one in a single message,
  the way Photos does, instead of packing a zip. The body lists every attachment
  in order with its size and time, the cases involved, and the checksums while
  that setting is on.
- A device that refuses a multi-file share falls back to the zip, with a toast.
- Case export still packages a zip, because the case sheet and manifest belong
  with it.

## 1.0.2

### Sharing
- A share is one message again: one zip, one folder inside, no numbered parts to
  collect. The body names the folder, the manifest and the checksums, and says so
  when the selection is over a mail limit.

## 1.0.1

### Sharing and email
- A shared export now carries a written mail subject and body: what it is, the
  folder inside the zip, the manifest and checksums. The subject was previously
  the bare filename and the body empty.
- Exports over about 20 MB are shared as numbered parts, each with its own
  manifest, instead of one message a mail server rejects.
- A single photo or video shares with case, time, coordinates and its checksum.

## 1.0.0
First complete build against the DutyLens brief.

### Camera
- In-app viewfinder (front/back, zoom, torch, focus/exposure where reported)
- Photo, video, slow-motion and time-lapse modes
- System-camera sheet as a second path into the same library
- Diagnostics panel for the granted track capabilities

### Saving
- id → SHA-256 → pending journal → write → close → read back → verify → commit
- Verified badge only after the read-back, retry on failure
- Crash recovery, quarantine and two-way reconciliation on launch

### Library
- Date-grouped grid, viewer, zoom, metadata, favourites, search, filters, sort
- Multi-select, batch share, batch export, Recently Deleted with restore

### Cases
- Draft and open states, number-first creation, optional incident detail
- Assignment by moving records (never copying), delete returns to Unassigned

### Editing
- Crop, rotate/flip, light and colour, arrow and box, text, burned-in redaction
- Non-destructive: the original is untouched, edits apply at export

### Trust
- Storage health dashboard with Healthy/Attention/Critical and plain causes
- Low-storage guard, persistent-storage request
- Full library verification, audit log, recovery log
- AES-GCM per-file encryption with PBKDF2 key wrap, app lock, auto-lock
- Optional WebAuthn gate, privacy overlay

### Delivery
- Encrypted backup and plain zip export with JSON/CSV manifests and checksums
- Merge restore that skips duplicates and never overwrites
- Manifest, service worker with an update prompt, icons, installable shell
- Full documentation set
