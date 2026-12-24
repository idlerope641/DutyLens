# Deploying

Two targets serve the **same path**, `/DutyLens/`:

| Target | URL | Role |
| --- | --- | --- |
| Vercel | project domain + `/DutyLens/` | production |
| GitHub Pages | https://idlerope641.github.io/DutyLens/ | backup, live now |

## Why the path matters
Installed media lives in OPFS and IndexedDB, and browsers scope both to the
**origin**. So:

1. The production URL must never change. A new host, or adding/removing
   `/DutyLens/`, is a new, empty library.
2. Both targets use the same path, so swapping hosts changes only the hostname —
   not the location the app thinks it is at.

Nothing in the app hard-codes an absolute path. `BASE_PATH` drives the build and
the manifest, icons and worker are all scope-relative.

On Vercel the site root also serves the app directly (paths rebased, canonical
links kept), so a bare domain boots instead of redirecting — the app still runs
at the canonical `/DutyLens/` path.

## Vercel
- **Root Directory = `app`** in the project settings (the repo root holds no app).
  `vercel.json` sits in `app/`; `rootDirectory` inside it is rejected.
- `build:vercel` runs the sub-path build and then
  `scripts/postbuild-vercel.mjs`, which leaves `/DutyLens/` as the only route.
- `BASE_PATH=/DutyLens/` comes from the script, not a project env var, so the
  build cannot drift.
- Automatic production deploys on every push to `main`.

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

## Login limitation on this machine
`vercel login` prints a device code but its poll dies when the work shell exits,
so the code shown is stale by the time it is read. Run `npx vercel@latest login`
in a normal terminal. `deploy --temporary` works without an account and was used
to verify the build on Vercel's own infrastructure.
