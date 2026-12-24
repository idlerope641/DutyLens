# Deploying

Two targets are configured. **Vercel is production; GitHub Pages is the backup.**

## Why the path matters
The installed app's media lives in OPFS and IndexedDB, and browsers scope both to
the **origin**. Two things follow:

1. The production URL must never change. Moving hosts, or adding/removing
   `/DutyLens/` from the path, is a new, empty library.
2. Every target serves the app under the **same path**, `/DutyLens/`, so an
   origin swap changes only the host — not the location the app thinks it is at.

The app therefore never uses a hard-coded absolute path: `BASE_PATH` drives the
build, and the manifest, icons and service worker are all relative.

## Vercel (production)
- Project root directory is **`app`** and `vercel.json` lives inside it, so the
  config travels with the code it configures.
- Automatic production deploys on every push to `main`.
- `BASE_PATH=/DutyLens/` is applied by the `build:vercel` script, **not** by a
  project environment variable, so the build cannot drift from the config.
- First-time setup: `npx vercel@latest login`, then
  `npx vercel@latest --cwd app link` against the existing project (do not create
  a second one), then deploy. After that, pushes to `main` deploy on their own.

## GitHub Pages (backup, from `docs/`)
```
node scripts/build-pages.mjs   # builds under /DutyLens/ and mirrors dist/ into docs/
```
Repo settings serve `docs/` from `main` with HTTPS enforced. The script moves the
worker to the `docs/` root with an explicit `/DutyLens/` scope so it still covers
the site.

**`docs/` is committed; `dist/` is not.** After changing app code, run the script
and commit the result, or the published copy silently falls behind.

## iOS install
Open the production URL in Safari → Share → Add to Home Screen → launch from the
icon. It then runs standalone with its own storage. Grant camera access once.

## Checklist before pushing
- [ ] `npx tsc --noEmit` clean
- [ ] `npm run build` clean
- [ ] `node scripts/build-pages.mjs` run, `docs/` updated to match
- [ ] smoke test (below) passes against the Pages copy
- [ ] icons resolve at 180/192/512 and maskable
- [ ] camera prompt appears and a capture saves as VERIFIED

## Local checks (no dev server needed)
```
node scripts/serve-sub.mjs docs /DutyLens/ 4175   # then, in another shell:
node scripts/probe.mjs http://127.0.0.1:4175/DutyLens/ /tmp/shot.png
node scripts/audit.mjs  http://127.0.0.1:4175/DutyLens/
node scripts/smoke.mjs
```

## Updates
A deploy is picked up on the next launch. The prompt appears only when no save or
export is in flight; accepting it reloads into the new build.

**Never rotate the production URL** unless you accept an empty library, or have
everyone export a backup first and restore after.
