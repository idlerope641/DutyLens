// Copies the plain files into dist/, then mirrors them into ../docs/ because
// GitHub Pages serves that folder. No bundler, nothing to install.
import { mkdir, copyFile, readdir, rm, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dist = join(root, 'dist');
const docs = join(root, '..', 'docs');

const files = [
  'index.html',
  'app.css',
  'app.js',
  'manifest.webmanifest',
  'icon.svg',
  'sw.js',
  'version.json',
  '.nojekyll',
];

// A stamp on the asset links. Pages answers with max-age=600, so a re-used URL
// is a stale file for ten minutes; a changed URL is new immediately.
const stamp = createHash('sha256')
  .update(await readFile(join(root, 'app.js')))
  .update(await readFile(join(root, 'app.css')))
  .digest('hex')
  .slice(0, 8);

async function stampIndex(into) {
  const html = await readFile(join(root, 'index.html'), 'utf8');
  const versioned = html
    .replace(/app\.css/g, `app.css?v=${stamp}`)
    .replace(/app\.js/g, `app.js?v=${stamp}`);
  await writeFile(join(into, 'index.html'), versioned);
}

async function copyAll(into, keepIndex) {
  await mkdir(into, { recursive: true });
  for (const name of files) await copyFile(join(root, name), join(into, name));
  await stampIndex(into);
  await writeFile(join(into, 'version.json'), JSON.stringify({ v: stamp }));
  const written = await readdir(into);
  console.log(`${into}: ${written.join(', ')}${keepIndex ? '' : ''}`);
}

await rm(dist, { recursive: true, force: true });
await copyAll(dist, false);

// docs/ also carries the hand-written landing file; overwrite it with the app.
await copyAll(docs, true);
// the published site is the app itself: index.html is the site, stamped above

console.log('built -> dist/ and ../docs/');
