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
- **A share is one message with the files attached on their own**, the way the
  Photos app hands them over, and the body lists what is attached. No zip, so
  there is no manifest or checksum file with it; the checksums go in the body
  text instead while that setting is on.
- **Every file is read into memory to be attached.** A big selection therefore
  costs its own size in RAM until the share sheet takes it.
- **Mail caps the whole message** (iCloud about 20 MB, Gmail about 25 MB,
  attachment encoding included). A very large selection can sit in the Outbox or
  be refused; the body says so when a share crosses that line. Video does not
  count against the photo count, but it does count against the bytes.
- **The mail app fills the subject from what we hand the share sheet.** DutyLens
  sends a written subject and body, but the layout is the mail app's, and some
  clients drop or reorder the body text.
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
