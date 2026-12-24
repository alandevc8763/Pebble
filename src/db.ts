import type { Cover } from './covers'
import type { Data } from './model'

/* The only copy of the user's bookmarks on this device. A write counts once its transaction completes. */

let opening: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  return opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('pebble', 4)
    req.onupgradeneeded = () => {
      const db = req.result
      //version 1 only held a disposable copy of server data
      if (db.objectStoreNames.contains('views')) db.deleteObjectStore('views')
      const add = (name: string, keyPath: string) => { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath }) }
      add('bookmarks', 'id')
      add('collections', 'id')
      add('covers', 'key')
      add('kept', 'key')
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => { db.close(); opening = undefined }
      db.onclose = () => { opening = undefined }
      resolve(db)
    }
    req.onerror = () => { opening = undefined; reject(req.error) }
  })
}

export async function load(): Promise<Data> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['bookmarks', 'collections'])
    const bookmarks = tx.objectStore('bookmarks').getAll(), collections = tx.objectStore('collections').getAll()
    tx.oncomplete = () => resolve({ bookmarks: bookmarks.result, collections: collections.result })
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

/** All of it is stored, or none of it. */
export async function save(changes: Data, covers: Cover[] = []): Promise<void> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['bookmarks', 'collections', 'covers'], 'readwrite', { durability: 'strict' })
    for (const b of changes.bookmarks) tx.objectStore('bookmarks').put(b)
    for (const c of changes.collections) tx.objectStore('collections').put(c)
    for (const c of covers) tx.objectStore('covers').put(c)
    //hands the write over now, so closing the panel right after a click can't drop it
    tx.commit()
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}

/** The covers for these addresses, in the same order. */
export async function covers(keys: string[]): Promise<(Cover | undefined)[]> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('covers'), found = keys.map(k => tx.objectStore('covers').get(k))
    tx.oncomplete = () => resolve(found.map(r => r.result))
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}
export async function allCovers(): Promise<Cover[]> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const req = db.transaction('covers').objectStore('covers').getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/* Things only this device needs, such as the backup folder. Never exported. */
export async function remember(key: string, value: unknown): Promise<void> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kept', 'readwrite'), store = tx.objectStore('kept')
    value === undefined ? store.delete(key) : store.put({ key, value })
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}
export async function recall<T>(key: string): Promise<T | undefined> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const req = db.transaction('kept').objectStore('kept').get(key)
    req.onsuccess = () => resolve(req.result?.value)
    req.onerror = () => reject(req.error)
  })
}
