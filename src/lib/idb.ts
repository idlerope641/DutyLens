const DB_NAME = 'dutylens-v2'
const DB_VERSION = 1

export type Store = 'media' | 'cases' | 'settings' | 'audit' | 'pending' | 'quarantine' | 'blobs'

let dbp: Promise<IDBDatabase> | null = null

const STORES: Store[] = ['media', 'cases', 'settings', 'audit', 'pending', 'quarantine', 'blobs']

function openRaw(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('media')) {
        const s = db.createObjectStore('media', { keyPath: 'id' })
        s.createIndex('createdAt', 'createdAt')
        s.createIndex('caseId', 'caseId')
        s.createIndex('deletedAt', 'deletedAt')
      }
      if (!db.objectStoreNames.contains('cases')) {
        const s = db.createObjectStore('cases', { keyPath: 'id' })
        s.createIndex('number', 'number', { unique: true })
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' })
      if (!db.objectStoreNames.contains('audit')) db.createObjectStore('audit', { keyPath: 'seq', autoIncrement: true })
      if (!db.objectStoreNames.contains('pending')) db.createObjectStore('pending', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('quarantine')) db.createObjectStore('quarantine', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('Storage database is blocked by another tab.'))
  })
}

function drop(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    // a tab still holding it must not hang the app; the old one is unusable anyway
    req.onblocked = () => resolve()
  })
}

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp
  dbp = (async () => {
    const db = await openRaw()
    if (STORES.every((s) => db.objectStoreNames.contains(s))) return db
    // An earlier Duty Lens left a database under the same name at the same
    // version, so no upgrade ever ran and the stores never appeared. Start over.
    db.close()
    await drop()
    return openRaw()
  })()
  dbp.catch(() => {
    dbp = null
  })
  return dbp
}

function tx<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode)
        const req = fn(t.objectStore(store))
        req.onsuccess = () => resolve(req.result as T)
        req.onerror = () => reject(req.error)
        t.onabort = () => reject(t.error ?? new Error('Storage write was aborted.'))
      }),
  )
}

export const idb = {
  get: <T>(store: Store, key: IDBValidKey) => tx<T | undefined>(store, 'readonly', (s) => s.get(key)),
  put: <T>(store: Store, value: T) => tx<IDBValidKey>(store, 'readwrite', (s) => s.put(value)),
  del: (store: Store, key: IDBValidKey) => tx<undefined>(store, 'readwrite', (s) => s.delete(key)),
  all: <T>(store: Store) => tx<T[]>(store, 'readonly', (s) => s.getAll()),
  count: (store: Store) => tx<number>(store, 'readonly', (s) => s.count()),
  clear: (store: Store) => tx<undefined>(store, 'readwrite', (s) => s.clear()),
}

export async function settingGet<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = await idb.get<{ key: string; value: T }>('settings', key)
    return row ? row.value : fallback
  } catch {
    return fallback
  }
}

export async function settingSet<T>(key: string, value: T): Promise<void> {
  await idb.put('settings', { key, value })
}

export async function resetDatabase(): Promise<void> {
  const db = await open()
  db.close()
  dbp = null
  await new Promise<void>((resolve, reject) => {
    const r = indexedDB.deleteDatabase(DB_NAME)
    r.onsuccess = () => resolve()
    r.onerror = () => reject(r.error)
    r.onblocked = () => resolve()
  })
}
