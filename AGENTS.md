# Duty Lens — rules for build agents

A website for iPhone: camera and gallery in one page. This folder is the
repository root (`app/`); GitHub Pages publishes `docs/` at
https://idlerope641.github.io/DutyLens/.

## Git

- Push `main` to `origin` when the build runs clean. Nothing else, no other remote.
- Never commit `node_modules`, the build output at `dist/`, or Craft Anything's
  scratch files; `.gitignore` covers them.
- The published copy is `docs/` and only `docs/`. `index.html` there must keep its
  `/DutyLens/...` paths — the site is served from that sub-path, so `/assets/...`
  alone would 404.
- `docs/index.html`, `docs/assets`, `docs/icons` and `docs/manifest.webmanifest`
  must be in step with the build; `dist/DutyLens/` is the rebased copy to mirror.

## Build

- Plain static output; `npm run build` is the build (`tsc -b` then `vite build`).
- Camera: two modes, `settings.captureMethod`. The default is the in-app
  viewfinder (`getUserMedia`), which is the only mode with pinch zoom, torch,
  grid and timer. The iPhone camera is the other mode: a file input clicked
  inside the tap (`src/lib/capture.ts`), which keeps the full sensor still and
  its EXIF but gives us no controls. Both save into DutyLens. The app opens on
  the camera screen.
- Storage: IndexedDB. Keep the "Save to Photos" button.
- Layout target: iPhone Safari, full height, safe-area insets, no horizontal scroll.
- Updates must reach an installed copy without a reinstall: `sw.js` is network
  first and `version.json` drives one reload when the build stamp changes.
