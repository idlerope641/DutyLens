// Copies the plain files into dist/, then mirrors them into ../docs/ because
// GitHub Pages serves that folder. No bundler, nothing to install.
import { mkdir, copyFile, readdir, rm } from 'node:fs/promises';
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
  '.nojekyll',
];

async function copyAll(into, keepIndex) {
  await mkdir(into, { recursive: true });
  for (const name of files) await copyFile(join(root, name), join(into, name));
  const written = await readdir(into);
  console.log(`${into}: ${written.join(', ')}${keepIndex ? '' : ''}`);
}

await rm(dist, { recursive: true, force: true });
await copyAll(dist, false);

// docs/ also carries the hand-written landing file; overwrite it with the app.
await copyAll(docs, true);
// the published site is the app itself: index.html is the site
await copyFile(join(root, 'index.html'), join(docs, 'index.html'));

console.log('built -> dist/ and ../docs/');
