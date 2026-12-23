import type { Data } from './model'

/* The only copy of the user's bookmarks on this device. A write counts once its transaction completes. */

let opening: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  return opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('pebble', 2)
    req.onupgradeneeded = () => {
      const db = req.result
      //version 1 only held a disposable copy of server data
      if (db.objectStoreNames.contains('views')) db.deleteObjectStore('views')
      db.createObjectStore('bookmarks', { keyPath: 'id' })
      db.createObjectStore('collections', { keyPath: 'id' })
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
export async function save(changes: Data): Promise<void> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['bookmarks', 'collections'], 'readwrite', { durability: 'strict' })
    for (const b of changes.bookmarks) tx.objectStore('bookmarks').put(b)
    for (const c of changes.collections) tx.objectStore('collections').put(c)
    //hands the write over now, so closing the panel right after a click can't drop it
    tx.commit()
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
}
