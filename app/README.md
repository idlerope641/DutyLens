# Duty Lens

A camera and photo library in one page, built for iPhone Safari.

## Run it

There is nothing to install and no bundler. Build the static files with:

    npm run build

That writes `dist/`, then mirrors the same files into `docs/` (the folder GitHub
Pages publishes). Serve either folder with any static web server, for example:

    npx serve dist

Opening `index.html` straight from disk mostly works, but the camera and the
page's storage prefer a real origin — and iOS only opens the camera on `https`.

## Use it on the phone

Open the https address of the site in Safari, then Share > Add to Home Screen.
Adding it to the Home Screen is what stops Safari asking for the camera so often —
from a saved icon it opens straight into the preview.

## The camera prompt

iOS owns that "would like to access the camera" box; a web page cannot switch it
off. So the app no longer calls the camera by itself on load: it shows a black card
with one Start button, and the prompt only appears after that tap. Once allowed, the
answer is remembered and later opens start straight away.

## What it does

- Live camera preview, laid out like the system Camera app: flash and timer at the
  top left, VIDEO / PHOTO strip above the shutter.
- PHOTO takes a JPEG and asks for video only, so the status bar shows the green
  camera dot and nothing else. VIDEO also opens the microphone (red dot while it
  films) and records a clip with sound; the red button becomes a square to stop.
  Recorded items go into this page's own IndexedDB — nothing is uploaded.
- Flash brightens the still and uses the torch where the browser allows it; the
  timer counts down 3 or 10 seconds.
- The grid button turns the camera into the library: a three-across grid, newest
  first, clips marked with their length.
- Tap an item to open it full screen; Save to Photos hands it to the iOS share
  sheet, Delete removes it from the page's storage.

Camera frames go through a drawing canvas to become a JPEG, so the picture matches
the preview without screen furniture. Clips need `MediaRecorder`, which iOS Safari
supports on 14.3 and later.
