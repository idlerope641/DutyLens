# DutyLens — known limitations

Written down so nobody claims more than the platform gives us.

## Camera
- **No HEIC, ProRAW or Live Photo capture.** The browser hands back JPEG (or
  PNG/WebP). A photo taken with the system sheet may arrive as HEIC and is then
  stored byte-for-byte, which is the only way to keep the original — but we
  cannot decode HEIC for thumbnails on every browser.
- **Lens switching is not reliable.** `getCapabilities().zoom` is reported on
  some devices only. Where it is missing we show no zoom control rather than
  pretend a digital crop is optical. `facingMode` toggling gets the only two
  lenses most browsers expose.
- **Zoom is optical only where the camera reports it.** Pinch magnifies for real
  up to the reported range; past that, and on every camera that reports none, the
  magnification is a crop — the preview scales and the still is cut in at capture,
  so each step costs resolution. Recorded video is not re-cropped: the clip keeps
  the track's own framing whatever the preview shows.
- **The iPhone camera sheet has no pinch at all.** When capture is set to the
  phone's own camera, DutyLens hands over to a system sheet, which is not the
  Camera app and has fewer controls (see above). Settings › Capture switches, and
  the sheet screen carries a button across to the viewfinder that can zoom.
- **No HDR, portrait, macro, panorama or deep-fusion control.** iOS decides those
  in the Camera app.
- **Video is re-encoded by the browser** (`MediaRecorder`). 4K and 120 fps are
  requested, not guaranteed; what you get is whatever the encoder grants.
- **The system sheet is not the Camera app** and has fewer controls.
- Focus and exposure points are applied where `pointsOfInterest` exists only.

## Storage
- **Persistent storage is requested, never guaranteed.** iOS can still evict
  website data, and "Clear website data" or uninstalling the Home Screen icon
  takes everything with it.
- **No true file streaming.** Files are read into memory in 2 MB encryption
  chunks and zipped entry by entry, but a single very large video still costs its
  own size in RAM while saving and while exporting.
- **Quota figures are the browser's estimate**, unrelated to the phone's free
  space.
- OPFS is unavailable in some browsers; saving then falls back to verified
  IndexedDB blobs, which is slower and uses the same quota.

## Sharing and email
- **A share is only the files.** DutyLens hands the sheet the photos one by one
  with nothing typed above them, so Mail opens exactly as it does from Photos:
  the attachments listed, subject and body empty. Nothing describes itself, and
  the case number and time ride in the file names.
- **Every file is read into memory to be attached.** A big selection therefore
  costs its own size in RAM until the share sheet takes it.
- **Mail caps the whole message** (iCloud about 20 MB, Gmail about 25 MB,
  attachment encoding included). A very large selection can sit in the Outbox or
  be refused; watch for the warning toast and send fewer at a time.
- **Delivery is invisible.** The share sheet returning only means Mail accepted
  the items, not that they left the phone. A big message can still sit in the
  Outbox if the phone is offline.
- A device that refuses to share several files at once gets one zip instead; the
  toast says so when it happens.

## Quality and metadata
- The iPhone camera mode hands off to the phone's own capture screen. The file it
  returns is stored byte for byte: full resolution, HEIC or JPEG as the phone
  chose, EXIF intact. iOS may still downscale HEIC unless "Most Compatible" is
  set in the phone's Camera settings, and it may strip GPS.
- The in-app preview never reaches sensor quality. Even when
  `ImageCapture.takePhoto()` works it is a still off the camera track, not the
  full iPhone camera pipeline; when it is missing, the photo is a cropped video
  frame re-encoded as JPEG, which loses EXIF.
- One photo per shutter press in the preview: no Live Photo, no Deep Fusion, no
  night mode.
- Edits are applied at render/export time; nothing generative is used.

## Security
- Encryption depends on the passphrase. Lose it and encrypted media is
  unrecoverable — there is no escrow.
- WebAuthn is a gate on a device key copy, not a replacement for the passphrase,
  and never the same thing as native Face ID.
- No CJIS certification, no legal evidence certification, no tamper-proof chain
  of custody: the audit log is a local record.
- Privacy overlay is a CSS cover on visibility change; iOS may snapshot before it
  paints.
