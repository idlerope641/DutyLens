// Lands the current HEAD on origin/main through the GitHub API, using the
// already-authenticated gh CLI token. Same tree as the commit, no force push:
// the new commit's parent is the remote's current main.
// Usage: node scripts/push-api.mjs
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = fileURLToPath(new URL('../', import.meta.url))
const REPO = 'idlerope641/DutyLens'
const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim()

const api = async (path, init = {}) => {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers,
    },
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${res.status} ${path}: ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

const ref = await api(`/repos/${REPO}/git/ref/heads/main`)
const parent = ref.object.sha
const parentCommit = await api(`/repos/${REPO}/git/commits/${parent}`)
console.log('parent', parent.slice(0, 8), 'tree', parentCommit.tree.sha.slice(0, 8))

const files = execFileSync('git', ['ls-tree', '-r', '--name-only', 'HEAD'], { cwd: APP, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)

const tree = []
for (const path of files) {
  const buf = await readFile(join(APP, path))
  const ext = path.split('.').pop()
  const keep = ['png', 'webmanifest'].includes(ext) || path.endsWith('.ico')
  let blob
  if (keep) {
    blob = await api(`/repos/${REPO}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: buf.toString('base64'), encoding: 'base64' }),
    })
  } else {
    blob = await api(`/repos/${REPO}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: buf.toString('utf8'), encoding: 'utf-8' }),
    })
  }
  tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha })
  process.stdout.write('.')
}
console.log(`\n${tree.length} blobs`)

const newTree = await api(`/repos/${REPO}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ tree }),
})

const message = execFileSync('git', ['log', '-1', '--format=%B'], { cwd: APP, encoding: 'utf8' })
const commit = await api(`/repos/${REPO}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({ message, tree: newTree.sha, parents: [parent] }),
})

await api(`/repos/${REPO}/git/refs/heads/main`, {
  method: 'PATCH',
  body: JSON.stringify({ sha: commit.sha }),
})

console.log('pushed', commit.sha)
console.log(`https://github.com/${REPO}/commit/${commit.sha}`)
