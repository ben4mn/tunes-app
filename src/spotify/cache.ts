// Tiny IndexedDB key-value store, so a big library opens instantly.
let dbp: Promise<IDBDatabase> | null = null

function db() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('tunes', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('kv')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbp
}

export async function cacheGet<T>(key: string): Promise<T | undefined> {
  try {
    const d = await db()
    return await new Promise((resolve, reject) => {
      const req = d.transaction('kv').objectStore('kv').get(key)
      req.onsuccess = () => resolve(req.result as T | undefined)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return undefined
  }
}

export async function cacheSet(key: string, value: unknown) {
  try {
    const d = await db()
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    /* cache is best effort */
  }
}
