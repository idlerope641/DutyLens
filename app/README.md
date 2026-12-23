# Duty Lens

A camera and a photo library in one page, built for iPhone Safari.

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

## What it does

- Live camera preview (rear camera by default, a button switches to the front one).
- The shutter saves a JPEG into this page's own IndexedDB — nothing is uploaded.
- The grid button turns the camera into the library: a three-across grid, newest first.
- Tap a photo to open it full screen; Save to Photos hands it to the iOS share sheet,
  Delete removes it from the page's storage.

Camera frames go through a drawing canvas to become a JPEG, so the picture matches
the preview without screen furniture.
