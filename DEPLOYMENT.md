# Deploying

Two targets serve the **same path**, `/DutyLens/`:

| Target | URL | Role |
| --- | --- | --- |
| GitHub Pages | https://idlerope641.github.io/DutyLens/ | **production of record** — the origin installed libraries live on |
| Vercel | https://duty-lens.vercel.app/DutyLens/ | standby, deployed and current, empty library |

Installed media cannot follow a hostname, so the origin that already holds a
library is the one people are on. Pages is that origin; it is not a backup.
Swapping production to Vercel means exporting from every device first.

## Why the path matters
Installed media lives in OPFS and IndexedDB, and browsers scope both to the
**origin**. So:

1. The production URL must never change. A new host, or adding/removing
   `/DutyLens/`, is a new, empty library.
2. Both targets use the same path, so swapping hosts changes only the hostname —
   not the location the app thinks it is at.

Nothing in the app hard-codes an absolute path: assets are `/`-rooted and the
worker, icons and manifest are relative to the page.

`npm run build` writes an ordinary `dist/index.html` plus an identical copy under
`dist/DutyLens/` with its paths rebased, so both a plain static server and the
canonical sub-path work. On Vercel the site root serves the app directly rather
than redirecting — the app still runs at the canonical `/DutyLens/` path.

## Vercel
- **Root Directory = `app`** in the project settings (the repo root holds no app).
  `vercel.json` sits in `app/`; `rootDirectory` inside it is rejected.
- `build:vercel` runs the same build and then
  `scripts/postbuild-vercel.mjs`, which writes the `/DutyLens/` copy.
- Both entries are served: the site root boots the app, and `/DutyLens/` stays
  the canonical address for installed copies.
- Nothing depends on an env var, so the build cannot drift from the config.
- Automatic production deploys on every push to `main`.

Project: `duty-lens` (org `my-10-21`). Deploy with `npx vercel@latest --prod`.
First-time setup, once logged in:
```
npx vercel@latest login                       # device code, approve in the browser
npx vercel@latest --cwd app link              # existing project; do not create one
npx vercel@latest --cwd app --prod
```
Then set Root Directory to `app` in the dashboard if `link` created the project
fresh.

## GitHub Pages
```
node scripts/build-pages.mjs
```
Builds under `/DutyLens/`, mirrors into `docs/`, moves the worker to the docs
root with an explicit scope. Repo settings serve `docs/` from `main` with HTTPS
enforced. **`docs/` is committed, `dist/` is not** — run this after changing app
code or the published copy falls behind.

## Local checks
```
npx tsc --noEmit && npm run build && node scripts/build-pages.mjs
node scripts/serve-sub.mjs docs /DutyLens/ 4175   # then, in another shell:
node scripts/probe.mjs http://127.0.0.1:4175/DutyLens/ /tmp/shot.png
node scripts/audit.mjs  http://127.0.0.1:4175/DutyLens/
node scripts/smoke.mjs
node scripts/push-api.mjs      # pushes without a shell `git push`
```

## Checklist
- [ ] type-check and build clean
- [ ] `docs/` regenerated and committed
- [ ] root, `/DutyLens/`, `sw.js`, manifest and icons all 200
- [ ] worker scope is the `/DutyLens/` path
- [ ] no console exceptions
- [ ] camera prompt appears, a capture saves as VERIFIED
- [ ] Home Screen install works

## Updates
Picked up on the next launch. The prompt waits until no save or export is in
flight. **Never rotate the production URL** without everyone exporting a backup
first.

## Camera
The phone's own camera is the only camera. The picker is clicked inside the
tab-bar gesture (a file input only survives inside the gesture that opened it),
so opening DutyLens lands on the camera screen and one tap opens the iOS camera
— no preview, no permission prompt. `src/lib/capture.ts` holds the opener; the
inputs live in `App.tsx`.

## Login limitation on this machine
`vercel login` prints a device code but its poll dies when the work shell exits,
so the code shown is stale by the time it is read. Run `npx vercel@latest login`
in a normal terminal. `deploy --temporary` works without an account and was used
to verify the build on Vercel's own infrastructure.
